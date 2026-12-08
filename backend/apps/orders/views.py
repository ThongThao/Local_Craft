from datetime import timedelta
import uuid
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import generics, permissions, status
# pyrefly: ignore [missing-import]
from apps.common.responses import api_success, api_error
# pyrefly: ignore [missing-import]
from apps.common.permissions import IsCraftVillage, IsVillageManager, user_has_role
# pyrefly: ignore [missing-import]
from apps.notifications.services import notify_user, notify_village_manager
# pyrefly: ignore [missing-import]
from apps.payments.models import Payment, Refund
# pyrefly: ignore [missing-import]
from apps.payments.refund_services import (
    calculate_order_refund_amount,
    create_or_update_refund_request,
)
# pyrefly: ignore [missing-import]
from apps.products.models import Inventory, Product, ProductVariant
from .models import Cart, CartItem, Order
from .serializers import (
    CartSerializer,
    OrderSerializer,
    CreateOrderSerializer,
)


CART_PREFETCH = (
    'items__variant__product__village',
    'items__variant__product__artisan',
    'items__variant__inventory',
)

ORDER_PREFETCH = (
    'items__variant__product__artisan',
    'items__variant__product__category',
    'items__variant__product__village',
    'payments__refunds',
)


def expire_unpaid_orders() -> int:
    """
    Lazily auto-cancel unpaid VNPAY orders whose expires_at has passed
    (or legacy rows with expires_at=NULL older than 30 minutes),
    restoring inventory atomically and notifying the owning tourist.
    """
    now = timezone.now()
    cutoff = now - timedelta(minutes=30)
    expired_ids = list(
        Order.objects.filter(
            status=Order.OrderStatus.PENDING,
            payment_method='VNPAY',
            payment_status=Order.PaymentStatus.UNPAID,
        )
        .filter(
            Q(expires_at__isnull=False, expires_at__lte=now)
            | Q(expires_at__isnull=True, created_at__lte=cutoff)
        )
        .values_list('order_id', flat=True)[:50]
    )
    if not expired_ids:
        return 0

    count = 0
    for oid in expired_ids:
        with transaction.atomic():
            order = (
                Order.objects.select_for_update()
                .select_related('user', 'village')
                .filter(
                    pk=oid,
                    status=Order.OrderStatus.PENDING,
                    payment_status=Order.PaymentStatus.UNPAID,
                )
                .first()
            )
            if not order:
                continue
            order.status = Order.OrderStatus.CANCELLED
            order.expires_at = None
            order.save(update_fields=['status', 'expires_at', 'updated_at'])
            _restore_order_inventory(order)
            Payment.objects.filter(
                order=order,
                status=Payment.PaymentRecordStatus.PENDING,
            ).update(status=Payment.PaymentRecordStatus.CANCELLED)
            notify_user(
                order.user,
                notification_type='ORDER_EXPIRED',
                title=f"Đơn hàng {order.order_code} đã hết hạn thanh toán",
                message=(
                    f"Đơn hàng {order.order_code} quá thời gian giữ hàng 30 phút chưa thanh toán VNPay "
                    "nên đã được tự động hủy và hoàn lại tồn kho cho làng nghề."
                ),
                target_type='ORDER',
                target_id=order.order_id,
            )
            count += 1
    return count


def _restore_order_inventory(order: Order):
    """Atomically restore inventory for all items belonging to a cancelled Order."""
    items = list(order.items.select_related('variant'))
    variant_ids = [it.variant_id for it in items if it.variant_id]
    if not variant_ids:
        return
    invs = {
        inv.variant_id: inv
        for inv in Inventory.objects.select_for_update().filter(variant_id__in=variant_ids)
    }
    for it in items:
        inv = invs.get(it.variant_id)
        if inv:
            inv.quantity += it.quantity
            inv.save(update_fields=['quantity', 'updated_at'])


class CartView(generics.GenericAPIView):
    """
    GET /api/v1/cart/
    Retrieve current user's shopping cart.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        expire_unpaid_orders()
        cart, _ = Cart.objects.get_or_create(user=request.user)
        cart = Cart.objects.prefetch_related(*CART_PREFETCH).get(pk=cart.cart_id)
        serializer = CartSerializer(cart)
        return api_success(data=serializer.data, message="Lấy giỏ hàng thành công")


class CartItemAddView(generics.GenericAPIView):
    """
    POST /api/v1/cart/items/
    Add item to cart or increment quantity with strict stock & product-approval checks.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        variant_id = request.data.get('variant_id')
        product_id = request.data.get('product_id')
        try:
            quantity = int(request.data.get('quantity', 1))
        except (TypeError, ValueError):
            return api_error(message="Số lượng không hợp lệ.", status_code=400)

        if quantity <= 0:
            return api_error(message="Số lượng phải lớn hơn 0")

        cart, _ = Cart.objects.get_or_create(user=request.user)

        variant = None
        if variant_id:
            try:
                variant = ProductVariant.objects.select_related('product', 'inventory').get(
                    pk=variant_id,
                    is_active=True,
                    product__status=Product.ProductStatus.APPROVED,
                )
            except ProductVariant.DoesNotExist:
                return api_error(message="Biến thể không tồn tại hoặc sản phẩm chưa được duyệt.", status_code=404)
        elif product_id:
            variant = ProductVariant.objects.select_related('product', 'inventory').filter(
                product_id=product_id,
                is_active=True,
                product__status=Product.ProductStatus.APPROVED,
            ).first()
            if not variant:
                return api_error(message="Sản phẩm chưa có biến thể hoạt động.", status_code=404)
        else:
            return api_error(message="Cần cung cấp variant_id hoặc product_id")

        inv = getattr(variant, 'inventory', None)
        if not inv:
            return api_error(message="Sản phẩm hiện chưa có thông tin tồn kho.", status_code=400)

        existing = CartItem.objects.filter(cart=cart, variant=variant).first()
        new_total_qty = (existing.quantity if existing else 0) + quantity
        if inv.sellable_quantity < new_total_qty:
            return api_error(
                message=f"Số lượng tồn kho chỉ còn {inv.sellable_quantity} (trong giỏ đã có {existing.quantity if existing else 0})."
            )

        if existing:
            existing.quantity = new_total_qty
            existing.save(update_fields=['quantity', 'updated_at'])
        else:
            CartItem.objects.create(cart=cart, variant=variant, quantity=quantity)

        cart = Cart.objects.prefetch_related(*CART_PREFETCH).get(pk=cart.cart_id)
        return api_success(
            data=CartSerializer(cart).data,
            message="Đã thêm sản phẩm vào giỏ hàng",
            status_code=status.HTTP_201_CREATED
        )


class CartItemUpdateDeleteView(generics.GenericAPIView):
    """
    PUT, DELETE /api/v1/cart/items/<id>/
    """
    permission_classes = [permissions.IsAuthenticated]

    def put(self, request, pk):
        try:
            cart_item = CartItem.objects.select_related('variant__inventory', 'variant__product').get(
                pk=pk, cart__user=request.user
            )
        except CartItem.DoesNotExist:
            return api_error(message="Mục trong giỏ không tồn tại", status_code=404)

        try:
            quantity = int(request.data.get('quantity', 1))
        except (TypeError, ValueError):
            return api_error(message="Số lượng không hợp lệ.", status_code=400)

        if quantity <= 0:
            cart_item.delete()
        else:
            if (
                not cart_item.variant.is_active
                or cart_item.variant.product.status != Product.ProductStatus.APPROVED
            ):
                return api_error(
                    message="Sản phẩm hoặc biến thể này hiện đã ngừng kinh doanh.",
                    status_code=400,
                )
            inv = getattr(cart_item.variant, 'inventory', None)
            if not inv or inv.sellable_quantity < quantity:
                avail = inv.sellable_quantity if inv else 0
                return api_error(message=f"Số lượng tồn kho chỉ còn {avail}")
            cart_item.quantity = quantity
            cart_item.save(update_fields=['quantity', 'updated_at'])

        cart = Cart.objects.prefetch_related(*CART_PREFETCH).get(user=request.user)
        return api_success(data=CartSerializer(cart).data, message="Cập nhật giỏ hàng thành công")

    def delete(self, request, pk):
        try:
            cart_item = CartItem.objects.get(pk=pk, cart__user=request.user)
            cart_item.delete()
        except CartItem.DoesNotExist:
            return api_error(message="Mục trong giỏ không tồn tại", status_code=404)

        cart = Cart.objects.prefetch_related(*CART_PREFETCH).get(user=request.user)
        return api_success(data=CartSerializer(cart).data, message="Đã xóa mục khỏi giỏ hàng")


class OrderListCreateView(generics.GenericAPIView):
    """
    GET /api/v1/orders/ - List current user's independent orders.
    POST /api/v1/orders/ - Create 1 separate Order per craft village in checkout items.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        expire_unpaid_orders()
        orders = (
            Order.objects.filter(user=request.user)
            .select_related('user', 'village')
            .prefetch_related(*ORDER_PREFETCH)
            .order_by('-created_at')
        )
        from apps.reviews.models import Review
        reviewed_product_ids = set(
            Review.objects.filter(user=request.user, product__isnull=False)
            .values_list('product_id', flat=True)
        )
        serializer = OrderSerializer(
            orders,
            many=True,
            context={'request': request, 'reviewed_product_ids': reviewed_product_ids},
        )
        return api_success(data=serializer.data, message="Lấy danh sách đơn hàng thành công")

    def post(self, request):
        expire_unpaid_orders()
        serializer = CreateOrderSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        created_orders = serializer.save()

        serialized_orders = OrderSerializer(created_orders, many=True).data
        total_sum = sum(o.total_amount for o in created_orders)
        msg = (
            f"Đặt hàng thành công ({len(created_orders)} đơn hàng riêng biệt theo {len(created_orders)} làng nghề)!"
            if len(created_orders) > 1
            else "Đặt hàng thành công!"
        )
        return api_success(
            data={
                'orders': serialized_orders,
                'order_count': len(created_orders),
                'total_amount': str(total_sum),
            },
            message=msg,
            status_code=status.HTTP_201_CREATED,
        )


class OrderDetailView(generics.RetrieveAPIView):
    """
    GET /api/v1/orders/<id>/
    """
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = OrderSerializer

    def get_queryset(self):
        return (
            Order.objects.filter(user=self.request.user)
            .select_related('user', 'village')
            .prefetch_related(*ORDER_PREFETCH)
        )

    def retrieve(self, request, *args, **kwargs):
        expire_unpaid_orders()
        instance = self.get_object()
        from apps.reviews.models import Review
        reviewed_product_ids = set(
            Review.objects.filter(user=request.user, product__isnull=False)
            .values_list('product_id', flat=True)
        )
        serializer = OrderSerializer(
            instance,
            context={'request': request, 'reviewed_product_ids': reviewed_product_ids},
        )
        return api_success(data=serializer.data, message="Lấy chi tiết đơn hàng thành công")


class OrderCancelView(generics.GenericAPIView):
    """
    POST /api/v1/orders/<id>/cancel/
    Allow customer to cancel their own PENDING / CONFIRMED (unshipped) order and restore inventory.
    If the order was already PAID, require refund reason + receiving bank account details to send to Admin.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        expire_unpaid_orders()
        reason = str(request.data.get('reason') or '').strip()
        bank_name = str(request.data.get('bank_name') or '').strip()
        bank_account_number = str(request.data.get('bank_account_number') or '').strip().replace(' ', '')
        bank_account_holder = str(request.data.get('bank_account_holder') or '').strip()

        with transaction.atomic():
            try:
                order = (
                    Order.objects.select_for_update()
                    .select_related('user', 'village')
                    .get(pk=pk, user=request.user)
                )
            except Order.DoesNotExist:
                return api_error(message="Đơn hàng không tồn tại.", status_code=404)

            if order.status not in (Order.OrderStatus.PENDING, Order.OrderStatus.CONFIRMED):
                return api_error(
                    message=f"Đơn hàng đang ở trạng thái {order.status}, không thể hủy.",
                    status_code=400,
                )

            paid_payment = (
                Payment.objects.filter(order=order, status=Payment.PaymentRecordStatus.SUCCESS)
                .order_by('-paid_at', '-created_at')
                .first()
            )
            if paid_payment:
                if len(reason) < 5 or len(bank_name) < 2 or len(bank_account_number) < 6 or len(bank_account_holder) < 2:
                    return api_error(
                        message=(
                            "Đơn hàng đã thanh toán cần cung cấp đầy đủ lý do hủy (tối thiểu 5 ký tự) "
                            "và thông tin tài khoản nhận hoàn tiền (ngân hàng, số tài khoản, tên chủ tài khoản)."
                        ),
                        status_code=400,
                    )

            order.status = Order.OrderStatus.CANCELLED
            order.save(update_fields=['status', 'updated_at'])
            _restore_order_inventory(order)
            Payment.objects.filter(
                order=order,
                status=Payment.PaymentRecordStatus.PENDING,
            ).update(status=Payment.PaymentRecordStatus.CANCELLED)

            refund_pct = None
            if paid_payment:
                refund_amount, matched_policy, refund_pct, _ = calculate_order_refund_amount(
                    order, paid_payment.amount
                )
                create_or_update_refund_request(
                    payment=paid_payment,
                    requested_by=request.user,
                    reason=reason,
                    bank_name=bank_name,
                    bank_account_number=bank_account_number,
                    bank_account_holder=bank_account_holder,
                    amount_requested=refund_amount,
                    refund_policy=matched_policy,
                    notify=True,
                )
            else:
                notify_user(
                    request.user,
                    notification_type='ORDER_CANCELLED',
                    title=f"Đã hủy đơn hàng {order.order_code}",
                    message=f"Đơn hàng {order.order_code} đã được hủy thành công.",
                    target_type='ORDER',
                    target_id=order.order_id,
                )

            if order.village_id:
                notify_village_manager(
                    order.village,
                    notification_type='ORDER_CANCELLED',
                    title=f"Khách hủy đơn hàng {order.order_code}",
                    message=f"Khách hàng đã hủy đơn {order.order_code}. Tồn kho đã được hoàn lại."
                    + (f" Lý do: {reason}" if reason else ""),
                    target_type='ORDER',
                    target_id=order.order_id,
                )

        order = Order.objects.select_related('user', 'village').prefetch_related(*ORDER_PREFETCH).get(pk=pk)
        return api_success(
            data=OrderSerializer(order).data,
            message=(
                f"Hủy đơn hàng và gửi yêu cầu hoàn tiền ({int(refund_pct)}%) tới Quản trị viên thành công!"
                if paid_payment and refund_pct is not None
                else "Hủy đơn hàng thành công!"
            ),
        )


class OrderConfirmReceivedView(generics.GenericAPIView):
    """
    POST /api/v1/orders/<id>/confirm-received/
    Allow the owning customer to confirm delivery receipt (SHIPPED -> COMPLETED).
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        with transaction.atomic():
            try:
                order = (
                    Order.objects.select_for_update()
                    .select_related('user', 'village')
                    .get(pk=pk, user=request.user)
                )
            except Order.DoesNotExist:
                return api_error(message="Đơn hàng không tồn tại.", status_code=404)

            if order.status != Order.OrderStatus.SHIPPED:
                return api_error(
                    message="Chỉ có thể xác nhận đã nhận hàng khi đơn hàng đang ở trạng thái Đang giao hàng.",
                    status_code=400,
                )

            now = timezone.now()
            order.status = Order.OrderStatus.COMPLETED
            update_fields = ['status', 'delivered_at', 'updated_at']
            if not order.delivered_at:
                order.delivered_at = now
            if (order.payment_method or '').upper() == 'COD' and order.payment_status != Order.PaymentStatus.PAID:
                order.payment_status = Order.PaymentStatus.PAID
                update_fields.append('payment_status')
                Payment.objects.get_or_create(
                    order=order,
                    payment_method='COD',
                    defaults={
                        'payment_code': f"PAY-COD-{uuid.uuid4().hex[:8].upper()}",
                        'amount': order.total_amount,
                        'currency': 'VND',
                        'status': Payment.PaymentRecordStatus.SUCCESS,
                        'paid_at': now,
                    },
                )
            order.save(update_fields=update_fields)

            notify_user(
                request.user,
                notification_type='ORDER_COMPLETED',
                title=f"Hoàn tất đơn hàng {order.order_code}",
                message=f"Cảm ơn bạn đã xác nhận nhận hàng {order.order_code}! Hãy để lại đánh giá cho nghệ nhân nhé.",
                target_type='ORDER',
                target_id=order.order_id,
            )
            if order.village_id:
                notify_village_manager(
                    order.village,
                    notification_type='ORDER_COMPLETED',
                    title=f"Khách đã nhận đơn {order.order_code}",
                    message=f"Khách hàng đã xác nhận nhận hàng thành công cho đơn {order.order_code}.",
                    target_type='ORDER',
                    target_id=order.order_id,
                )

        from apps.reviews.models import Review
        reviewed_product_ids = set(
            Review.objects.filter(user=request.user, product__isnull=False)
            .values_list('product_id', flat=True)
        )
        order = Order.objects.select_related('user', 'village').prefetch_related(*ORDER_PREFETCH).get(pk=pk)
        return api_success(
            data=OrderSerializer(order, context={'request': request, 'reviewed_product_ids': reviewed_product_ids}).data,
            message="Xác nhận đã nhận hàng thành công!",
        )


class VillageOrderListView(generics.ListAPIView):
    """
    GET /api/v1/orders/village/
    List orders belonging to the authenticated craft village manager's village (or all for Admin).
    """
    permission_classes = [permissions.IsAuthenticated, IsCraftVillage]
    serializer_class = OrderSerializer

    def get_queryset(self):
        user = self.request.user
        qs = Order.objects.select_related('user', 'village').prefetch_related(*ORDER_PREFETCH)

        if not user_has_role(user, 'ADMIN'):
            if not hasattr(user, 'managed_village') or not user.managed_village:
                return Order.objects.none()
            qs = qs.filter(village=user.managed_village)

        status_param = self.request.query_params.get('status')
        if status_param:
            qs = qs.filter(status=status_param)

        return qs.order_by('-created_at')

    def list(self, request, *args, **kwargs):
        serializer = self.get_serializer(self.get_queryset(), many=True)
        return api_success(data=serializer.data, message="Lấy danh sách đơn hàng làng nghề thành công")


class OrderStatusUpdateView(generics.GenericAPIView):
    """
    PATCH /api/v1/orders/<id>/status/
    Update status of an order belonging to the manager's craft village (or Admin).
    """
    permission_classes = [permissions.IsAuthenticated, IsVillageManager]

    VALID_TRANSITIONS = {
        Order.OrderStatus.PENDING: [
            Order.OrderStatus.CONFIRMED,
            Order.OrderStatus.CANCELLED,
        ],
        Order.OrderStatus.CONFIRMED: [
            Order.OrderStatus.SHIPPED,
            Order.OrderStatus.CANCELLED,
        ],
        Order.OrderStatus.SHIPPED: [
            Order.OrderStatus.COMPLETED,
        ],
        Order.OrderStatus.COMPLETED: [],
        Order.OrderStatus.CANCELLED: [],
    }

    def patch(self, request, pk):
        expire_unpaid_orders()
        new_status = request.data.get('status')
        if not new_status or new_status not in Order.OrderStatus.values:
            return api_error(message="Trạng thái không hợp lệ", status_code=400)

        with transaction.atomic():
            try:
                order = Order.objects.select_for_update().select_related('user', 'village').get(pk=pk)
            except Order.DoesNotExist:
                return api_error(message="Đơn hàng không tồn tại", status_code=404)

            self.check_object_permissions(request, order)

            prev_status = order.status
            allowed = self.VALID_TRANSITIONS.get(prev_status, [])
            if new_status not in allowed:
                return api_error(
                    message=f"Không thể chuyển trạng thái từ {prev_status} sang {new_status}",
                    status_code=400,
                )

            # Never allow confirming/processing/shipping/completing an UNPAID VNPAY order!
            if (
                new_status != Order.OrderStatus.CANCELLED
                and (order.payment_method or '').upper() == 'VNPAY'
                and order.payment_status != Order.PaymentStatus.PAID
            ):
                return api_error(
                    message="Không thể xử lý đơn hàng VNPay khi khách chưa hoàn tất thanh toán.",
                    status_code=400,
                )

            now = timezone.now()
            order.status = new_status
            update_fields = ['status', 'tracking_code', 'shipped_at', 'delivered_at', 'expires_at', 'updated_at']
            if new_status == Order.OrderStatus.SHIPPED:
                if not order.shipped_at:
                    order.shipped_at = now
                if 'tracking_code' in request.data:
                    order.tracking_code = request.data.get('tracking_code')
            elif new_status == Order.OrderStatus.COMPLETED:
                if not order.delivered_at:
                    order.delivered_at = now
                # COD orders are collected upon delivery -> mark PAID and log COD payment record
                if (order.payment_method or '').upper() == 'COD' and order.payment_status != Order.PaymentStatus.PAID:
                    order.payment_status = Order.PaymentStatus.PAID
                    update_fields.append('payment_status')
                    Payment.objects.get_or_create(
                        order=order,
                        payment_method='COD',
                        defaults={
                            'payment_code': f"PAY-COD-{uuid.uuid4().hex[:8].upper()}",
                            'amount': order.total_amount,
                            'currency': 'VND',
                            'status': Payment.PaymentRecordStatus.SUCCESS,
                            'paid_at': now,
                        },
                    )
            elif new_status == Order.OrderStatus.CANCELLED:
                order.expires_at = None

            order.save(update_fields=update_fields)

            created_refund_for_cancel = False
            if (
                new_status == Order.OrderStatus.CANCELLED
                and prev_status != Order.OrderStatus.CANCELLED
            ):
                if prev_status in (
                    Order.OrderStatus.PENDING,
                    Order.OrderStatus.CONFIRMED,
                ):
                    _restore_order_inventory(order)
                Payment.objects.filter(
                    order=order,
                    status=Payment.PaymentRecordStatus.PENDING,
                ).update(status=Payment.PaymentRecordStatus.CANCELLED)
                paid_payment = (
                    Payment.objects.filter(order=order, status=Payment.PaymentRecordStatus.SUCCESS)
                    .order_by('-paid_at', '-created_at')
                    .first()
                )
                if paid_payment:
                    create_or_update_refund_request(
                        payment=paid_payment,
                        requested_by=order.user,
                        reason='Làng nghề hủy đơn hàng đã thanh toán (hoàn 100%) — chờ hoàn tiền.',
                        amount_requested=paid_payment.amount,
                        notify=True,
                    )
                    created_refund_for_cancel = True

            status_messages = {
                Order.OrderStatus.CONFIRMED: (
                    f"Đơn hàng {order.order_code} đã xác nhận & đang chuẩn bị",
                    f"{order.village.village_name if order.village_id else 'Làng nghề'} đã tiếp nhận và đang kiểm tra, đóng gói chống sốc cho tác phẩm của bạn.",
                ),
                Order.OrderStatus.SHIPPED: (
                    f"Đơn hàng {order.order_code} đang được giao",
                    f"Đơn hàng đã bàn giao đơn vị vận chuyển"
                    + (f" (Mã vận đơn: {order.tracking_code})." if order.tracking_code else ".")
                    + " Khi nhận được hàng, hãy bấm \"Đã nhận hàng\" trong Hồ sơ → Đơn hàng.",
                ),
                Order.OrderStatus.COMPLETED: (
                    f"Đơn hàng {order.order_code} đã giao & hoàn tất",
                    "Cảm ơn bạn đã ủng hộ làng nghề truyền thống Việt Nam! Hãy chia sẻ đánh giá cho tác phẩm nhé.",
                ),
                Order.OrderStatus.CANCELLED: (
                    f"Đơn hàng {order.order_code} đã bị hủy",
                    "Đơn hàng của bạn đã bị hủy bởi làng nghề/quản trị viên.",
                ),
            }
            if new_status in status_messages and not (
                new_status == Order.OrderStatus.CANCELLED and created_refund_for_cancel
            ):
                t, m = status_messages[new_status]
                notify_user(
                    order.user,
                    notification_type=f"ORDER_{new_status}",
                    title=t,
                    message=m,
                    target_type='ORDER',
                    target_id=order.order_id,
                )

        order = Order.objects.select_related('user', 'village').prefetch_related(*ORDER_PREFETCH).get(pk=pk)
        return api_success(
            data=OrderSerializer(order).data,
            message="Cập nhật trạng thái đơn hàng thành công!",
        )
