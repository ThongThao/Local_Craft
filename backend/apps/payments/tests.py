import urllib.parse
from datetime import timedelta
from decimal import Decimal

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Role, User, UserRole
from apps.artisans.models import ArtisanProfile
from apps.bookings.models import WorkshopBooking
from apps.payments.models import Payment, Refund
from apps.payments.vnpay import build_hash_data, compute_hmac_sha512, verify_vnpay_signature
from apps.products.models import Category
from apps.villages.models import CraftVillage
from apps.workshops.models import Workshop, WorkshopSession


TEST_TMN_CODE = 'TESTTMN01'
TEST_HASH_SECRET = 'SUPERSECRETVNPAYHASHKEY1234567890'


class VnpayIntegrationTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create(
            email='vnpay.tester@localcraft.vn',
            full_name='Nguyễn Hoàng Minh',
            phone='0912345678',
            status=User.UserStatus.ACTIVE,
        )
        self.user.set_password('Pass1234!')
        self.user.save()
        self.client.force_authenticate(user=self.user)

        self.village = CraftVillage.objects.create(
            village_name='Làng Gốm Bát Tràng',
            slug='bat-trang-vnpay',
            province='Hà Nội',
            status=CraftVillage.VillageStatus.ACTIVE,
        )
        self.workshop = Workshop.objects.create(
            village=self.village,
            workshop_name='Vuốt gốm men rạn Bát Tràng',
            slug='vuot-gom-vnpay-test',
            description='Trải nghiệm vuốt gốm',
            duration_minutes=150,
            price_per_person=Decimal('450000.00'),
            location_address='Thôn 1, Bát Tràng, Hà Nội',
            status=Workshop.WorkshopStatus.APPROVED,
        )
        now = timezone.now()
        self.session = WorkshopSession.objects.create(
            workshop=self.workshop,
            start_at=now + timedelta(days=2),
            end_at=now + timedelta(days=2, hours=3),
            capacity=8,
            booked_participants=2,
            price_per_person=Decimal('450000.00'),
            status=WorkshopSession.SessionStatus.OPEN,
        )
        self.booking = WorkshopBooking.objects.create(
            booking_code='LC-VNP00001',
            user=self.user,
            session=self.session,
            participant_count=2,
            unit_price=Decimal('450000.00'),
            total_amount=Decimal('900000.00'),
            status=WorkshopBooking.BookingStatus.PENDING,
            contact_name='Nguyễn Hoàng Minh',
            contact_phone='0912345678',
            contact_email='vnpay.tester@localcraft.vn',
        )

    def _sign_params(self, params: dict, secret: str = TEST_HASH_SECRET) -> dict:
        signed = dict(params)
        hash_data = build_hash_data(signed)
        signed['vnp_SecureHash'] = compute_hmac_sha512(secret, hash_data)
        return signed

    @override_settings(
        VNPAY_TMN_CODE=TEST_TMN_CODE,
        VNPAY_HASH_SECRET=TEST_HASH_SECRET,
        VNPAY_PAYMENT_URL='https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
        VNPAY_RETURN_URL='http://localhost:5173/payment/vnpay-return',
    )
    def test_create_vnpay_url_generates_valid_hmac_sha512_url(self):
        res = self.client.post(
            '/api/v1/payments/vnpay/create-url/',
            {
                'booking_id': self.booking.booking_id,
                'bank_code': 'VNPAYQR',
                'locale': 'vn',
            },
            format='json',
        )
        self.assertEqual(res.status_code, 201)
        data = res.json()['data']
        self.assertEqual(data['gateway_mode'], 'VNPAY_GATEWAY')
        self.assertTrue(data['configured'])
        self.assertTrue(data['payment_url'].startswith('https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?'))

        parsed = urllib.parse.urlparse(data['payment_url'])
        q = {k: v[0] for k, v in urllib.parse.parse_qs(parsed.query).items()}
        self.assertEqual(q['vnp_Version'], '2.1.0')
        self.assertEqual(q['vnp_Command'], 'pay')
        self.assertEqual(q['vnp_TmnCode'], TEST_TMN_CODE)
        self.assertEqual(q['vnp_Amount'], '90000000')
        self.assertEqual(q['vnp_BankCode'], 'VNPAYQR')
        self.assertTrue(verify_vnpay_signature(q))

    @override_settings(
        VNPAY_TMN_CODE=TEST_TMN_CODE,
        VNPAY_HASH_SECRET=TEST_HASH_SECRET,
    )
    def test_vnpay_return_success_confirms_payment_and_booking(self):
        payment = Payment.objects.create(
            payment_code='PAY-TEST0001',
            booking=self.booking,
            payment_method='VNPAY',
            amount=Decimal('900000.00'),
            status=Payment.PaymentRecordStatus.PENDING,
        )
        params = self._sign_params({
            'vnp_Amount': '90000000',
            'vnp_BankCode': 'NCB',
            'vnp_BankTranNo': 'VNP14000001',
            'vnp_CardType': 'ATM',
            'vnp_OrderInfo': 'Thanh toan workshop LC-VNP00001',
            'vnp_PayDate': '20261205224500',
            'vnp_ResponseCode': '00',
            'vnp_TmnCode': TEST_TMN_CODE,
            'vnp_TransactionNo': '14567890',
            'vnp_TransactionStatus': '00',
            'vnp_TxnRef': payment.payment_code,
        })
        res = self.client.get('/api/v1/payments/vnpay/return/', params)
        self.assertEqual(res.status_code, 200)
        data = res.json()['data']
        self.assertTrue(data['is_success'])
        self.assertEqual(data['response_code'], '00')
        self.assertEqual(data['booking']['booking_code'], 'LC-VNP00001')

        payment.refresh_from_db()
        self.booking.refresh_from_db()
        self.assertEqual(payment.status, Payment.PaymentRecordStatus.SUCCESS)
        self.assertEqual(payment.provider_transaction_id, '14567890')
        # Paid workshop bookings auto-confirm so Tourist immediately gets E-Ticket & QR
        self.assertEqual(self.booking.status, WorkshopBooking.BookingStatus.CONFIRMED)

    @override_settings(
        VNPAY_TMN_CODE=TEST_TMN_CODE,
        VNPAY_HASH_SECRET=TEST_HASH_SECRET,
    )
    def test_vnpay_return_rejects_tampered_checksum_and_amount(self):
        payment = Payment.objects.create(
            payment_code='PAY-TEST0002',
            booking=self.booking,
            payment_method='VNPAY',
            amount=Decimal('900000.00'),
            status=Payment.PaymentRecordStatus.PENDING,
        )
        bad_hash_params = {
            'vnp_Amount': '90000000',
            'vnp_ResponseCode': '00',
            'vnp_TransactionStatus': '00',
            'vnp_TxnRef': payment.payment_code,
            'vnp_SecureHash': 'deadbeef0000',
        }
        res_bad = self.client.get('/api/v1/payments/vnpay/return/', bad_hash_params)
        self.assertEqual(res_bad.status_code, 400)

        wrong_amount_params = self._sign_params({
            'vnp_Amount': '10000000',
            'vnp_ResponseCode': '00',
            'vnp_TransactionStatus': '00',
            'vnp_TxnRef': payment.payment_code,
        })
        res_amt = self.client.get('/api/v1/payments/vnpay/return/', wrong_amount_params)
        self.assertEqual(res_amt.status_code, 400)

        payment.refresh_from_db()
        self.assertEqual(payment.status, Payment.PaymentRecordStatus.PENDING)

    @override_settings(
        VNPAY_TMN_CODE=TEST_TMN_CODE,
        VNPAY_HASH_SECRET=TEST_HASH_SECRET,
    )
    def test_vnpay_return_cancelled_marks_payment_cancelled(self):
        payment = Payment.objects.create(
            payment_code='PAY-TEST0003',
            booking=self.booking,
            payment_method='VNPAY',
            amount=Decimal('900000.00'),
            status=Payment.PaymentRecordStatus.PENDING,
        )
        params = self._sign_params({
            'vnp_Amount': '90000000',
            'vnp_ResponseCode': '24',
            'vnp_TransactionStatus': '02',
            'vnp_TxnRef': payment.payment_code,
        })
        res = self.client.get('/api/v1/payments/vnpay/return/', params)
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.json()['data']['is_success'])
        payment.refresh_from_db()
        self.assertEqual(payment.status, Payment.PaymentRecordStatus.CANCELLED)

    @override_settings(
        VNPAY_TMN_CODE=TEST_TMN_CODE,
        VNPAY_HASH_SECRET=TEST_HASH_SECRET,
    )
    def test_vnpay_ipn_contract_and_idempotency(self):
        payment = Payment.objects.create(
            payment_code='PAY-TEST0004',
            booking=self.booking,
            payment_method='VNPAY',
            amount=Decimal('900000.00'),
            status=Payment.PaymentRecordStatus.PENDING,
        )
        params = self._sign_params({
            'vnp_Amount': '90000000',
            'vnp_ResponseCode': '00',
            'vnp_TransactionStatus': '00',
            'vnp_TransactionNo': '99887766',
            'vnp_TxnRef': payment.payment_code,
        })
        res1 = self.client.get('/api/v1/payments/vnpay/ipn/', params)
        self.assertEqual(res1.json()['RspCode'], '00')

        # Second IPN call returns 02 (Order already confirmed)
        res2 = self.client.get('/api/v1/payments/vnpay/ipn/', params)
        self.assertEqual(res2.json()['RspCode'], '02')

        # Invalid checksum returns 97
        params['vnp_SecureHash'] = 'tampered'
        res3 = self.client.get('/api/v1/payments/vnpay/ipn/', params)
        self.assertEqual(res3.json()['RspCode'], '97')

    @override_settings(DEBUG=True, VNPAY_TMN_CODE='', VNPAY_HASH_SECRET='')
    def test_dev_simulator_end_to_end_when_keys_not_configured(self):
        create_res = self.client.post(
            '/api/v1/payments/vnpay/create-url/',
            {'booking_id': self.booking.booking_id},
            format='json',
        )
        self.assertEqual(create_res.status_code, 201)
        data = create_res.json()['data']
        self.assertEqual(data['gateway_mode'], 'DEV_SIMULATOR')
        self.assertFalse(data['configured'])

        sim_res = self.client.post(
            '/api/v1/payments/vnpay/simulate-sign/',
            {'payment_code': data['vnp_txn_ref'], 'response_code': '00', 'bank_code': 'NCB'},
            format='json',
        )
        self.assertEqual(sim_res.status_code, 200)
        signed_params = sim_res.json()['data']['params']

        ret_res = self.client.get('/api/v1/payments/vnpay/return/', signed_params)
        self.assertEqual(ret_res.status_code, 200)
        self.assertTrue(ret_res.json()['data']['is_success'])

    @override_settings(
        VNPAY_TMN_CODE=TEST_TMN_CODE,
        VNPAY_HASH_SECRET=TEST_HASH_SECRET,
    )
    def test_vnpay_duplicate_and_cancelled_order_create_refund_without_downgrading_status(self):
        from apps.orders.models import Order
        from apps.payments.models import Refund

        order = Order.objects.create(
            order_code='LC-ORD-DUP01',
            user=self.user,
            village=self.village,
            subtotal=Decimal('500000.00'),
            shipping_fee=Decimal('30000.00'),
            total_amount=Decimal('530000.00'),
            status=Order.OrderStatus.SHIPPED,
            payment_method='VNPAY',
            payment_status=Order.PaymentStatus.PAID,
        )
        p1 = Payment.objects.create(
            payment_code='PAY-DUP-0001',
            order=order,
            payment_method='VNPAY',
            amount=Decimal('530000.00'),
            status=Payment.PaymentRecordStatus.SUCCESS,
        )
        p2 = Payment.objects.create(
            payment_code='PAY-DUP-0002',
            order=order,
            payment_method='VNPAY',
            amount=Decimal('530000.00'),
            status=Payment.PaymentRecordStatus.PENDING,
        )
        params = self._sign_params({
            'vnp_Amount': '53000000',
            'vnp_ResponseCode': '00',
            'vnp_TransactionStatus': '00',
            'vnp_TransactionNo': '77778888',
            'vnp_TxnRef': p2.payment_code,
        })
        res = self.client.get('/api/v1/payments/vnpay/return/', params)
        self.assertEqual(res.status_code, 200)
        data = res.json()['data']
        self.assertFalse(data['is_success'])
        self.assertTrue(data['refund_required'])
        self.assertEqual(data['payment_outcome'], 'REFUND_REQUIRED')
        order.refresh_from_db()
        # Must NOT downgrade SHIPPED -> CONFIRMED
        self.assertEqual(order.status, Order.OrderStatus.SHIPPED)
        self.assertTrue(Refund.objects.filter(payment=p2, status=Refund.RefundStatus.REQUESTED).exists())
        self.assertFalse(Refund.objects.filter(payment=p1).exists())

        # Late callback on a CANCELLED order must return REFUND_REQUIRED (not is_success=True)
        cancelled_order = Order.objects.create(
            order_code='LC-ORD-CAN01',
            user=self.user,
            village=self.village,
            subtotal=Decimal('200000.00'),
            shipping_fee=Decimal('30000.00'),
            total_amount=Decimal('230000.00'),
            status=Order.OrderStatus.CANCELLED,
            payment_method='VNPAY',
            payment_status=Order.PaymentStatus.UNPAID,
        )
        p3 = Payment.objects.create(
            payment_code='PAY-CAN-0001',
            order=cancelled_order,
            payment_method='VNPAY',
            amount=Decimal('230000.00'),
            status=Payment.PaymentRecordStatus.PENDING,
        )
        params3 = self._sign_params({
            'vnp_Amount': '23000000',
            'vnp_ResponseCode': '00',
            'vnp_TransactionStatus': '00',
            'vnp_TransactionNo': '77779999',
            'vnp_TxnRef': p3.payment_code,
        })
        res3 = self.client.get('/api/v1/payments/vnpay/return/', params3)
        self.assertEqual(res3.status_code, 200)
        data3 = res3.json()['data']
        self.assertFalse(data3['is_success'])
        self.assertTrue(data3['refund_required'])
        self.assertTrue(Refund.objects.filter(payment=p3, status=Refund.RefundStatus.REQUESTED).exists())

    def test_tourist_security_hardening_chatbot_idor_village_email_and_logout_blacklist(self):
        from apps.chatbot.models import ChatSession
        from apps.accounts.views import get_tokens_for_user

        # 1. Public village API hides manager_email
        anon = APIClient()
        v_res = anon.get('/api/v1/villages/')
        self.assertEqual(v_res.status_code, 200)
        v_list = v_res.json()['data']
        self.assertTrue(len(v_list) >= 1)
        self.assertNotIn('manager_email', v_list[0])

        # 2. Chatbot session IDOR protection
        other_user = User.objects.create(
            email='other.tourist@localcraft.vn',
            full_name='Khách khác',
            status=User.UserStatus.ACTIVE,
        )
        other_user.set_password('Pass1234!')
        other_user.save()
        private_session = ChatSession.objects.create(
            user=other_user,
            session_title='Private chat',
            status=ChatSession.SessionStatus.ACTIVE,
        )
        idor_res = self.client.post(
            '/api/v1/chatbot/query/',
            {'message': 'Xin chào', 'session_id': private_session.chat_session_id},
            format='json',
        )
        self.assertEqual(idor_res.status_code, 403)

        # 3. Logout blacklists refresh token so subsequent refresh fails
        tokens = get_tokens_for_user(self.user)
        logout_res = self.client.post('/api/v1/auth/logout/', {'refresh': tokens['refresh']}, format='json')
        self.assertEqual(logout_res.status_code, 200)
        refresh_res = anon.post('/api/v1/auth/token/refresh/', {'refresh': tokens['refresh']}, format='json')
        self.assertEqual(refresh_res.status_code, 401)


class TouristBusinessLogicAndRealtimeTests(TestCase):
    """Comprehensive tests for business-logic fixes, refunds with bank details, and realtime notifications."""

    def setUp(self):
        self.client = APIClient()
        self.tourist_role, _ = Role.objects.get_or_create(
            role_code='TOURIST', defaults={'role_name': 'Du khách'}
        )
        self.admin_role, _ = Role.objects.get_or_create(
            role_code='ADMIN', defaults={'role_name': 'Quản trị viên'}
        )
        self.village_role, _ = Role.objects.get_or_create(
            role_code='CRAFT_VILLAGE', defaults={'role_name': 'Làng nghề'}
        )

        self.tourist = User.objects.create(
            email='biz.tourist@localcraft.vn',
            full_name='Trần Minh Khôi',
            phone='0912345678',
            status=User.UserStatus.ACTIVE,
            email_verified_at=timezone.now(),
        )
        self.tourist.set_password('OldPass123!')
        self.tourist.save()
        UserRole.objects.create(user=self.tourist, role=self.tourist_role)

        self.admin = User.objects.create(
            email='biz.admin@localcraft.vn',
            full_name='Quản Trị Viên',
            status=User.UserStatus.ACTIVE,
            email_verified_at=timezone.now(),
        )
        self.admin.set_password('AdminPass123!')
        self.admin.save()
        UserRole.objects.create(user=self.admin, role=self.admin_role)

        self.village = CraftVillage.objects.create(
            village_name='Làng Gốm Chu Đậu',
            slug='lang-gom-chu-dau-biz',
            province='Hải Dương',
            status=CraftVillage.VillageStatus.ACTIVE,
        )
        self.category = Category.objects.create(
            category_name='Gốm Sứ Biz',
            slug='gom-su-biz',
        )
        self.artisan = ArtisanProfile.objects.create(
            village=self.village,
            display_name='Nghệ nhân Lê Văn An',
            experience_years=20,
        )
        from apps.products.models import Product, ProductVariant, Inventory
        self.product = Product.objects.create(
            village=self.village,
            artisan=self.artisan,
            category=self.category,
            product_name='Bình Gốm Hoa Lam',
            slug='binh-gom-hoa-lam-biz',
            base_price=Decimal('500000.00'),
            status=Product.ProductStatus.APPROVED,
        )
        self.variant = ProductVariant.objects.create(
            product=self.product,
            sku='BGH-001',
            variant_name='Cỡ lớn 35cm',
            price=Decimal('500000.00'),
            is_active=True,
        )
        self.inventory = Inventory.objects.create(
            variant=self.variant,
            quantity=5,
            reserved_quantity=0,
        )

    def test_01_paid_order_cancel_refund_request_and_admin_review_with_realtime_notifications(self):
        from apps.orders.models import Order, OrderItem
        from apps.notifications.models import Notification

        self.client.force_authenticate(user=self.tourist)
        order = Order.objects.create(
            order_code='LC-REF-ORD01',
            user=self.tourist,
            village=self.village,
            subtotal=Decimal('500000.00'),
            shipping_fee=Decimal('30000.00'),
            total_amount=Decimal('530000.00'),
            status=Order.OrderStatus.CONFIRMED,
            payment_method='VNPAY',
            payment_status=Order.PaymentStatus.PAID,
            recipient_name='Trần Minh Khôi',
            recipient_phone='0912345678',
            shipping_address='123 Đường Láng, Đống Đa, Hà Nội',
        )
        OrderItem.objects.create(
            order=order,
            variant=self.variant,
            product_name_snapshot='Bình Gốm Hoa Lam',
            variant_name_snapshot='Cỡ lớn 35cm',
            sku_snapshot='BGH-001',
            quantity=1,
            unit_price=Decimal('500000.00'),
            line_total=Decimal('500000.00'),
        )
        pay = Payment.objects.create(
            payment_code='PAY-REF-ORD01',
            order=order,
            payment_method='VNPAY',
            amount=Decimal('530000.00'),
            status=Payment.PaymentRecordStatus.SUCCESS,
            paid_at=timezone.now(),
        )

        # Cancelling PAID order without bank info must fail 400
        bad = self.client.post(f'/api/v1/orders/{order.order_id}/cancel/', {}, format='json')
        self.assertEqual(bad.status_code, 400)

        # Cancelling CONFIRMED PAID order creates a DRAFT Refund & sets order to CANCEL_REQUESTED
        ok = self.client.post(
            f'/api/v1/orders/{order.order_id}/cancel/',
            {
                'reason': 'Đặt nhầm kích thước bình gốm, muốn đổi sang mẫu khác',
                'bank_name': 'Techcombank',
                'bank_account_number': '19031234567890',
                'bank_account_holder': 'TRAN MINH KHOI',
            },
            format='json',
        )
        self.assertEqual(ok.status_code, 200)
        order.refresh_from_db()
        self.assertEqual(order.status, Order.OrderStatus.CANCEL_REQUESTED)
        draft_refund = Refund.objects.get(payment=pay)
        self.assertEqual(draft_refund.status, Refund.RefundStatus.DRAFT)

        # Admin cannot review a DRAFT refund before Craft Village approves cancellation
        self.client.force_authenticate(user=self.admin)
        draft_review = self.client.patch(
            f'/api/v1/payments/refunds/{draft_refund.refund_id}/review/',
            {'status': 'PROCESSING'},
            format='json',
        )
        self.assertEqual(draft_review.status_code, 400)

        # Village/Admin approves cancellation -> Order CANCELLED & DRAFT Refund promoted to REQUESTED
        approve_cancel = self.client.patch(
            f'/api/v1/orders/{order.order_id}/status/',
            {'status': 'CANCELLED'},
            format='json',
        )
        self.assertEqual(approve_cancel.status_code, 200)
        order.refresh_from_db()
        self.assertEqual(order.status, Order.OrderStatus.CANCELLED)

        refund = Refund.objects.get(payment=pay)
        self.assertEqual(refund.status, Refund.RefundStatus.REQUESTED)
        self.assertEqual(refund.bank_name, 'Techcombank')
        self.assertEqual(refund.bank_account_number, '19031234567890')
        self.assertEqual(refund.bank_account_holder, 'TRAN MINH KHOI')
        self.assertEqual(refund.amount_requested, Decimal('530000.00'))

        # Admin and Tourist both receive notifications
        self.assertTrue(
            Notification.objects.filter(
                user=self.admin, notification_type='ADMIN_REFUND_REQUEST'
            ).exists()
        )
        self.assertTrue(
            Notification.objects.filter(
                user=self.tourist, notification_type='REFUND_REQUESTED'
            ).exists()
        )

        # Admin lists and completes refund -> Order & Payment marked REFUNDED + Tourist notified
        self.client.force_authenticate(user=self.admin)
        list_res = self.client.get('/api/v1/payments/refunds/')
        self.assertEqual(list_res.status_code, 200)
        self.assertTrue(any(r['refund_id'] == refund.refund_id for r in list_res.json()['data']))

        # Attempting to jump straight from REQUESTED -> COMPLETED must be rejected
        shortcut_res = self.client.patch(
            f'/api/v1/payments/refunds/{refund.refund_id}/review/',
            {
                'status': 'COMPLETED',
                'transfer_proof_url': 'https://example.com/bill.png',
            },
            format='json',
        )
        self.assertEqual(shortcut_res.status_code, 400)

        # Step 1: Admin approves refund -> status becomes PROCESSING (Đang chuyển khoản)
        approve_res = self.client.patch(
            f'/api/v1/payments/refunds/{refund.refund_id}/review/',
            {
                'status': 'PROCESSING',
                'admin_note': 'Chấp nhận duyệt hoàn tiền, chuẩn bị chuyển khoản.',
            },
            format='json',
        )
        self.assertEqual(approve_res.status_code, 200)
        refund.refresh_from_db()
        self.assertEqual(refund.status, Refund.RefundStatus.PROCESSING)

        # Completing without transfer_proof_url must be rejected
        no_bill_res = self.client.patch(
            f'/api/v1/payments/refunds/{refund.refund_id}/review/',
            {
                'status': 'COMPLETED',
                'admin_note': 'Quên đính kèm bill.',
            },
            format='json',
        )
        self.assertEqual(no_bill_res.status_code, 400)

        # Step 2: Admin submits transfer proof bill -> COMPLETED, Order & Payment marked REFUNDED
        rev_res = self.client.patch(
            f'/api/v1/payments/refunds/{refund.refund_id}/review/',
            {
                'status': 'COMPLETED',
                'transfer_proof_url': 'https://res.cloudinary.com/demo/image/upload/refund-bill-001.jpg',
                'admin_note': 'Đã chuyển khoản hoàn tiền qua Techcombank.',
            },
            format='json',
        )
        self.assertEqual(rev_res.status_code, 200)
        refund.refresh_from_db()
        pay.refresh_from_db()
        order.refresh_from_db()
        self.assertEqual(refund.status, Refund.RefundStatus.COMPLETED)
        self.assertEqual(
            refund.transfer_proof_url,
            'https://res.cloudinary.com/demo/image/upload/refund-bill-001.jpg',
        )
        self.assertEqual(pay.status, Payment.PaymentRecordStatus.REFUNDED)
        self.assertEqual(order.payment_status, Order.PaymentStatus.REFUNDED)
        self.assertTrue(
            Notification.objects.filter(
                user=self.tourist, notification_type='REFUND_COMPLETED'
            ).exists()
        )

    def test_02_order_confirm_received_lazy_expiry_and_vnpay_on_cod_blocked(self):
        from apps.orders.models import Order, OrderItem
        from apps.orders.views import expire_unpaid_orders

        self.client.force_authenticate(user=self.tourist)

        # 1. COD order cannot create VNPay URL
        cod_order = Order.objects.create(
            order_code='LC-COD-BLOCK1',
            user=self.tourist,
            village=self.village,
            subtotal=Decimal('500000.00'),
            shipping_fee=Decimal('30000.00'),
            total_amount=Decimal('530000.00'),
            status=Order.OrderStatus.SHIPPED,
            payment_method='COD',
            payment_status=Order.PaymentStatus.UNPAID,
        )
        vnp_res = self.client.post(
            '/api/v1/payments/vnpay/create-url/',
            {'order_id': cod_order.order_id},
            format='json',
        )
        self.assertEqual(vnp_res.status_code, 400)

        # 2. Tourist confirms received: SHIPPED -> COMPLETED (and COD auto-marks PAID!)
        conf_res = self.client.post(f'/api/v1/orders/{cod_order.order_id}/confirm-received/')
        self.assertEqual(conf_res.status_code, 200)
        cod_order.refresh_from_db()
        self.assertEqual(cod_order.status, Order.OrderStatus.COMPLETED)
        self.assertEqual(cod_order.payment_status, Order.PaymentStatus.PAID)

        # 3. Expired unpaid VNPAY order auto-cancels and restores inventory
        self.inventory.quantity = 3
        self.inventory.save()
        exp_order = Order.objects.create(
            order_code='LC-EXP-ORD01',
            user=self.tourist,
            village=self.village,
            subtotal=Decimal('500000.00'),
            shipping_fee=Decimal('30000.00'),
            total_amount=Decimal('530000.00'),
            status=Order.OrderStatus.PENDING,
            payment_method='VNPAY',
            payment_status=Order.PaymentStatus.UNPAID,
            expires_at=timezone.now() - timedelta(minutes=5),
        )
        OrderItem.objects.create(
            order=exp_order,
            variant=self.variant,
            quantity=2,
            unit_price=Decimal('500000.00'),
            line_total=Decimal('1000000.00'),
        )
        expired_count = expire_unpaid_orders()
        self.assertGreaterEqual(expired_count, 1)
        exp_order.refresh_from_db()
        self.inventory.refresh_from_db()
        self.assertEqual(exp_order.status, Order.OrderStatus.CANCELLED)
        self.assertEqual(self.inventory.quantity, 5)

    def test_03_workshop_24h_refund_policy_expiry_overlap_and_orphan_seat_fix(self):
        from apps.bookings.views import expire_unpaid_bookings

        ws = Workshop.objects.create(
            village=self.village,
            artisan=self.artisan,
            category=self.category,
            workshop_name='WS Chu Đậu',
            slug='ws-chu-dau-biz',
            description='Trải nghiệm vẽ gốm',
            duration_minutes=120,
            price_per_person=Decimal('400000.00'),
            min_participants=2,
            location_address='Chu Đậu, Hải Dương',
            status=Workshop.WorkshopStatus.APPROVED,
        )

        # 1. Orphan seat fix: session capacity=3, already has 2 booked -> 1 guest can book remaining 1 seat!
        sess_orphan = WorkshopSession.objects.create(
            workshop=ws,
            start_at=timezone.now() + timedelta(days=2),
            end_at=timezone.now() + timedelta(days=2, hours=2),
            capacity=3,
            booked_participants=2,
            price_per_person=Decimal('400000.00'),
            status=WorkshopSession.SessionStatus.OPEN,
        )
        self.client.force_authenticate(user=self.tourist)
        bk_res = self.client.post(
            '/api/v1/bookings/',
            {
                'workshop_id': ws.workshop_id,
                'session_id': sess_orphan.session_id,
                'participant_count': 1,
                'contact_name': 'Trần Minh Khôi',
                'contact_phone': '0912345678',
                'contact_email': 'biz.tourist@localcraft.vn',
            },
            format='json',
        )
        self.assertEqual(bk_res.status_code, 201)
        bk1_id = bk_res.json()['data']['booking_id']
        sess_orphan.refresh_from_db()
        self.assertEqual(sess_orphan.status, WorkshopSession.SessionStatus.FULL)

        # 2. Overlapping booking for same user must be rejected
        sess_overlap = WorkshopSession.objects.create(
            workshop=ws,
            start_at=sess_orphan.start_at + timedelta(minutes=30),
            end_at=sess_orphan.end_at + timedelta(minutes=30),
            capacity=10,
            booked_participants=0,
            price_per_person=Decimal('400000.00'),
            status=WorkshopSession.SessionStatus.OPEN,
        )
        overlap_res = self.client.post(
            '/api/v1/bookings/',
            {
                'workshop_id': ws.workshop_id,
                'session_id': sess_overlap.session_id,
                'participant_count': 2,
            },
            format='json',
        )
        self.assertEqual(overlap_res.status_code, 400)

        # 3. Lazy expiry auto-cancels booking, frees seats, and flips FULL -> OPEN
        WorkshopBooking.objects.filter(pk=bk1_id).update(expires_at=timezone.now() - timedelta(minutes=2))
        self.assertGreaterEqual(expire_unpaid_bookings(), 1)
        bk1 = WorkshopBooking.objects.get(pk=bk1_id)
        sess_orphan.refresh_from_db()
        self.assertEqual(bk1.status, WorkshopBooking.BookingStatus.CANCELLED)
        self.assertEqual(sess_orphan.booked_participants, 2)
        self.assertEqual(sess_orphan.status, WorkshopSession.SessionStatus.OPEN)

        # 3b. Legacy unpaid PENDING booking with expires_at=NULL and past start_at is auto-cancelled
        sess_legacy_past = WorkshopSession.objects.create(
            workshop=ws,
            start_at=timezone.now() - timedelta(days=2),
            end_at=timezone.now() - timedelta(days=2) + timedelta(hours=3),
            capacity=6,
            booked_participants=2,
            price_per_person=Decimal('400000.00'),
            status=WorkshopSession.SessionStatus.OPEN,
        )
        bk_legacy = WorkshopBooking.objects.create(
            booking_code='LC-LEGACY-PAST01',
            user=self.tourist,
            session=sess_legacy_past,
            participant_count=2,
            unit_price=Decimal('400000.00'),
            total_amount=Decimal('800000.00'),
            status=WorkshopBooking.BookingStatus.PENDING,
            expires_at=None,
        )
        self.assertGreaterEqual(expire_unpaid_bookings(), 1)
        bk_legacy.refresh_from_db()
        self.assertEqual(bk_legacy.status, WorkshopBooking.BookingStatus.CANCELLED)

        # 4. Cancelling PAID booking <24h before start refunds 50%
        sess_soon = WorkshopSession.objects.create(
            workshop=ws,
            start_at=timezone.now() + timedelta(hours=10),
            end_at=timezone.now() + timedelta(hours=12),
            capacity=5,
            booked_participants=1,
            price_per_person=Decimal('400000.00'),
            status=WorkshopSession.SessionStatus.OPEN,
        )
        bk_soon = WorkshopBooking.objects.create(
            booking_code='BK-SOON-50',
            user=self.tourist,
            session=sess_soon,
            participant_count=1,
            unit_price=Decimal('400000.00'),
            total_amount=Decimal('400000.00'),
            status=WorkshopBooking.BookingStatus.CONFIRMED,
        )
        pay_soon = Payment.objects.create(
            payment_code='PAY-SOON-50',
            booking=bk_soon,
            payment_method='VNPAY',
            amount=Decimal('400000.00'),
            status=Payment.PaymentRecordStatus.SUCCESS,
            paid_at=timezone.now(),
        )
        cancel_50 = self.client.post(
            f'/api/v1/bookings/{bk_soon.booking_id}/cancel/',
            {
                'reason': 'Bận đột xuất sát giờ học',
                'bank_name': 'MB Bank',
                'bank_account_number': '999988887777',
                'bank_account_holder': 'TRAN MINH KHOI',
            },
            format='json',
        )
        self.assertEqual(cancel_50.status_code, 200)
        rf50 = Refund.objects.get(payment=pay_soon)
        self.assertEqual(rf50.amount_requested, Decimal('200000.00'))

    def test_04_account_reregister_unverified_password_change_revokes_tokens_review_crud_and_sse_auth(self):
        from apps.accounts.views import get_tokens_for_user
        from apps.reviews.models import Review

        anon = APIClient()
        # 1. Re-registering an unverified INACTIVE account succeeds instead of permanently locking out
        reg1 = anon.post(
            '/api/v1/auth/register/',
            {
                'email': 'unverified.retry@localcraft.vn',
                'password': 'Password123!',
                'full_name': 'Khách Thử 1',
                'phone': '0977111222',
            },
            format='json',
        )
        self.assertEqual(reg1.status_code, 201)
        reg2 = anon.post(
            '/api/v1/auth/register/',
            {
                'email': 'unverified.retry@localcraft.vn',
                'password': 'Password456!',
                'full_name': 'Khách Thử 2',
                'phone': '0977111222',
            },
            format='json',
        )
        self.assertEqual(reg2.status_code, 201)

        # 2. Change password revokes old refresh token and returns fresh tokens
        old_tokens = get_tokens_for_user(self.tourist)
        self.client.force_authenticate(user=self.tourist)
        cp_res = self.client.post(
            '/api/v1/auth/change-password/',
            {'current_password': 'OldPass123!', 'new_password': 'NewPass123!'},
            format='json',
        )
        self.assertEqual(cp_res.status_code, 200)
        self.assertIn('tokens', cp_res.json()['data'])
        # Old refresh token must be blacklisted
        ref_old = anon.post('/api/v1/auth/token/refresh/', {'refresh': old_tokens['refresh']}, format='json')
        self.assertEqual(ref_old.status_code, 401)

        # 3. Review edit & delete by owner
        rev = Review.objects.create(
            user=self.tourist,
            product=self.product,
            rating=4,
            title='Khá đẹp',
            content='Gốm đẹp và chắc tay.',
        )
        patch_rev = self.client.patch(
            f'/api/v1/reviews/{rev.review_id}/',
            {'rating': 5, 'content': 'Cập nhật: Rất tuyệt vời!'},
            format='json',
        )
        self.assertEqual(patch_rev.status_code, 200)
        rev.refresh_from_db()
        self.assertEqual(rev.rating, 5)
        del_rev = self.client.delete(f'/api/v1/reviews/{rev.review_id}/')
        self.assertEqual(del_rev.status_code, 200)
        self.assertFalse(Review.objects.filter(pk=rev.review_id).exists())

        # 4. Realtime SSE stream rejects unauthenticated request (401)
        sse_unauth = anon.get('/api/v1/notifications/stream/')
        self.assertEqual(sse_unauth.status_code, 401)

    @override_settings(
        EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
        VNPAY_TMN_CODE=TEST_TMN_CODE,
        VNPAY_HASH_SECRET=TEST_HASH_SECRET,
    )
    def test_05_per_entity_refund_policy_auto_emails_and_soft_lock_user(self):
        from django.core import mail
        from apps.orders.models import Order, OrderItem
        from apps.payments.models import RefundPolicy

        self.client.force_authenticate(user=self.tourist)

        # 1. Per-village PRODUCT RefundPolicy (80% - 10,000 VND fee) applies to all product orders of self.village
        prod_pol = RefundPolicy.objects.create(
            policy_name='Chính sách đơn hàng Làng Gốm Chu Đậu (80%)',
            applies_to=RefundPolicy.AppliesTo.PRODUCT,
            village=self.village,
            refund_percentage=Decimal('80.00'),
            fixed_fee=Decimal('10000.00'),
            description='Hoàn 80% giá trị đơn hàng sản phẩm (trừ phí kiểm định 10.000₫) khi hủy trước khi xưởng đóng gói.',
            effective_from=timezone.now() - timedelta(days=1),
            status='ACTIVE',
        )
        prod_detail = self.client.get(f'/api/v1/products/slug/{self.product.slug}/')
        self.assertEqual(prod_detail.status_code, 200)
        self.assertEqual(prod_detail.json()['data']['refund_policy']['refund_percentage'], 80.0)
        self.assertEqual(prod_detail.json()['data']['refund_policy']['source'], 'VILLAGE_POLICY')

        paid_ord = Order.objects.create(
            order_code='LC-POL-ORD01',
            user=self.tourist,
            village=self.village,
            subtotal=Decimal('500000.00'),
            shipping_fee=Decimal('30000.00'),
            total_amount=Decimal('530000.00'),
            status=Order.OrderStatus.CONFIRMED,
            payment_method='VNPAY',
            payment_status=Order.PaymentStatus.PAID,
            recipient_name='Trần Minh Khôi',
            recipient_phone='0912345678',
            shipping_address='123 Đường Láng, Đống Đa, Hà Nội',
        )
        OrderItem.objects.create(
            order=paid_ord,
            variant=self.variant,
            product_name_snapshot='Bình Gốm Hoa Lam',
            variant_name_snapshot='Cỡ lớn 35cm',
            sku_snapshot='BGH-001',
            quantity=1,
            unit_price=Decimal('500000.00'),
            line_total=Decimal('500000.00'),
        )
        pay_ord = Payment.objects.create(
            payment_code='PAY-POL-ORD01',
            order=paid_ord,
            payment_method='VNPAY',
            amount=Decimal('530000.00'),
            status=Payment.PaymentRecordStatus.SUCCESS,
            paid_at=timezone.now(),
        )
        cancel_res = self.client.post(
            f'/api/v1/orders/{paid_ord.order_id}/cancel/',
            {
                'reason': 'Đổi ý trước khi xưởng đóng gói tác phẩm',
                'bank_name': 'Vietcombank',
                'bank_account_number': '0123456789',
                'bank_account_holder': 'TRAN MINH KHOI',
            },
            format='json',
        )
        self.assertEqual(cancel_res.status_code, 200)
        paid_ord.refresh_from_db()
        self.assertEqual(paid_ord.status, Order.OrderStatus.CANCEL_REQUESTED)
        # Village/Admin approves cancellation -> Refund created with policy calculation
        self.client.force_authenticate(user=self.admin)
        approve_ord_cancel = self.client.patch(
            f'/api/v1/orders/{paid_ord.order_id}/status/',
            {'status': 'CANCELLED'},
            format='json',
        )
        self.assertEqual(approve_ord_cancel.status_code, 200)
        self.client.force_authenticate(user=self.tourist)
        rf_ord = Refund.objects.get(payment=pay_ord)
        # 500,000 * 80% - 10,000 + 30,000 (unshipped shipping refund) = 420,000
        self.assertEqual(rf_ord.amount_requested, Decimal('420000.00'))
        self.assertEqual(rf_ord.refund_policy_id, prod_pol.refund_policy_id)

        # 2. Per-village WORKSHOP RefundPolicy (>=48h -> 90%, <48h -> 30%) applies to all workshops of self.village
        ws_custom = Workshop.objects.create(
            village=self.village,
            artisan=self.artisan,
            category=self.category,
            workshop_name='WS Nung Gốm Men Ngọc',
            slug='ws-nung-gom-men-ngoc-pol',
            description='Trải nghiệm chuyên sâu',
            duration_minutes=180,
            price_per_person=Decimal('500000.00'),
            min_participants=1,
            location_address='Chu Đậu, Hải Dương',
            status=Workshop.WorkshopStatus.APPROVED,
        )
        RefundPolicy.objects.create(
            policy_name='Chính sách Workshop Chu Đậu >=48h hoàn 90%',
            applies_to=RefundPolicy.AppliesTo.WORKSHOP,
            village=self.village,
            hours_before_start=48,
            refund_percentage=Decimal('90.00'),
            effective_from=timezone.now() - timedelta(days=1),
            status='ACTIVE',
        )
        ws_pol_30 = RefundPolicy.objects.create(
            policy_name='Chính sách Workshop Chu Đậu <48h hoàn 30%',
            applies_to=RefundPolicy.AppliesTo.WORKSHOP,
            village=self.village,
            hours_before_start=0,
            refund_percentage=Decimal('30.00'),
            effective_from=timezone.now() - timedelta(days=1),
            status='ACTIVE',
        )
        sess_30h = WorkshopSession.objects.create(
            workshop=ws_custom,
            start_at=timezone.now() + timedelta(hours=30),
            end_at=timezone.now() + timedelta(hours=33),
            capacity=6,
            booked_participants=1,
            price_per_person=Decimal('500000.00'),
            status=WorkshopSession.SessionStatus.OPEN,
        )
        bk_30h = WorkshopBooking.objects.create(
            booking_code='BK-POL-30H',
            user=self.tourist,
            session=sess_30h,
            participant_count=1,
            unit_price=Decimal('500000.00'),
            total_amount=Decimal('500000.00'),
            status=WorkshopBooking.BookingStatus.CONFIRMED,
            contact_name='Trần Minh Khôi',
            contact_email='biz.tourist@localcraft.vn',
        )
        pay_bk = Payment.objects.create(
            payment_code='PAY-POL-BK30',
            booking=bk_30h,
            payment_method='VNPAY',
            amount=Decimal('500000.00'),
            status=Payment.PaymentRecordStatus.SUCCESS,
            paid_at=timezone.now(),
        )
        c_bk = self.client.post(
            f'/api/v1/bookings/{bk_30h.booking_id}/cancel/',
            {
                'reason': 'Thay đổi kế hoạch cá nhân trước 30 giờ',
                'bank_name': 'ACB',
                'bank_account_number': '1122334455',
                'bank_account_holder': 'TRAN MINH KHOI',
            },
            format='json',
        )
        self.assertEqual(c_bk.status_code, 200)
        rf_bk = Refund.objects.get(payment=pay_bk)
        self.assertEqual(rf_bk.amount_requested, Decimal('150000.00'))
        self.assertEqual(rf_bk.refund_policy_id, ws_pol_30.refund_policy_id)

        # 3. Auto email invoice on COD order & Auto email E-Ticket with inline QR on VNPay workshop payment
        mail.outbox.clear()
        with self.captureOnCommitCallbacks(execute=True):
            cod_res = self.client.post(
                '/api/v1/orders/',
                {
                    'variant_id': self.variant.variant_id,
                    'quantity': 1,
                    'recipient_name': 'Trần Minh Khôi',
                    'recipient_phone': '0912345678',
                    'shipping_address': 'Số 24 Đường Láng, Đống Đa, Hà Nội',
                    'payment_method': 'COD',
                },
                format='json',
            )
        self.assertEqual(cod_res.status_code, 201)
        cod_code = cod_res.json()['data']['orders'][0]['order_code']
        self.assertTrue(any(cod_code in m.subject for m in mail.outbox))

        mail.outbox.clear()
        sess_qr = WorkshopSession.objects.create(
            workshop=ws_custom,
            start_at=timezone.now() + timedelta(days=5),
            end_at=timezone.now() + timedelta(days=5, hours=3),
            capacity=6,
            booked_participants=1,
            price_per_person=Decimal('500000.00'),
            status=WorkshopSession.SessionStatus.OPEN,
        )
        bk_qr = WorkshopBooking.objects.create(
            booking_code='BK-EMAIL-QR01',
            user=self.tourist,
            session=sess_qr,
            participant_count=1,
            unit_price=Decimal('500000.00'),
            total_amount=Decimal('500000.00'),
            status=WorkshopBooking.BookingStatus.PENDING,
            contact_name='Trần Minh Khôi',
            contact_email='ticket.guest@localcraft.vn',
        )
        pay_qr = Payment.objects.create(
            payment_code='PAY-EMAIL-QR01',
            booking=bk_qr,
            payment_method='VNPAY',
            amount=Decimal('500000.00'),
            status=Payment.PaymentRecordStatus.PENDING,
        )
        vnp_params = {
            'vnp_Amount': '50000000',
            'vnp_BankCode': 'NCB',
            'vnp_ResponseCode': '00',
            'vnp_TransactionStatus': '00',
            'vnp_TransactionNo': '99887766',
            'vnp_TxnRef': pay_qr.payment_code,
        }
        vnp_params['vnp_SecureHash'] = compute_hmac_sha512(
            TEST_HASH_SECRET, build_hash_data(vnp_params)
        )
        with self.captureOnCommitCallbacks(execute=True):
            vnp_ret = self.client.get('/api/v1/payments/vnpay/return/', vnp_params)
        self.assertEqual(vnp_ret.status_code, 200)
        ticket_emails = [m for m in mail.outbox if 'BK-EMAIL-QR01' in m.subject]
        self.assertEqual(len(ticket_emails), 1)
        self.assertEqual(ticket_emails[0].to, ['ticket.guest@localcraft.vn'])
        # Inline PNG QR code attached
        self.assertTrue(len(ticket_emails[0].attachments) >= 1)

        # 4. No return/exchange flow: COMPLETED order rejected by POST /payments/refunds/
        deliv_ord = Order.objects.create(
            order_code='LC-COMP-NORET',
            user=self.tourist,
            village=self.village,
            subtotal=Decimal('500000.00'),
            shipping_fee=Decimal('30000.00'),
            total_amount=Decimal('530000.00'),
            status=Order.OrderStatus.COMPLETED,
            payment_method='COD',
            payment_status=Order.PaymentStatus.PAID,
        )
        Payment.objects.create(
            payment_code='PAY-COMP-NORET',
            order=deliv_ord,
            payment_method='COD',
            amount=Decimal('530000.00'),
            status=Payment.PaymentRecordStatus.SUCCESS,
        )
        no_ret = self.client.post(
            '/api/v1/payments/refunds/',
            {
                'order_id': deliv_ord.order_id,
                'reason': 'Muốn đổi trả sau khi nhận hàng',
                'bank_name': 'Vietcombank',
                'bank_account_number': '0123456789',
                'bank_account_holder': 'TRAN MINH KHOI',
            },
            format='json',
        )
        self.assertEqual(no_ret.status_code, 400)

        # 4b. Admin/Village cannot cancel a CONFIRMED booking after session start_at has passed
        sess_past = WorkshopSession.objects.create(
            workshop=ws_custom,
            start_at=timezone.now() - timedelta(hours=2),
            end_at=timezone.now() - timedelta(hours=1),
            capacity=6,
            booked_participants=1,
            price_per_person=Decimal('500000.00'),
            status=WorkshopSession.SessionStatus.OPEN,
        )
        bk_past = WorkshopBooking.objects.create(
            booking_code='BK-PAST-NOCANCEL',
            user=self.tourist,
            session=sess_past,
            participant_count=1,
            unit_price=Decimal('500000.00'),
            total_amount=Decimal('500000.00'),
            status=WorkshopBooking.BookingStatus.CONFIRMED,
        )
        self.client.force_authenticate(user=self.admin)
        past_cancel = self.client.patch(
            f'/api/v1/bookings/{bk_past.booking_id}/status/',
            {'status': 'CANCELLED'},
            format='json',
        )
        self.assertEqual(past_cancel.status_code, 400)

        # 4c. Admin/Village cancelling PENDING order closes pending Payment rows
        pend_ord = Order.objects.create(
            order_code='LC-PEND-CLOSEPAY',
            user=self.tourist,
            village=self.village,
            subtotal=Decimal('500000.00'),
            shipping_fee=Decimal('30000.00'),
            total_amount=Decimal('530000.00'),
            status=Order.OrderStatus.PENDING,
            payment_method='VNPAY',
            payment_status=Order.PaymentStatus.UNPAID,
            expires_at=timezone.now() + timedelta(minutes=20),
        )
        pend_pay = Payment.objects.create(
            payment_code='PAY-PEND-CLOSE01',
            order=pend_ord,
            payment_method='VNPAY',
            amount=Decimal('530000.00'),
            status=Payment.PaymentRecordStatus.PENDING,
        )
        cancel_pend = self.client.patch(
            f'/api/v1/orders/{pend_ord.order_id}/status/',
            {'status': 'CANCELLED'},
            format='json',
        )
        self.assertEqual(cancel_pend.status_code, 200)
        pend_pay.refresh_from_db()
        self.assertEqual(pend_pay.status, Payment.PaymentRecordStatus.CANCELLED)

        # 5. Soft-lock convention: user.delete() locks account as SUSPENDED and keeps DB row & orders intact
        self.tourist.delete()
        self.tourist.refresh_from_db()
        self.assertEqual(self.tourist.status, User.UserStatus.SUSPENDED)
        self.assertTrue(Order.objects.filter(pk=paid_ord.order_id).exists())

    def test_07_order_cancel_pending_vs_confirmed_approve_and_reject(self):
        """
        Verify complete order cancellation & refund lifecycle:
        1. Paid PENDING order -> immediate CANCELLED + Refund(REQUESTED) sent to Admin.
        2. Paid CONFIRMED order -> CANCEL_REQUESTED + Refund(DRAFT, hidden from Admin):
           - Village rejects cancel -> Order back to CONFIRMED & Refund becomes REJECTED.
           - Village accepts cancel -> Order CANCELLED & Refund promoted DRAFT -> REQUESTED (visible to Admin).
        """
        from apps.orders.models import Order, OrderItem

        # 1. Paid PENDING order cancels immediately and creates REQUESTED refund for Admin
        self.client.force_authenticate(user=self.tourist)
        pending_ord = Order.objects.create(
            order_code='LC-PEND-IMM01',
            user=self.tourist,
            village=self.village,
            subtotal=Decimal('500000.00'),
            shipping_fee=Decimal('30000.00'),
            total_amount=Decimal('530000.00'),
            status=Order.OrderStatus.PENDING,
            payment_method='VNPAY',
            payment_status=Order.PaymentStatus.PAID,
        )
        OrderItem.objects.create(
            order=pending_ord,
            variant=self.variant,
            quantity=1,
            unit_price=Decimal('500000.00'),
            line_total=Decimal('500000.00'),
        )
        pending_pay = Payment.objects.create(
            payment_code='PAY-PEND-IMM01',
            order=pending_ord,
            payment_method='VNPAY',
            amount=Decimal('530000.00'),
            status=Payment.PaymentRecordStatus.SUCCESS,
            paid_at=timezone.now(),
        )
        res_pend = self.client.post(
            f'/api/v1/orders/{pending_ord.order_id}/cancel/',
            {
                'reason': 'Đổi ý khi đơn còn đang chờ xử lý',
                'bank_name': 'MB Bank',
                'bank_account_number': '0987654321',
                'bank_account_holder': 'TRAN MINH KHOI',
            },
            format='json',
        )
        self.assertEqual(res_pend.status_code, 200)
        pending_ord.refresh_from_db()
        self.assertEqual(pending_ord.status, Order.OrderStatus.CANCELLED)
        rf_pend = Refund.objects.get(payment=pending_pay)
        self.assertEqual(rf_pend.status, Refund.RefundStatus.REQUESTED)

        # 2. Paid CONFIRMED order -> CANCEL_REQUESTED + DRAFT refund -> Village REJECTS cancel -> CONFIRMED + REJECTED
        conf_ord = Order.objects.create(
            order_code='LC-CONF-REJ01',
            user=self.tourist,
            village=self.village,
            subtotal=Decimal('500000.00'),
            shipping_fee=Decimal('30000.00'),
            total_amount=Decimal('530000.00'),
            status=Order.OrderStatus.CONFIRMED,
            payment_method='VNPAY',
            payment_status=Order.PaymentStatus.PAID,
        )
        conf_pay = Payment.objects.create(
            payment_code='PAY-CONF-REJ01',
            order=conf_ord,
            payment_method='VNPAY',
            amount=Decimal('530000.00'),
            status=Payment.PaymentRecordStatus.SUCCESS,
            paid_at=timezone.now(),
        )
        res_req = self.client.post(
            f'/api/v1/orders/{conf_ord.order_id}/cancel/',
            {
                'reason': 'Muốn hủy đơn đã xác nhận vì đặt trùng',
                'bank_name': 'Vietcombank',
                'bank_account_number': '1234567890',
                'bank_account_holder': 'TRAN MINH KHOI',
            },
            format='json',
        )
        self.assertEqual(res_req.status_code, 200)
        conf_ord.refresh_from_db()
        self.assertEqual(conf_ord.status, Order.OrderStatus.CANCEL_REQUESTED)
        rf_draft = Refund.objects.get(payment=conf_pay)
        self.assertEqual(rf_draft.status, Refund.RefundStatus.DRAFT)

        # Admin must NOT see DRAFT refunds in /api/v1/admin/transactions/ or /api/v1/payments/refunds/
        self.client.force_authenticate(user=self.admin)
        admin_tx = self.client.get('/api/v1/admin/transactions/')
        self.assertEqual(admin_tx.status_code, 200)
        admin_refund_ids = [r['refund_id'] for r in admin_tx.json()['data']['refunds']]
        self.assertNotIn(rf_draft.refund_id, admin_refund_ids)
        self.assertIn(rf_pend.refund_id, admin_refund_ids)

        # Village/Admin rejects cancellation -> Order stays CONFIRMED & Refund becomes REJECTED
        rej_res = self.client.patch(
            f'/api/v1/orders/{conf_ord.order_id}/status/',
            {'status': 'CONFIRMED', 'reject_note': 'Xưởng đã đóng gói xong và chuẩn bị giao hàng'},
            format='json',
        )
        self.assertEqual(rej_res.status_code, 200)
        conf_ord.refresh_from_db()
        rf_draft.refresh_from_db()
        self.assertEqual(conf_ord.status, Order.OrderStatus.CONFIRMED)
        self.assertEqual(rf_draft.status, Refund.RefundStatus.REJECTED)
        self.assertIn('đóng gói xong', rf_draft.admin_note or '')



