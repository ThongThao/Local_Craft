"""
Automatic HTML Email notifications for LocalCraft:
- Order Invoice Email (COD order placed or VNPay order paid)
- Workshop E-Ticket Email with inline ISO-18004 PNG QR Code (cid:booking_qr)
- Refund Resolution Email (Admin completed or rejected refund)

All emails are scheduled via `transaction.on_commit` and wrapped in exception handling
so an unavailable SMTP relay never breaks payments or checkout transactions.
"""

import io
import logging
from email.mime.image import MIMEImage
from html import escape

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.db import transaction
from django.utils import timezone

logger = logging.getLogger(__name__)


def _fmt_vnd(amount) -> str:
    try:
        return f"{int(round(float(amount))):,}₫".replace(',', '.')
    except (TypeError, ValueError):
        return "0₫"


def _fmt_dt(dt) -> str:
    if not dt:
        return '—'
    local_dt = timezone.localtime(dt) if timezone.is_aware(dt) else dt
    return local_dt.strftime('%d/%m/%Y · %H:%M')


def _generate_qr_png_bytes(payload: str) -> bytes:
    """Generate a crisp ISO-18004 QR code PNG image in memory."""
    import qrcode

    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=2,
    )
    qr.add_data(payload)
    qr.make(fit=True)
    img = qr.make_image(fill_color='#002720', back_color='#ffffff')
    buf = io.BytesIO()
    img.save(buf, format='PNG')
    return buf.getvalue()


def _send_email_safe(msg: EmailMultiAlternatives, label: str):
    try:
        msg.send(fail_silently=False)
        logger.info("[EMAIL] Sent %s to %s", label, msg.to)
    except Exception as exc:
        logger.warning("[EMAIL] Failed to send %s to %s: %s", label, msg.to, exc)


def send_order_invoice_email(order) -> None:
    """
    Send HTML + plain-text order invoice email to the buyer after DB commit.
    """
    if not order or not getattr(order, 'order_id', None):
        return
    order_id = order.order_id

    def _dispatch():
        from apps.orders.models import Order

        fresh = (
            Order.objects.select_related('user', 'village')
            .prefetch_related('items__variant__product')
            .filter(pk=order_id)
            .first()
        )
        if not fresh or not fresh.user or not fresh.user.email:
            return

        to_email = fresh.user.email
        village_name = fresh.village.village_name if fresh.village_id else 'LocalCraft'
        items = list(fresh.items.all())
        is_paid = fresh.payment_status == Order.PaymentStatus.PAID
        pay_badge = 'Đã thanh toán' if is_paid else 'Thanh toán khi nhận hàng (COD)'

        item_rows_html = ''
        item_lines_txt = []
        for it in items:
            pname = it.product_name_snapshot or (it.variant.product.product_name if it.variant_id else 'Tác phẩm thủ công')
            vname = it.variant_name_snapshot or (it.variant.variant_name if it.variant_id else '')
            sku = it.sku_snapshot or (it.variant.sku if it.variant_id else '')
            item_lines_txt.append(
                f"  - {pname} ({vname}) x {it.quantity}: {_fmt_vnd(it.line_total)}"
            )
            item_rows_html += (
                f"<tr>"
                f"<td style='padding:10px 8px;border-bottom:1px solid #ede6da;'>"
                f"<div style='font-weight:700;color:#002720;'>{escape(pname)}</div>"
                f"<div style='font-size:12px;color:#6b7280;'>{escape(vname)}"
                f"{(' · SKU: ' + escape(sku)) if sku else ''}</div>"
                f"</td>"
                f"<td style='padding:10px 8px;border-bottom:1px solid #ede6da;text-align:center;'>{it.quantity}</td>"
                f"<td style='padding:10px 8px;border-bottom:1px solid #ede6da;text-align:right;font-weight:600;'>{_fmt_vnd(it.line_total)}</td>"
                f"</tr>"
            )

        subject = f"[LocalCraft] Hóa đơn đơn hàng {fresh.order_code} · {village_name}"
        text_body = (
            f"Xin chào {fresh.recipient_name or fresh.user.full_name},\n\n"
            f"Cảm ơn bạn đã đặt tác phẩm thủ công trên LocalCraft.\n"
            f"Mã đơn hàng: {fresh.order_code}\n"
            f"Làng nghề: {village_name}\n"
            f"Thanh toán: {fresh.payment_method} ({pay_badge})\n"
            f"Địa chỉ giao hàng: {fresh.shipping_address}\n\n"
            f"Chi tiết sản phẩm:\n" + "\n".join(item_lines_txt) + "\n\n"
            f"Tạm tính: {_fmt_vnd(fresh.subtotal)}\n"
            f"Phí vận chuyển: {_fmt_vnd(fresh.shipping_fee)}\n"
            f"Tổng thanh toán: {_fmt_vnd(fresh.total_amount)}\n\n"
            f"Trân trọng,\nĐội ngũ LocalCraft - Tinh Hoa Di Sản Việt"
        )

        html_body = f"""
        <div style="font-family:Arial,Helvetica,sans-serif;background:#FCF9F3;padding:24px;color:#1f2937;">
          <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #e6d8c5;overflow:hidden;">
            <div style="background:#002720;color:#FCF9F3;padding:22px 26px;">
              <div style="font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#d6b27c;">LocalCraft · Hóa đơn điện tử</div>
              <h2 style="margin:6px 0 0;font-size:22px;">Đơn hàng {escape(fresh.order_code)}</h2>
              <div style="font-size:13px;opacity:0.9;margin-top:4px;">{escape(village_name)} · {_fmt_dt(fresh.placed_at or fresh.created_at)}</div>
            </div>
            <div style="padding:24px 26px;">
              <p style="margin-top:0;font-size:14px;line-height:1.6;">
                Xin chào <strong>{escape(fresh.recipient_name or fresh.user.full_name)}</strong>,<br/>
                Hóa đơn đặt tác phẩm thủ công của bạn đã được xác nhận trên hệ thống LocalCraft.
              </p>
              <div style="background:#F6F3ED;border-radius:10px;padding:12px 16px;font-size:13px;margin-bottom:18px;">
                <div><strong>Trạng thái thanh toán:</strong> {escape(pay_badge)} ({escape(fresh.payment_method)})</div>
                <div style="margin-top:4px;"><strong>Người nhận:</strong> {escape(fresh.recipient_name)} · {escape(fresh.recipient_phone)}</div>
                <div style="margin-top:4px;"><strong>Địa chỉ giao hàng:</strong> {escape(fresh.shipping_address)}</div>
              </div>
              <table style="width:100%;border-collapse:collapse;font-size:13.5px;">
                <thead>
                  <tr style="background:#f9f6f0;color:#414846;">
                    <th style="padding:8px;text-align:left;">Tác phẩm</th>
                    <th style="padding:8px;text-align:center;">SL</th>
                    <th style="padding:8px;text-align:right;">Thành tiền</th>
                  </tr>
                </thead>
                <tbody>{item_rows_html}</tbody>
              </table>
              <div style="margin-top:16px;border-top:2px solid #002720;padding-top:12px;font-size:14px;">
                <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
                  <span>Tạm tính:</span><strong>{_fmt_vnd(fresh.subtotal)}</strong>
                </div>
                <div style="display:flex;justify-content:space-between;margin-bottom:6px;">
                  <span>Phí vận chuyển ({escape(fresh.shipping_method)}):</span><strong>{_fmt_vnd(fresh.shipping_fee)}</strong>
                </div>
                <div style="display:flex;justify-content:space-between;font-size:17px;color:#984628;">
                  <strong>Tổng cộng:</strong><strong>{_fmt_vnd(fresh.total_amount)}</strong>
                </div>
              </div>
              <p style="margin:22px 0 0;font-size:12.5px;color:#6b7280;line-height:1.5;">
                Bạn có thể theo dõi trạng thái giao hàng trực tiếp trong mục <strong>Hồ sơ cá nhân → Đơn hàng tác phẩm</strong> trên LocalCraft.
              </p>
            </div>
          </div>
        </div>
        """

        from_email = getattr(settings, 'DEFAULT_FROM_EMAIL', 'no-reply@localcraft.vn')
        msg = EmailMultiAlternatives(subject, text_body, from_email, [to_email])
        msg.attach_alternative(html_body, 'text/html')
        _send_email_safe(msg, f"order invoice {fresh.order_code}")

    transaction.on_commit(_dispatch)


def send_workshop_ticket_email(booking) -> None:
    """
    Send HTML Workshop E-Ticket email with an inline ISO-18004 PNG QR code (cid:booking_qr)
    after DB commit.
    """
    if not booking or not getattr(booking, 'booking_id', None):
        return
    booking_id = booking.booking_id

    def _dispatch():
        from apps.bookings.models import WorkshopBooking

        fresh = (
            WorkshopBooking.objects.select_related(
                'user', 'session', 'session__workshop', 'session__workshop__village', 'session__workshop__artisan'
            )
            .filter(pk=booking_id)
            .first()
        )
        if not fresh:
            return

        to_email = (fresh.contact_email or (fresh.user.email if fresh.user_id else '')).strip()
        if not to_email:
            return

        ws = fresh.session.workshop
        village_name = ws.village.village_name if ws.village_id else 'LocalCraft'
        artisan_name = ws.artisan.display_name if ws.artisan_id else 'Nghệ nhân bản địa'
        guest_name = fresh.contact_name or (fresh.user.full_name if fresh.user_id else 'Quý khách')

        subject = f"[LocalCraft] Vé điện tử & Mã QR Check-in {fresh.booking_code} · {ws.workshop_name}"
        text_body = (
            f"Xin chào {guest_name},\n\n"
            f"Vé điện tử trải nghiệm Workshop của bạn đã được xác nhận!\n"
            f"Mã Check-in: {fresh.booking_code}\n"
            f"Workshop: {ws.workshop_name}\n"
            f"Làng nghề: {village_name}\n"
            f"Nghệ nhân hướng dẫn: {artisan_name}\n"
            f"Thời gian: {_fmt_dt(fresh.session.start_at)} - {_fmt_dt(fresh.session.end_at)}\n"
            f"Địa điểm xưởng: {ws.location_address}\n"
            f"Số lượng khách: {fresh.participant_count} người\n"
            f"Tổng đã thanh toán: {_fmt_vnd(fresh.total_amount)}\n\n"
            f"Vui lòng có mặt trước 15 phút và xuất trình mã QR trong email này hoặc trên mục Hồ sơ cá nhân để check-in tại xưởng.\n\n"
            f"Trân trọng,\nĐội ngũ LocalCraft - Tinh Hoa Di Sản Việt"
        )

        qr_png = None
        try:
            qr_png = _generate_qr_png_bytes(fresh.booking_code)
        except Exception as exc:
            logger.warning("[EMAIL] Could not generate QR PNG for %s: %s", fresh.booking_code, exc)

        qr_block = (
            f"""
            <div style="text-align:center;margin:20px 0;padding:18px;background:#FCF9F3;border:1px dashed #c7b89e;border-radius:12px;">
              <img src="cid:booking_qr" alt="Mã QR {escape(fresh.booking_code)}" width="180" height="180" style="display:block;margin:0 auto;border-radius:8px;" />
              <div style="font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#6b7280;margin-top:10px;">Mã Check-in tại xưởng</div>
              <div style="font-family:monospace;font-size:20px;font-weight:800;color:#002720;margin-top:2px;">{escape(fresh.booking_code)}</div>
            </div>
            """
            if qr_png
            else f"<p><strong>Mã Check-in:</strong> {escape(fresh.booking_code)}</p>"
        )

        html_body = f"""
        <div style="font-family:Arial,Helvetica,sans-serif;background:#FCF9F3;padding:24px;color:#1f2937;">
          <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #e6d8c5;overflow:hidden;">
            <div style="background:#002720;color:#FCF9F3;padding:22px 26px;">
              <div style="font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#d6b27c;">LocalCraft · Vé điện tử Workshop</div>
              <h2 style="margin:6px 0 0;font-size:21px;">{escape(ws.workshop_name)}</h2>
              <div style="font-size:13px;opacity:0.9;margin-top:4px;">{escape(village_name)} · Nghệ nhân {escape(artisan_name)}</div>
            </div>
            <div style="padding:24px 26px;">
              <p style="margin-top:0;font-size:14px;line-height:1.6;">
                Xin chào <strong>{escape(guest_name)}</strong>,<br/>
                Thanh toán của bạn đã được ghi nhận và lượt đặt chỗ đã được <strong>xác nhận chính thức</strong>.
              </p>
              {qr_block}
              <div style="background:#F6F3ED;border-radius:10px;padding:14px 16px;font-size:13.5px;line-height:1.7;">
                <div><strong>Thời gian:</strong> {_fmt_dt(fresh.session.start_at)} – {_fmt_dt(fresh.session.end_at)}</div>
                <div><strong>Địa điểm xưởng:</strong> {escape(ws.location_address)}</div>
                <div><strong>Số khách tham gia:</strong> {fresh.participant_count} người</div>
                <div><strong>Tổng chi phí đã thanh toán:</strong> <strong style="color:#984628;">{_fmt_vnd(fresh.total_amount)}</strong></div>
              </div>
              <p style="margin:20px 0 0;font-size:12.5px;color:#6b7280;line-height:1.5;">
                Vui lòng có mặt trước giờ bắt đầu 15 phút và xuất trình mã QR ở trên cho nghệ nhân khi check-in.
              </p>
            </div>
          </div>
        </div>
        """

        from_email = getattr(settings, 'DEFAULT_FROM_EMAIL', 'no-reply@localcraft.vn')
        msg = EmailMultiAlternatives(subject, text_body, from_email, [to_email])
        msg.attach_alternative(html_body, 'text/html')
        if qr_png:
            image = MIMEImage(qr_png, _subtype='png')
            image.add_header('Content-ID', '<booking_qr>')
            image.add_header('Content-Disposition', 'inline', filename=f'{fresh.booking_code}-qr.png')
            msg.attach(image)
        _send_email_safe(msg, f"workshop e-ticket {fresh.booking_code}")

    transaction.on_commit(_dispatch)


def send_refund_status_email(refund) -> None:
    """Send email confirmation when Admin completes or rejects a refund request."""
    if not refund or not getattr(refund, 'refund_id', None):
        return
    refund_id = refund.refund_id

    def _dispatch():
        from apps.payments.models import Refund

        fresh = (
            Refund.objects.select_related('requested_by', 'payment', 'payment__order', 'payment__booking')
            .filter(pk=refund_id)
            .first()
        )
        if not fresh or not fresh.requested_by or not fresh.requested_by.email:
            return

        to_email = fresh.requested_by.email
        is_completed = fresh.status == Refund.RefundStatus.COMPLETED
        status_vn = 'ĐÃ HOÀN TẤT CHUYỂN KHOẢN' if is_completed else 'KHÔNG ĐƯỢC PHÊ DUYỆT'
        amount_display = _fmt_vnd(fresh.amount_approved if fresh.amount_approved is not None else fresh.amount_requested)

        subject = f"[LocalCraft] Cập nhật yêu cầu hoàn tiền {fresh.refund_code}: {status_vn}"
        text_body = (
            f"Xin chào {fresh.requested_by.full_name},\n\n"
            f"Yêu cầu hoàn tiền {fresh.refund_code} của bạn có trạng thái mới: {status_vn}.\n"
            f"Số tiền: {amount_display}\n"
            f"Tài khoản nhận: {fresh.bank_name} - {fresh.bank_account_number} ({fresh.bank_account_holder})\n"
            + (f"Ghi chú từ Quản trị viên: {fresh.admin_note}\n" if fresh.admin_note else "")
            + "\nTrân trọng,\nĐội ngũ LocalCraft"
        )
        from_email = getattr(settings, 'DEFAULT_FROM_EMAIL', 'no-reply@localcraft.vn')
        msg = EmailMultiAlternatives(subject, text_body, from_email, [to_email])
        _send_email_safe(msg, f"refund update {fresh.refund_code}")

    transaction.on_commit(_dispatch)
