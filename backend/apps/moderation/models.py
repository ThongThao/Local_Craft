from django.conf import settings
from django.db import models
from django.utils import timezone


class SupportRequest(models.Model):
    """
    User support tickets submitted from Tourist/User profile (e.g., email change,
    account & security, orders/workshops, payment/refund, other inquiries) and
    handled by system Administrators.
    """

    class Category(models.TextChoices):
        EMAIL_CHANGE = 'EMAIL_CHANGE', 'Đổi địa chỉ email'
        ACCOUNT = 'ACCOUNT', 'Tài khoản & Bảo mật'
        ORDER_WORKSHOP = 'ORDER_WORKSHOP', 'Đơn hàng & Workshop'
        PAYMENT_REFUND = 'PAYMENT_REFUND', 'Thanh toán & Hoàn tiền'
        OTHER = 'OTHER', 'Hỗ trợ khác'

    class Status(models.TextChoices):
        PENDING = 'PENDING', 'Chờ xử lý'
        IN_PROGRESS = 'IN_PROGRESS', 'Đang xử lý'
        RESOLVED = 'RESOLVED', 'Đã giải quyết'
        REJECTED = 'REJECTED', 'Từ chối'

    request_id = models.BigAutoField(primary_key=True)
    ticket_code = models.CharField(max_length=32, unique=True, db_index=True, blank=True)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='support_requests',
        db_column='user_id',
    )
    category = models.CharField(
        max_length=30,
        choices=Category.choices,
        default=Category.EMAIL_CHANGE,
        db_index=True,
    )
    subject = models.CharField(max_length=200)
    description = models.TextField()
    current_email_snapshot = models.EmailField(max_length=255, blank=True, default='')
    requested_email = models.EmailField(max_length=255, null=True, blank=True)
    email_applied = models.BooleanField(default=False)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    admin_note = models.TextField(null=True, blank=True)
    handled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='handled_support_requests',
        db_column='handled_by_id',
    )
    handled_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'support_requests'
        verbose_name = 'Yêu cầu hỗ trợ'
        verbose_name_plural = 'Yêu cầu hỗ trợ'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['status', 'created_at'], name='idx_supreq_status_created'),
            models.Index(fields=['user', 'created_at'], name='idx_supreq_user_created'),
            models.Index(fields=['category', 'status'], name='idx_supreq_cat_status'),
        ]

    def save(self, *args, **kwargs):
        is_new = self.pk is None
        if is_new and not self.current_email_snapshot and self.user_id:
            self.current_email_snapshot = self.user.email
        if is_new and not self.ticket_code:
            # Temporary unique placeholder before we get the autoincrement PK
            ts = timezone.localtime(timezone.now()).strftime('%y%m%d%H%M%S%f')
            self.ticket_code = f'SUP-TMP-{ts}'
            super().save(*args, **kwargs)
            date_part = timezone.localtime(self.created_at or timezone.now()).strftime('%y%m%d')
            self.ticket_code = f'SUP-{date_part}-{self.request_id:04d}'
            super().save(update_fields=['ticket_code'])
            return
        super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.ticket_code} - {self.get_category_display()} ({self.status})'


class VillageSettlement(models.Model):
    """
    Platform-to-Village Revenue Settlement / Payout record.
    Tracks online (VNPay) net revenue collected by the platform on behalf of a CraftVillage,
    deducts the platform commission fee, and records the final bank payout to the village.
    """

    class SettlementStatus(models.TextChoices):
        REQUESTED = 'REQUESTED', 'Chờ duyệt'
        PROCESSING = 'PROCESSING', 'Đang chuyển khoản'
        COMPLETED = 'COMPLETED', 'Đã tất toán'
        REJECTED = 'REJECTED', 'Từ chối'
        CANCELLED = 'CANCELLED', 'Đã hủy'

    settlement_id = models.BigAutoField(primary_key=True)
    settlement_code = models.CharField(max_length=32, unique=True, db_index=True, blank=True)
    village = models.ForeignKey(
        'villages.CraftVillage',
        on_delete=models.PROTECT,
        related_name='settlements',
        db_column='village_id',
    )
    period_label = models.CharField(max_length=120, blank=True, default='')
    period_start = models.DateField(null=True, blank=True)
    period_end = models.DateField(null=True, blank=True)
    gross_revenue = models.DecimalField(max_digits=12, decimal_places=2)
    cod_revenue = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    platform_fee_rate = models.DecimalField(max_digits=5, decimal_places=2, default=10.00)
    platform_fee_amount = models.DecimalField(max_digits=12, decimal_places=2)
    payout_amount = models.DecimalField(max_digits=12, decimal_places=2)
    bank_name = models.CharField(max_length=150, blank=True, default='')
    bank_account_number = models.CharField(max_length=60, blank=True, default='')
    bank_account_holder = models.CharField(max_length=150, blank=True, default='')
    transfer_proof_url = models.URLField(max_length=500, blank=True, default='')
    note = models.TextField(blank=True, default='')
    admin_note = models.TextField(blank=True, default='')
    status = models.CharField(
        max_length=20,
        choices=SettlementStatus.choices,
        default=SettlementStatus.REQUESTED,
        db_index=True,
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_settlements',
        db_column='created_by_id',
    )
    settled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='settled_payouts',
        db_column='settled_by_id',
    )
    settled_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'village_settlements'
        verbose_name = 'Tất toán doanh thu làng nghề'
        verbose_name_plural = 'Tất toán doanh thu làng nghề'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['village', 'status'], name='idx_vsettle_village_status'),
            models.Index(fields=['status', 'created_at'], name='idx_vsettle_status_created'),
        ]

    def save(self, *args, **kwargs):
        is_new = self.pk is None
        if is_new and not self.settlement_code:
            ts = timezone.localtime(timezone.now()).strftime('%y%m%d%H%M%S%f')
            self.settlement_code = f'STL-TMP-{ts}'
            super().save(*args, **kwargs)
            date_part = timezone.localtime(self.created_at or timezone.now()).strftime('%y%m%d')
            self.settlement_code = f'STL-{date_part}-{self.settlement_id:04d}'
            super().save(update_fields=['settlement_code'])
            return
        super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.settlement_code} - {self.village.village_name} ({self.payout_amount:,.0f} VND)'

