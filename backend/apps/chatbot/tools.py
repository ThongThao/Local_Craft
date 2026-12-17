"""
Hybrid Intent Classifier & Whitelisted Read-Only Backend Tools for LocalCraft AI Chatbot.

Security guarantees:
- Strict allowlist of read-only tools (no arbitrary API execution).
- User identity ALWAYS comes from Django authentication context (`auth_user`),
  NEVER from LLM output or user-supplied user_id.
- Strict ownership checks on every Order / WorkshopBooking lookup.
- Never performs state-changing actions (cancel/refund/book); only reports real backend state
  and directs the user to the official authenticated UI flow.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any, Optional

from django.utils import timezone

from .rag_service import RetrievedDoc

ORDER_CODE_RE = re.compile(r'\b(ORD[-_A-Z0-9]{3,32})\b', re.IGNORECASE)
BOOKING_CODE_RE = re.compile(r'\b((?:BK|WB|LC)[-_A-Z0-9]{3,32})\b', re.IGNORECASE)

ALLOWED_READONLY_TOOLS = frozenset({
    'lookup_user_order',
    'lookup_user_booking',
    'get_personalized_recommendations',
})


def _norm_vi(text: str) -> str:
    s = unicodedata.normalize('NFD', text or '')
    s = ''.join(ch for ch in s if unicodedata.category(ch) != 'Mn')
    return s.replace('đ', 'd').replace('Đ', 'd').lower().strip()


@dataclass
class IntentClassification:
    intent: str  # 'TRANSACTIONAL' | 'RECOMMENDATION' | 'KNOWLEDGE'
    order_code: Optional[str] = None
    booking_code: Optional[str] = None
    sub_type: str = ''
    budget_max: Optional[int] = None
    target_type: Optional[str] = None  # 'WORKSHOP' | 'PRODUCT' | 'VILLAGE' | None


def classify_chatbot_intent(message: str) -> IntentClassification:
    """
    Classify user message into:
      1. TRANSACTIONAL: mentions order/booking code or personal order/booking/refund inquiry
      2. RECOMMENDATION: asks for personalized or budget/preference-based recommendations
      3. KNOWLEDGE: general heritage, village, product, workshop, or platform policy/FAQ questions
    """
    raw = (message or '').strip()
    norm = _norm_vi(raw)

    order_match = ORDER_CODE_RE.search(raw)
    booking_match = BOOKING_CODE_RE.search(raw)
    order_code = order_match.group(1).upper() if order_match else None
    booking_code = booking_match.group(1).upper() if booking_match else None

    if order_code:
        return IntentClassification(intent='TRANSACTIONAL', order_code=order_code, sub_type='order_lookup')
    if booking_code:
        return IntentClassification(intent='TRANSACTIONAL', booking_code=booking_code, sub_type='booking_lookup')

    # Personal transactional phrasing (without explicit code)
    personal_order_hints = (
        'don hang cua toi', 'don cua toi', 'don hang gan nhat', 'don hang toi dat',
        'don toi vua dat', 'trang thai don hang cua toi', 'don hang co huy duoc khong',
    )
    personal_booking_hints = (
        'booking cua toi', 'booking workshop cua toi', 've workshop cua toi',
        'lich workshop toi dat', 'workshop toi da dat', 'toi duoc hoan bao nhieu',
        'hoan duoc bao nhieu tien', 'huy booking cua toi',
    )
    if any(k in norm for k in personal_order_hints):
        return IntentClassification(intent='TRANSACTIONAL', sub_type='order_lookup')
    if any(k in norm for k in personal_booking_hints):
        return IntentClassification(intent='TRANSACTIONAL', sub_type='booking_lookup')

    # Personalized / budget recommendation phrasing
    rec_hints = (
        'goi y cho toi', 'phu hop voi so thich', 'hop so thich', 'de xuat cho toi',
        'ngan sach', 'duoi 500', 'duoi 300', 'tu 200', 'tu 300', 'khoang 300', 'khoang 500',
        'recommend', 'ca nhan hoa',
    )
    if any(k in norm for k in rec_hints):
        target_type = None
        if 'workshop' in norm or 'trai nghiem' in norm:
            target_type = 'WORKSHOP'
        elif 'san pham' in norm or 'mua' in norm or 'qua tang' in norm:
            target_type = 'PRODUCT'
        elif 'lang nghe' in norm:
            target_type = 'VILLAGE'
        return IntentClassification(intent='RECOMMENDATION', target_type=target_type, sub_type='personalized_rec')

    return IntentClassification(intent='KNOWLEDGE', sub_type='rag_knowledge')


def _tool_lookup_user_order(auth_user, order_code: Optional[str] = None) -> tuple[list[RetrievedDoc], str]:
    if not auth_user or not getattr(auth_user, 'is_authenticated', False):
        return [
            RetrievedDoc(
                doc_id='tool:auth_required_order',
                source_type='BACKEND_TOOL',
                title='Yêu cầu đăng nhập để tra cứu đơn hàng',
                content=(
                    'Để bảo mật thông tin giao dịch cá nhân, bạn cần đăng nhập vào tài khoản LocalCraft '
                    'trước khi tra cứu trạng thái đơn hàng hoặc kiểm tra điều kiện hủy/hoàn tiền.'
                ),
                url='/login',
                score=1.0,
            )
        ], 'lookup_user_order'

    from apps.orders.models import Order

    qs = Order.objects.filter(user=auth_user).select_related('village').prefetch_related('payments__refunds')
    if order_code:
        order = qs.filter(order_code__iexact=order_code).first()
        if not order:
            return [
                RetrievedDoc(
                    doc_id=f'tool:order_not_found:{order_code}',
                    source_type='BACKEND_TOOL',
                    title=f'Không tìm thấy đơn hàng {order_code}',
                    content=(
                        f'Không tìm thấy đơn hàng mang mã {order_code} thuộc tài khoản của bạn. '
                        'Vui lòng kiểm tra lại mã đơn trong mục Hồ sơ > Lịch sử đơn hàng (/profile).'
                    ),
                    url='/profile',
                    score=1.0,
                )
            ], 'lookup_user_order'
        orders = [order]
    else:
        orders = list(qs.order_by('-created_at')[:3])
        if not orders:
            return [
                RetrievedDoc(
                    doc_id='tool:no_orders',
                    source_type='BACKEND_TOOL',
                    title='Chưa có đơn hàng nào',
                    content='Tài khoản của bạn hiện chưa có đơn hàng nào trên LocalCraft.',
                    url='/products',
                    score=1.0,
                )
            ], 'lookup_user_order'

    docs: list[RetrievedDoc] = []
    for o in orders:
        st = o.status
        if st == Order.OrderStatus.PENDING:
            cancel_rule = 'Có thể hủy trực tiếp ngay trong trang chi tiết đơn hàng (nếu đã thanh toán VNPay sẽ tạo yêu cầu hoàn tiền gửi Admin).'
        elif st == Order.OrderStatus.CONFIRMED:
            cancel_rule = 'Đơn đã được làng nghề xác nhận — bạn có thể gửi yêu cầu hủy đơn để làng nghề xét duyệt; nếu làng nghề đồng ý, yêu cầu hoàn tiền sẽ chuyển tới Admin.'
        elif st == Order.OrderStatus.CANCEL_REQUESTED:
            cancel_rule = 'Đơn đang chờ làng nghề xác nhận yêu cầu hủy.'
        else:
            cancel_rule = f'Đơn ở trạng thái {o.get_status_display()}, hiện không thể hủy trực tuyến.'

        vname = o.village.village_name if o.village_id else 'LocalCraft'
        content = (
            f'Thông tin thực tế từ hệ thống cho đơn hàng {o.order_code}: '
            f'Làng nghề: {vname}. Tổng tiền: {int(o.total_amount or 0):,}đ. '
            f'Trạng thái đơn: {o.get_status_display()} ({st}). '
            f'Thanh toán: {o.get_payment_status_display()} ({o.payment_method}). '
            f'Khả năng hủy & hoàn tiền: {cancel_rule}'
        )
        docs.append(
            RetrievedDoc(
                doc_id=f'tool:order:{o.order_id}',
                source_type='BACKEND_TOOL',
                title=f'Đơn hàng {o.order_code} ({o.get_status_display()})',
                content=content,
                url=f'/orders/{o.order_id}',
                score=1.0,
            )
        )
    return docs, 'lookup_user_order'


def _tool_lookup_user_booking(auth_user, booking_code: Optional[str] = None) -> tuple[list[RetrievedDoc], str]:
    if not auth_user or not getattr(auth_user, 'is_authenticated', False):
        return [
            RetrievedDoc(
                doc_id='tool:auth_required_booking',
                source_type='BACKEND_TOOL',
                title='Yêu cầu đăng nhập để tra cứu đặt chỗ Workshop',
                content=(
                    'Để bảo vệ thông tin cá nhân, bạn vui lòng đăng nhập để kiểm tra trạng thái booking workshop '
                    'và số tiền hoàn dự kiến.'
                ),
                url='/login',
                score=1.0,
            )
        ], 'lookup_user_booking'

    from apps.bookings.models import WorkshopBooking
    from apps.payments.refund_services import calculate_workshop_refund_amount

    qs = WorkshopBooking.objects.filter(user=auth_user).select_related('session', 'session__workshop', 'session__workshop__village')
    if booking_code:
        bk = qs.filter(booking_code__iexact=booking_code).first()
        if not bk:
            return [
                RetrievedDoc(
                    doc_id=f'tool:booking_not_found:{booking_code}',
                    source_type='BACKEND_TOOL',
                    title=f'Không tìm thấy booking {booking_code}',
                    content=(
                        f'Không tìm thấy lượt đặt workshop mã {booking_code} thuộc tài khoản của bạn. '
                        'Vui lòng kiểm tra trong mục Hồ sơ > Workshop đã đặt (/profile).'
                    ),
                    url='/profile',
                    score=1.0,
                )
            ], 'lookup_user_booking'
        bookings = [bk]
    else:
        bookings = list(qs.order_by('-created_at')[:3])
        if not bookings:
            return [
                RetrievedDoc(
                    doc_id='tool:no_bookings',
                    source_type='BACKEND_TOOL',
                    title='Chưa có lượt đặt Workshop nào',
                    content='Tài khoản của bạn hiện chưa có lượt đặt workshop nào trên LocalCraft.',
                    url='/workshops',
                    score=1.0,
                )
            ], 'lookup_user_booking'

    now = timezone.now()
    docs: list[RetrievedDoc] = []
    for bk in bookings:
        ws = bk.session.workshop
        st = bk.status
        if st == WorkshopBooking.BookingStatus.NO_SHOW:
            refund_text = 'Lượt đặt ở trạng thái Không tham gia (NO_SHOW) nên KHÔNG được hoàn tiền và không thể gửi đánh giá.'
        elif st == WorkshopBooking.BookingStatus.CHECKED_IN:
            refund_text = 'Bạn đã check-in tham gia buổi học nên không thể hủy.'
        elif st == WorkshopBooking.BookingStatus.CANCELLED:
            refund_text = 'Lượt đặt này đã được hủy trước đó.'
        elif bk.session.start_at <= now:
            refund_text = 'Phiên workshop đã bắt đầu hoặc kết thúc nên không thể hủy trực tuyến.'
        else:
            amt, pol, pct = calculate_workshop_refund_amount(bk, bk.total_amount)
            pol_name = pol.policy_name if pol else 'Chính sách hoàn tiền mặc định'
            refund_text = (
                f'Có thể hủy trước giờ bắt đầu ({bk.session.start_at.strftime("%d/%m/%Y %H:%M")}). '
                f'Theo "{pol_name}", mức hoàn dự kiến hiện tại là {int(pct)}% tương đương {int(amt):,}đ.'
            )

        content = (
            f'Thông tin thực tế từ hệ thống cho booking {bk.booking_code}: '
            f'Workshop: {ws.workshop_name} ({ws.village.village_name if ws.village_id else ""}). '
            f'Số khách: {bk.participant_count}. Tổng phí: {int(bk.total_amount or 0):,}đ. '
            f'Trạng thái booking: {bk.get_status_display()} ({st}). '
            f'Trạng thái phiên học: {bk.session.status}. '
            f'Quy định hủy & hoàn tiền: {refund_text}'
        )
        docs.append(
            RetrievedDoc(
                doc_id=f'tool:booking:{bk.booking_id}',
                source_type='BACKEND_TOOL',
                title=f'Booking {bk.booking_code} — {ws.workshop_name}',
                content=content,
                url=f'/bookings/{bk.booking_id}',
                score=1.0,
            )
        )
    return docs, 'lookup_user_booking'


def _tool_get_recommendations(auth_user, target_type: Optional[str] = None) -> tuple[list[RetrievedDoc], str]:
    docs: list[RetrievedDoc] = []
    try:
        from apps.recommendations.engine import get_recommendations

        rec_user = auth_user if (auth_user and getattr(auth_user, 'is_authenticated', False)) else None
        payload = get_recommendations(rec_user, target_type=target_type or 'ALL', limit=6)
        buckets = []
        if target_type == 'WORKSHOP':
            buckets = [('WORKSHOP', payload.get('workshops') or payload.get('items') or [])]
        elif target_type == 'PRODUCT':
            buckets = [('PRODUCT', payload.get('products') or payload.get('items') or [])]
        elif target_type == 'VILLAGE':
            buckets = [('VILLAGE', payload.get('villages') or payload.get('items') or [])]
        else:
            buckets = [
                ('WORKSHOP', (payload.get('workshops') or [])[:3]),
                ('PRODUCT', (payload.get('products') or [])[:3]),
                ('VILLAGE', (payload.get('villages') or [])[:2]),
            ]
        for btype, items in buckets:
            for it in items:
                title = it.get('title') or it.get('name') or 'Gợi ý LocalCraft'
                slug = it.get('slug') or ''
                price = it.get('price')
                loc = it.get('location') or it.get('province') or ''
                reason = it.get('reason') or 'Phù hợp với sở thích của bạn trên LocalCraft.'
                url = (
                    f'/workshops/{slug}' if btype == 'WORKSHOP' and slug
                    else f'/products/{slug}' if btype == 'PRODUCT' and slug
                    else f'/villages/{slug}' if btype == 'VILLAGE' and slug
                    else '/explore'
                )
                price_txt = f' Giá: {int(float(price)):,}đ.' if price else ''
                docs.append(
                    RetrievedDoc(
                        doc_id=f'tool:rec:{btype}:{it.get("id")}',
                        source_type=btype,
                        title=title,
                        content=f'Đề xuất từ AI Recommendation Engine ({btype}): {title}. Khu vực: {loc}.{price_txt} Lý do đề xuất: {reason}',
                        url=url,
                        score=float(it.get('score') or 0.85),
                    )
                )
    except Exception:
        pass
    return docs, 'get_personalized_recommendations'


def execute_chatbot_tools(
    intent_info: IntentClassification,
    auth_user: Any = None,
) -> tuple[list[RetrievedDoc], list[str]]:
    """
    Execute only whitelisted read-only backend tools matching the classified intent.
    Returns (tool_docs, tools_executed).
    """
    if intent_info.intent == 'TRANSACTIONAL':
        if intent_info.sub_type == 'booking_lookup':
            docs, tname = _tool_lookup_user_booking(auth_user, booking_code=intent_info.booking_code)
            return docs, [tname]
        docs, tname = _tool_lookup_user_order(auth_user, order_code=intent_info.order_code)
        return docs, [tname]

    if intent_info.intent == 'RECOMMENDATION':
        docs, tname = _tool_get_recommendations(auth_user, target_type=intent_info.target_type)
        return docs, ([tname] if docs else [])

    return [], []
