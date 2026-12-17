"""
Comprehensive Unit & Cross-Endpoint Consistency Tests for Unified Revenue Service.
Covers every matrix cell:
  - COD Orders: PENDING/SHIPPED UNPAID (=0), COMPLETED PAID (=100%), CANCELLED (=0)
  - VNPay Orders: UNPAID (=0), PAID (=100%), CANCELLED + Refund REQUESTED/PROCESSING (=0, pending_refund),
                  CANCELLED + PARTIALLY_REFUNDED + Refund COMPLETED (=retained fee),
                  CANCELLED + REFUNDED + Refund COMPLETED (=0)
  - Workshop Bookings: PENDING UNPAID (=0), CONFIRMED (=100%), CHECKED_IN (=100%),
                       NO_SHOW (=100%, non-refundable),
                       CANCELLED + PARTIALLY_REFUNDED (<24h 50% kept),
                       CANCELLED + REFUNDED (>=24h 100% refunded -> 0)
  - Cross-endpoint invariant:
      AdminDashboard == Sum(AdminVillages) == AdminTransactions == Sum(VillageAnalytics) == WorkshopSummary
"""

from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Role, UserRole
from apps.bookings.models import WorkshopBooking
from apps.orders.models import Order
from apps.payments.models import Payment, Refund
from apps.payments.revenue_service import compute_revenue_summary
from apps.villages.models import CraftVillage
from apps.villages.services import VillageAnalyticsService
from apps.workshops.models import Workshop, WorkshopSession

User = get_user_model()


class UnifiedRevenueServiceTests(TestCase):
    def setUp(self):
        self.admin_role, _ = Role.objects.get_or_create(
            role_code=Role.RoleCode.ADMIN, defaults={'role_name': 'Admin'}
        )
        self.village_role, _ = Role.objects.get_or_create(
            role_code=Role.RoleCode.CRAFT_VILLAGE, defaults={'role_name': 'Craft Village'}
        )
        self.tourist_role, _ = Role.objects.get_or_create(
            role_code=Role.RoleCode.TOURIST, defaults={'role_name': 'Tourist'}
        )

        self.admin = User.objects.create_user(
            email='admin_rev@test.vn', password='Password123!', full_name='Admin Rev'
        )
        UserRole.objects.create(user=self.admin, role=self.admin_role)

        self.manager = User.objects.create_user(
            email='mgr_rev@test.vn', password='Password123!', full_name='Manager Rev'
        )
        UserRole.objects.create(user=self.manager, role=self.village_role)

        self.tourist = User.objects.create_user(
            email='tourist_rev@test.vn', password='Password123!', full_name='Tourist Rev'
        )
        UserRole.objects.create(user=self.tourist, role=self.tourist_role)

        self.village = CraftVillage.objects.create(
            village_name='Làng Gốm Test Doanh Thu',
            slug='lang-gom-test-doanh-thu',
            province='Hà Nội',
            manager_user=self.manager,
            status=CraftVillage.VillageStatus.ACTIVE,
        )

        self.workshop = Workshop.objects.create(
            village=self.village,
            workshop_name='Workshop Nặn Gốm Test',
            slug='workshop-nan-gom-test',
            description='Mô tả workshop test doanh thu',
            duration_minutes=120,
            price_per_person=Decimal('500000.00'),
            min_participants=1,
            location_address='Bát Tràng, Hà Nội',
            status=Workshop.WorkshopStatus.APPROVED,
        )
        now = timezone.now()
        self.session = WorkshopSession.objects.create(
            workshop=self.workshop,
            start_at=now + timedelta(days=3),
            end_at=now + timedelta(days=3, hours=2),
            capacity=20,
            booked_participants=0,
            price_per_person=Decimal('500000.00'),
            status=WorkshopSession.SessionStatus.OPEN,
        )

    def _make_order(self, code, amount, method='VNPAY', status='COMPLETED', pay_status='PAID'):
        return Order.objects.create(
            order_code=code,
            user=self.tourist,
            village=self.village,
            subtotal=Decimal(str(amount)),
            shipping_fee=Decimal('0.00'),
            total_amount=Decimal(str(amount)),
            recipient_name='Khách Test',
            recipient_phone='0901234567',
            shipping_address='Hà Nội',
            payment_method=method,
            status=status,
            payment_status=pay_status,
            placed_at=timezone.now(),
        )

    def _make_booking(self, code, amount, status='CONFIRMED'):
        return WorkshopBooking.objects.create(
            booking_code=code,
            user=self.tourist,
            session=self.session,
            participant_count=1,
            unit_price=Decimal(str(amount)),
            total_amount=Decimal(str(amount)),
            status=status,
            contact_name='Khách Test',
            contact_phone='0901234567',
            contact_email='tourist_rev@test.vn',
        )

    def test_full_revenue_matrix_and_5way_consistency(self):
        now = timezone.now()

        # --- ORDERS (COD) ---
        # 1. COD SHIPPED UNPAID -> 0
        self._make_order('ORD-COD-UNPAID', 300000, method='COD', status=Order.OrderStatus.SHIPPED, pay_status=Order.PaymentStatus.UNPAID)
        # 2. COD COMPLETED PAID -> +400,000
        self._make_order('ORD-COD-PAID', 400000, method='COD', status=Order.OrderStatus.COMPLETED, pay_status=Order.PaymentStatus.PAID)
        # 3. COD CANCELLED -> 0
        self._make_order('ORD-COD-CANCEL', 250000, method='COD', status=Order.OrderStatus.CANCELLED, pay_status=Order.PaymentStatus.UNPAID)

        # --- ORDERS (VNPAY) ---
        # 4. VNPay PAID (no refund) -> +1,000,000
        o_vnp_paid = self._make_order('ORD-VNP-PAID', 1000000, method='VNPAY', status=Order.OrderStatus.CONFIRMED, pay_status=Order.PaymentStatus.PAID)
        Payment.objects.create(
            payment_code='PAY-ORD-1', order=o_vnp_paid, payment_method='VNPAY',
            amount=Decimal('1000000'), status=Payment.PaymentRecordStatus.SUCCESS, paid_at=now,
        )

        # 5. VNPay CANCELLED + Refund REQUESTED (pending refund) -> gross +600k, pending 600k, net = 0
        o_vnp_pend = self._make_order('ORD-VNP-PEND', 600000, method='VNPAY', status=Order.OrderStatus.CANCELLED, pay_status=Order.PaymentStatus.PAID)
        p_pend = Payment.objects.create(
            payment_code='PAY-ORD-2', order=o_vnp_pend, payment_method='VNPAY',
            amount=Decimal('600000'), status=Payment.PaymentRecordStatus.SUCCESS, paid_at=now,
        )
        Refund.objects.create(
            refund_code='RF-ORD-2', payment=p_pend, requested_by=self.tourist,
            amount_requested=Decimal('600000'), reason='Hủy đơn', status=Refund.RefundStatus.REQUESTED,
        )

        # 6. VNPay CANCELLED + PARTIALLY_REFUNDED + Refund COMPLETED (1,000,000 - 920,000 = +80,000 retained)
        o_vnp_part = self._make_order('ORD-VNP-PART', 1000000, method='VNPAY', status=Order.OrderStatus.CANCELLED, pay_status=Order.PaymentStatus.PARTIALLY_REFUNDED)
        p_part = Payment.objects.create(
            payment_code='PAY-ORD-3', order=o_vnp_part, payment_method='VNPAY',
            amount=Decimal('1000000'), status=Payment.PaymentRecordStatus.PARTIALLY_REFUNDED, paid_at=now,
        )
        Refund.objects.create(
            refund_code='RF-ORD-3', payment=p_part, requested_by=self.tourist,
            amount_requested=Decimal('920000'), amount_approved=Decimal('920000'),
            reason='Hoàn một phần', status=Refund.RefundStatus.COMPLETED, processed_at=now,
        )

        # 7. VNPay CANCELLED + REFUNDED + Refund COMPLETED -> 0
        o_vnp_full = self._make_order('ORD-VNP-FULL', 500000, method='VNPAY', status=Order.OrderStatus.CANCELLED, pay_status=Order.PaymentStatus.REFUNDED)
        p_full = Payment.objects.create(
            payment_code='PAY-ORD-4', order=o_vnp_full, payment_method='VNPAY',
            amount=Decimal('500000'), status=Payment.PaymentRecordStatus.REFUNDED, paid_at=now,
        )
        Refund.objects.create(
            refund_code='RF-ORD-4', payment=p_full, requested_by=self.tourist,
            amount_requested=Decimal('500000'), amount_approved=Decimal('500000'),
            reason='Hoàn đủ', status=Refund.RefundStatus.COMPLETED, processed_at=now,
        )

        # --- WORKSHOP BOOKINGS ---
        # 8. PENDING UNPAID -> 0
        self._make_booking('BK-PEND', 500000, status=WorkshopBooking.BookingStatus.PENDING)

        # 9. CHECKED_IN -> +500,000
        b_chk = self._make_booking('BK-CHK', 500000, status=WorkshopBooking.BookingStatus.CHECKED_IN)
        Payment.objects.create(
            payment_code='PAY-BK-1', booking=b_chk, payment_method='VNPAY',
            amount=Decimal('500000'), status=Payment.PaymentRecordStatus.SUCCESS, paid_at=now,
        )

        # 10. NO_SHOW -> +500,000 (non-refundable)
        b_ns = self._make_booking('BK-NS', 500000, status=WorkshopBooking.BookingStatus.NO_SHOW)
        Payment.objects.create(
            payment_code='PAY-BK-2', booking=b_ns, payment_method='VNPAY',
            amount=Decimal('500000'), status=Payment.PaymentRecordStatus.SUCCESS, paid_at=now,
        )

        # 11. CANCELLED + PARTIALLY_REFUNDED (<24h, 50% refunded -> +250,000 retained)
        b_part = self._make_booking('BK-PART', 500000, status=WorkshopBooking.BookingStatus.CANCELLED)
        p_bk_part = Payment.objects.create(
            payment_code='PAY-BK-3', booking=b_part, payment_method='VNPAY',
            amount=Decimal('500000'), status=Payment.PaymentRecordStatus.PARTIALLY_REFUNDED, paid_at=now,
        )
        Refund.objects.create(
            refund_code='RF-BK-3', payment=p_bk_part, requested_by=self.tourist,
            amount_requested=Decimal('250000'), amount_approved=Decimal('250000'),
            reason='Hủy <24h', status=Refund.RefundStatus.COMPLETED, processed_at=now,
        )

        # 12. CANCELLED + REFUNDED (>=24h, 100% refunded -> 0)
        b_full = self._make_booking('BK-FULL', 500000, status=WorkshopBooking.BookingStatus.CANCELLED)
        p_bk_full = Payment.objects.create(
            payment_code='PAY-BK-4', booking=b_full, payment_method='VNPAY',
            amount=Decimal('500000'), status=Payment.PaymentRecordStatus.REFUNDED, paid_at=now,
        )
        Refund.objects.create(
            refund_code='RF-BK-4', payment=p_bk_full, requested_by=self.tourist,
            amount_requested=Decimal('500000'), amount_approved=Decimal('500000'),
            reason='Hủy >=24h', status=Refund.RefundStatus.COMPLETED, processed_at=now,
        )

        # Expected Totals:
        # Orders Net    = 400,000 (COD) + 1,000,000 (VNPAY) + 80,000 (PARTIAL) = 1,480,000
        # Workshops Net = 500,000 (CHK) + 500,000 (NO_SHOW) + 250,000 (PARTIAL) = 1,250,000
        # Total Net     = 2,730,000
        # Pending Refund = 600,000
        # Completed Refunds = 920,000 + 500,000 + 250,000 + 500,000 = 2,170,000
        summary = compute_revenue_summary()
        self.assertEqual(summary['cod_net_revenue'], Decimal('400000'))
        self.assertEqual(summary['net_order_revenue'], Decimal('1480000'))
        self.assertEqual(summary['net_workshop_revenue'], Decimal('1250000'))
        self.assertEqual(summary['net_total_revenue'], Decimal('2730000'))
        self.assertEqual(summary['pending_refund_amount'], Decimal('600000'))
        self.assertEqual(summary['total_refunded_amount'], Decimal('2170000'))

        # --- Cross-check ALL 5 APIs ---
        client = APIClient()
        client.force_authenticate(user=self.admin)

        # 1. Admin Dashboard
        dash_res = client.get('/api/v1/admin/dashboard/?range=30d')
        self.assertEqual(dash_res.status_code, 200)
        dash_kpis = dash_res.data['data']['kpis']
        self.assertEqual(dash_kpis['total_revenue'], 2730000.0)
        self.assertEqual(dash_kpis['order_revenue'], 1480000.0)
        self.assertEqual(dash_kpis['workshop_revenue'], 1250000.0)
        # Sum of 30d chart series must also equal total_revenue (all created today)
        series_sum = sum(pt['revenue'] for pt in dash_res.data['data']['transaction_series'])
        self.assertEqual(series_sum, 2730000.0)

        # 2. Admin Transactions
        tx_res = client.get('/api/v1/admin/transactions/')
        self.assertEqual(tx_res.status_code, 200)
        tx_sum = tx_res.data['data']['summary']
        self.assertEqual(tx_sum['net_revenue'], 2730000.0)
        self.assertEqual(tx_sum['cod_revenue'], 400000.0)
        self.assertEqual(tx_sum['total_refunded_amount'], 2170000.0)
        self.assertEqual(tx_sum['pending_refund_amount'], 600000.0)

        # 3. Admin Villages
        v_res = client.get(f'/api/v1/admin/villages/{self.village.village_id}/')
        self.assertEqual(v_res.status_code, 200)
        v_fin = v_res.data['data']['metrics']
        self.assertEqual(v_fin['total_revenue'], 2730000.0)
        self.assertEqual(v_fin['orders_revenue'], 1480000.0)
        self.assertEqual(v_fin['bookings_revenue'], 1250000.0)

        # 4. Village Analytics (Screen V17)
        start_dt = now - timedelta(days=7)
        end_dt = now + timedelta(days=1)
        v_metrics = VillageAnalyticsService.get_transactional_metrics(self.village, start_dt, end_dt)
        self.assertEqual(v_metrics['revenue']['net_revenue'], 2730000.0)
        self.assertEqual(v_metrics['revenue']['net_product_revenue'], 1480000.0)
        self.assertEqual(v_metrics['revenue']['net_workshop_revenue'], 1250000.0)
        chart_pts = VillageAnalyticsService.get_time_series_chart_data(self.village, start_dt, end_dt)
        self.assertEqual(sum(pt['total_revenue'] for pt in chart_pts), 2730000.0)

        # 5. Workshop Summary (Screen F05-11)
        ws_res = client.get(f'/api/v1/workshops/summary/?village_id={self.village.village_id}')
        self.assertEqual(ws_res.status_code, 200)
        ws_rev = ws_res.data['data']['revenue']
        self.assertEqual(ws_rev['net_realized_revenue'], 1250000.0)
        self.assertEqual(ws_rev['successful_refunds_amount'], 750000.0)

        # 6. Admin Reports Analytics (pure analytics, separated from settlements)
        rep_res = client.get('/api/v1/admin/reports/analytics/?range=all')
        self.assertEqual(rep_res.status_code, 200)
        rep_sum = rep_res.data['data']['summary']
        self.assertEqual(rep_sum['net_revenue'], 2730000.0)
        self.assertEqual(rep_sum['order_revenue'], 1480000.0)
        self.assertEqual(rep_sum['workshop_revenue'], 1250000.0)

        # 7. Village Settlement Flow (COMPLETED VNPay + COMPLETED COD + finalized partial-refund retention!)
        # Before marking ORD-VNP-PAID and self.session completed:
        #   - ORD-VNP-PART (80,000 retained fee after COMPLETED partial refund) IS eligible (not stuck!)
        #   - ORD-COD-PAID (400,000 COD COMPLETED) IS eligible for COD fee calculation
        v_client = APIClient()
        v_client.force_authenticate(user=self.manager)
        bal0 = v_client.get('/api/v1/villages/settlements/').data['data']['balance']
        self.assertEqual(bal0['completed_order_vnpay_revenue'], 80000.0)
        self.assertEqual(bal0['completed_order_cod_revenue'], 400000.0)
        self.assertEqual(bal0['eligible_total_revenue'], 480000.0)
        self.assertGreater(bal0['pending_completion_revenue'], 0.0)

        # Mark ORD-VNP-PAID as COMPLETED (+1,000,000) and self.session as COMPLETED (+1,250,000)
        o_vnp_paid.status = Order.OrderStatus.COMPLETED
        o_vnp_paid.save(update_fields=['status'])
        self.session.status = WorkshopSession.SessionStatus.COMPLETED
        self.session.save(update_fields=['status'])

        # Eligible VNPay = 1,080,000 (orders) + 1,250,000 (workshops) = 2,330,000
        # Eligible COD   = 400,000
        # Total Eligible = 2,730,000 -> 10% Platform Fee = 273,000 -> Bank Payout = 2,730,000 - 273,000 = 2,457,000
        bal1 = v_client.get('/api/v1/villages/settlements/').data['data']['balance']
        self.assertEqual(bal1['completed_order_vnpay_revenue'], 1080000.0)
        self.assertEqual(bal1['completed_order_cod_revenue'], 400000.0)
        self.assertEqual(bal1['completed_workshop_revenue'], 1250000.0)
        self.assertEqual(bal1['eligible_total_revenue'], 2730000.0)
        self.assertEqual(bal1['available_vnpay_gross'], 2330000.0)
        self.assertEqual(bal1['available_cod_gross'], 400000.0)
        self.assertEqual(bal1['estimated_fee'], 273000.0)
        self.assertEqual(bal1['available_payout'], 2457000.0)

        # Admin CANNOT create settlement directly (405)
        adm_post = client.post('/api/v1/admin/settlements/', {}, format='json')
        self.assertEqual(adm_post.status_code, 405)

        # Village submits settlement request -> REQUESTED
        create_res = v_client.post(
            '/api/v1/villages/settlements/',
            {
                'bank_name': 'Vietcombank',
                'bank_account_number': '0123456789',
                'bank_account_holder': 'LANG GOM TEST',
                'note': 'Yêu cầu tất toán đợt 1',
            },
            format='json',
        )
        self.assertEqual(create_res.status_code, 201)
        st = create_res.data['data']
        self.assertEqual(st['gross_revenue'], 2330000.0)
        self.assertEqual(st['cod_revenue'], 400000.0)
        self.assertEqual(st['total_settlement_base'], 2730000.0)
        self.assertEqual(st['platform_fee_amount'], 273000.0)
        self.assertEqual(st['payout_amount'], 2457000.0)
        self.assertEqual(st['status'], 'REQUESTED')

        # Admin approves -> PROCESSING
        app_res = client.patch(
            f"/api/v1/admin/settlements/{st['settlement_id']}/",
            {'action': 'APPROVE', 'admin_note': 'Hợp lệ, tiến hành CK'},
            format='json',
        )
        self.assertEqual(app_res.status_code, 200)
        self.assertEqual(app_res.data['data']['status'], 'PROCESSING')

        # Admin COMPLETE without transfer_proof_url must fail (400)
        no_bill_res = client.patch(
            f"/api/v1/admin/settlements/{st['settlement_id']}/",
            {'action': 'COMPLETE', 'admin_note': 'Chưa có bill'},
            format='json',
        )
        self.assertEqual(no_bill_res.status_code, 400)

        # Admin completes transfer WITH bill proof -> COMPLETED
        comp_res = client.patch(
            f"/api/v1/admin/settlements/{st['settlement_id']}/",
            {
                'action': 'COMPLETE',
                'transfer_proof_url': 'https://res.cloudinary.com/demo/image/upload/bill_stl_01.jpg',
                'admin_note': 'Đã chuyển khoản VietQR',
            },
            format='json',
        )
        self.assertEqual(comp_res.status_code, 200)
        self.assertEqual(comp_res.data['data']['status'], 'COMPLETED')

        # Remaining available balance is now 0 and Village cannot double-request
        bal2 = v_client.get('/api/v1/villages/settlements/').data['data']['balance']
        self.assertEqual(bal2['available_vnpay_gross'], 0.0)
        self.assertEqual(bal2['available_cod_gross'], 0.0)
        dup_res = v_client.post(
            '/api/v1/villages/settlements/',
            {
                'bank_name': 'Vietcombank',
                'bank_account_number': '0123456789',
                'bank_account_holder': 'LANG GOM TEST',
            },
            format='json',
        )
        self.assertEqual(dup_res.status_code, 400)
