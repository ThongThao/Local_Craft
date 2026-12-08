from decimal import Decimal
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient
from apps.accounts.models import User, Role, UserRole
from apps.villages.models import CraftVillage
from apps.artisans.models import ArtisanProfile
from apps.products.models import Category, Product, ProductVariant, Inventory
from apps.workshops.models import Workshop, WorkshopSession


class BusinessAPITestCase(TestCase):
    def setUp(self):
        self.client = APIClient()

        # Tourist User
        self.user = User.objects.create(
            email='tourist@localcraft.vn',
            full_name='Test Tourist',
            status=User.UserStatus.ACTIVE
        )
        self.user.set_password('Password@123')
        self.user.save()
        tourist_role, _ = Role.objects.get_or_create(role_code='TOURIST', defaults={'role_name': 'Khách du lịch'})
        UserRole.objects.create(user=self.user, role=tourist_role)

        # Seed Village
        self.village = CraftVillage.objects.create(
            village_name='Làng Gốm Bát Tràng',
            slug='bat-trang',
            province='Hà Nội',
            status=CraftVillage.VillageStatus.ACTIVE,
        )

        # Artisan (Informational profile, no user account)
        self.artisan = ArtisanProfile.objects.create(
            village=self.village,
            display_name='Nghệ nhân Test',
            verification_status=ArtisanProfile.VerificationStatus.APPROVED,
        )

        # Category
        self.category = Category.objects.create(
            category_name='Gốm sứ',
            slug='pottery',
            status=Category.CategoryStatus.ACTIVE,
        )

        # Product & Variant & Inventory
        self.product = Product.objects.create(
            village=self.village,
            artisan=self.artisan,
            category=self.category,
            product_name='Bình gốm Test',
            slug='binh-gom-test',
            description='Mô tả bình gốm',
            base_price=Decimal('500000.00'),
            status=Product.ProductStatus.APPROVED,
        )
        self.variant = ProductVariant.objects.create(
            product=self.product,
            sku='TEST-SKU-1',
            variant_name='Màu men lam',
            price=Decimal('500000.00'),
            is_active=True,
        )
        self.inventory = Inventory.objects.create(
            variant=self.variant,
            quantity=10,
        )

    def test_list_villages(self):
        res = self.client.get('/api/v1/villages/')
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['success'])
        self.assertGreaterEqual(len(res.data['data']), 1)

    def test_list_products(self):
        res = self.client.get('/api/v1/products/')
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['success'])
        self.assertEqual(res.data['data'][0]['product_name'], 'Bình gốm Test')

    def test_cart_and_order_flow(self):
        self.client.force_authenticate(user=self.user)

        # Add to cart
        add_res = self.client.post('/api/v1/cart/items/', {
            'variant_id': self.variant.variant_id,
            'quantity': 2,
        })
        self.assertEqual(add_res.status_code, 201)
        self.assertEqual(add_res.data['data']['total_items'], 2)

        # Create Order
        order_res = self.client.post('/api/v1/orders/', {
            'recipient_name': 'Nguyễn Văn A',
            'recipient_phone': '0912345678',
            'shipping_address': '123 Phố Huế, Hà Nội',
            'shipping_note': 'Giao giờ hành chính',
        })
        self.assertEqual(order_res.status_code, 201)
        self.assertTrue(order_res.data['success'])
        self.assertEqual(order_res.data['data']['order_count'], 1)
        created_order = order_res.data['data']['orders'][0]
        self.assertEqual(created_order['items'][0]['quantity'], 2)
        self.assertEqual(created_order['village'], self.village.village_id)
        self.assertEqual(created_order['recipient_email'], self.user.email)

        # Verify inventory deducted
        self.inventory.refresh_from_db()
        self.assertEqual(self.inventory.quantity, 8)

    def test_recommendation_query(self):
        res = self.client.post('/api/v1/query/', {
            'query': 'trải nghiệm làm gốm tại Hà Nội',
            'min_budget': 100000,
            'max_budget': 600000,
        })
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['success'])

    def test_chatbot_query(self):
        res = self.client.post('/api/v1/chatbot/query/', {
            'message': 'Giới thiệu về làng gốm Bát Tràng',
        })
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['success'])
        self.assertIn('message', res.data['data'])

    def test_checkout_with_express_shipping_and_multi_village_split(self):
        # Create a 2nd craft village + product to test creating 2 independent orders
        village2 = CraftVillage.objects.create(
            village_name='Làng Lụa Vạn Phúc',
            slug='van-phuc-test',
            province='Hà Nội',
            status=CraftVillage.VillageStatus.ACTIVE,
        )
        cat_silk = Category.objects.create(
            category_name='Lụa tơ tằm',
            slug='silk-test',
            status=Category.CategoryStatus.ACTIVE,
        )
        prod2 = Product.objects.create(
            village=village2,
            category=cat_silk,
            product_name='Khăn lụa Test',
            slug='khan-lua-test',
            description='Khăn lụa truyền thống',
            base_price=Decimal('400000.00'),
            status=Product.ProductStatus.APPROVED,
        )
        var2 = ProductVariant.objects.create(
            product=prod2,
            sku='TEST-SKU-2',
            variant_name='Màu xanh ngọc',
            price=Decimal('400000.00'),
            is_active=True,
        )
        Inventory.objects.create(variant=var2, quantity=5, reserved_quantity=0)

        self.client.force_authenticate(user=self.user)
        c1 = self.client.post('/api/v1/cart/items/', {'variant_id': self.variant.variant_id, 'quantity': 2})
        c2 = self.client.post('/api/v1/cart/items/', {'variant_id': var2.variant_id, 'quantity': 1})
        self.assertEqual(c1.status_code, 201)
        self.assertEqual(c2.status_code, 201)

        cart_item_ids = [it['cart_item_id'] for it in c2.data['data']['items']]
        order_res = self.client.post('/api/v1/orders/', {
            'recipient_name': 'Nguyễn Minh Anh',
            'recipient_phone': '0912345678',
            'shipping_address': 'Số 24 phố Nhà Thờ, Hoàn Kiếm, TP. Hà Nội',
            'payment_method': 'COD',
            'vendor_shipping_methods': {
                str(self.village.village_id): 'EXPRESS',
                str(village2.village_id): 'STANDARD',
            },
            'cart_item_ids': cart_item_ids,
        }, format='json')
        self.assertEqual(order_res.status_code, 201)
        data = order_res.data['data']
        self.assertEqual(data['order_count'], 2)
        self.assertEqual(len(data['orders']), 2)

        by_village = {o['village']: o for o in data['orders']}
        o1 = by_village[self.village.village_id]
        o2 = by_village[village2.village_id]

        self.assertEqual(Decimal(o1['subtotal']), Decimal('1000000.00'))
        self.assertEqual(Decimal(o1['shipping_fee']), Decimal('60000.00'))
        self.assertEqual(Decimal(o1['total_amount']), Decimal('1060000.00'))
        self.assertEqual(o1['shipping_method'], 'EXPRESS')
        self.assertIn('gốm sứ', o1['packaging_note'].lower())

        self.assertEqual(Decimal(o2['subtotal']), Decimal('400000.00'))
        self.assertEqual(Decimal(o2['shipping_fee']), Decimal('30000.00'))
        self.assertEqual(Decimal(o2['total_amount']), Decimal('430000.00'))
        self.assertEqual(o2['shipping_method'], 'STANDARD')
        self.assertIn('lụa', o2['packaging_note'].lower())

    def test_verified_purchase_review_and_cod_delivery_paid_and_paid_booking_cancel_refund(self):
        from datetime import timedelta
        from django.utils import timezone
        from apps.bookings.models import WorkshopBooking
        from apps.orders.models import Order
        from apps.payments.models import Payment, Refund

        self.client.force_authenticate(user=self.user)

        # 1. Review rejected before purchase is delivered
        no_buy_res = self.client.post('/api/v1/reviews/', {
            'product': self.product.product_id,
            'rating': 5,
            'title': 'Chưa mua',
            'content': 'Không hợp lệ',
        })
        self.assertEqual(no_buy_res.status_code, 400)

        # 2. Place COD order, admin/manager marks it DELIVERED -> auto PAID -> review allowed!
        cod_res = self.client.post('/api/v1/orders/', {
            'variant_id': self.variant.variant_id,
            'quantity': 1,
            'recipient_name': 'Nguyễn Minh Anh',
            'recipient_phone': '0912345678',
            'shipping_address': 'Hà Nội',
            'payment_method': 'COD',
        }, format='json')
        self.assertEqual(cod_res.status_code, 201)
        order_id = cod_res.data['data']['orders'][0]['order_id']

        admin = User.objects.create(email='admin.audit@localcraft.vn', full_name='Admin', status=User.UserStatus.ACTIVE)
        admin_role, _ = Role.objects.get_or_create(role_code='ADMIN', defaults={'role_name': 'Admin'})
        UserRole.objects.create(user=admin, role=admin_role)
        self.client.force_authenticate(user=admin)

        for next_st in ('CONFIRMED', 'SHIPPED', 'COMPLETED'):
            deliv_res = self.client.patch(f'/api/v1/orders/{order_id}/status/', {'status': next_st}, format='json')
            self.assertEqual(deliv_res.status_code, 200)
        self.assertEqual(deliv_res.data['data']['payment_status'], 'PAID')
        self.assertTrue(Payment.objects.filter(order_id=order_id, payment_method='COD', status='SUCCESS').exists())

        self.client.force_authenticate(user=self.user)
        ok_rev = self.client.post('/api/v1/reviews/', {
            'product': self.product.product_id,
            'rating': 5,
            'title': 'Rất đẹp',
            'content': 'Gốm chuẩn Bát Tràng!',
        })
        self.assertEqual(ok_rev.status_code, 201)

        # Order list marks is_reviewed=True
        my_orders = self.client.get('/api/v1/orders/')
        self.assertTrue(my_orders.data['data'][0]['items'][0]['is_reviewed'])

        # 3. Cancelling a PAID workshop booking requires reason + bank account details and creates Refund
        ws = Workshop.objects.create(
            village=self.village,
            artisan=self.artisan,
            category=self.category,
            workshop_name='WS Audit',
            slug='ws-audit-refund',
            description='Test',
            duration_minutes=90,
            price_per_person=Decimal('300000.00'),
            location_address='Bát Tràng',
            status=Workshop.WorkshopStatus.APPROVED,
        )
        sess = WorkshopSession.objects.create(
            workshop=ws,
            start_at=timezone.now() + timedelta(days=3),
            end_at=timezone.now() + timedelta(days=3, hours=2),
            capacity=5,
            booked_participants=1,
            price_per_person=Decimal('300000.00'),
            status=WorkshopSession.SessionStatus.OPEN,
        )
        bk = WorkshopBooking.objects.create(
            booking_code='BK-AUDIT-01',
            user=self.user,
            session=sess,
            participant_count=1,
            unit_price=Decimal('300000.00'),
            total_amount=Decimal('300000.00'),
            status=WorkshopBooking.BookingStatus.CONFIRMED,
        )
        pay = Payment.objects.create(
            payment_code='PAY-AUDIT-BK01',
            booking=bk,
            payment_method='VNPAY',
            amount=Decimal('300000.00'),
            status=Payment.PaymentRecordStatus.SUCCESS,
        )
        # Missing reason/bank details must be rejected
        bad_cancel = self.client.post(f'/api/v1/bookings/{bk.booking_id}/cancel/', {}, format='json')
        self.assertEqual(bad_cancel.status_code, 400)

        cancel_bk = self.client.post(
            f'/api/v1/bookings/{bk.booking_id}/cancel/',
            {
                'reason': 'Thay đổi lịch trình công tác đột xuất',
                'bank_name': 'Vietcombank',
                'bank_account_number': '0123456789',
                'bank_account_holder': 'NGUYEN MINH ANH',
            },
            format='json',
        )
        self.assertEqual(cancel_bk.status_code, 200)
        refund = Refund.objects.get(payment=pay, status=Refund.RefundStatus.REQUESTED)
        self.assertEqual(refund.bank_name, 'Vietcombank')
        self.assertEqual(refund.bank_account_number, '0123456789')
        self.assertEqual(refund.amount_requested, Decimal('300000.00'))
