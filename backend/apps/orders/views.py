from datetime import timedelta
import uuid
from django.db import transaction
from django.db.models import Q, Sum
from django.utils import timezone
from rest_framework import generics, permissions, status
# pyrefly: ignore [missing-import]
from apps.common.responses import api_success, api_error
# pyrefly: ignore [missing-import]
from apps.common.permissions import IsCraftVillage, IsVillageManager, IsTourist, user_has_role
# pyrefly: ignore [missing-import]
from apps.notifications.services import NotificationService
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
from .models import Cart, CartItem, Order, OrderItem
from .serializers import (
    CartSerializer,
    OrderSerializer,
    CreateOrderSerializer,
    VendorOrderSerializer,
    VendorOrderDetailSerializer,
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
    permission_classes = [permissions.IsAuthenticated, IsTourist]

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
    permission_classes = [permissions.IsAuthenticated, IsTourist]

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
                variant = ProductVariant.objects.select_related(
                    'product', 'product__village', 'product__artisan', 'inventory'
                ).get(
                    pk=variant_id,
                    is_active=True,
                    product__status=Product.ProductStatus.APPROVED,
                    product__village__status='ACTIVE',
                )
            except ProductVariant.DoesNotExist:
                return api_error(message="Biến thể không tồn tại hoặc sản phẩm hiện không khả dụng.", status_code=404)
        elif product_id:
            variant = ProductVariant.objects.select_related(
                'product', 'product__village', 'product__artisan', 'inventory'
            ).filter(
                product_id=product_id,
                is_active=True,
                product__status=Product.ProductStatus.APPROVED,
                product__village__status='ACTIVE',
            ).first()
            if not variant:
                return api_error(message="Sản phẩm chưa có biến thể hoạt động hoặc làng nghề đang tạm dừng.", status_code=404)
        else:
            return api_error(message="Cần cung cấp variant_id hoặc product_id")

        if variant.product.artisan_id and variant.product.artisan.verification_status != 'APPROVED':
            return api_error(message="Nghệ nhân của sản phẩm này chưa được xác minh.", status_code=400)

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
    permission_classes = [permissions.IsAuthenticated, IsTourist]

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
    permission_classes = [permissions.IsAuthenticated, IsTourist]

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
    permission_classes = [permissions.IsAuthenticated, IsTourist]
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

            if order.status == Order.OrderStatus.CANCEL_REQUESTED:
                return api_error(
                    message="Đơn hàng này đang chờ làng nghề xác nhận yêu cầu hủy.",
                    status_code=400,
                )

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

            # Case 1: CONFIRMED -> Send cancel request to Craft Village for approval
            # Store refund info in a DRAFT Refund record (no extra columns needed on orders!)
            if order.status == Order.OrderStatus.CONFIRMED:
                if len(reason) < 5:
                    return api_error(
                        message="Vui lòng nhập lý do yêu cầu hủy đơn (tối thiểu 5 ký tự) để gửi tới làng nghề.",
                        status_code=400,
                    )
                order.status = Order.OrderStatus.CANCEL_REQUESTED
                order.save(update_fields=['status', 'updated_at'])

                if paid_payment:
                    refund_amount, matched_policy, _, _ = calculate_order_refund_amount(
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
                        notify=False,
                        initial_status=Refund.RefundStatus.DRAFT,
                    )

                village_label = order.village.village_name if order.village_id else 'làng nghề'
                notify_user(
                    request.user,
                    notification_type='ORDER_CANCEL_REQUESTED',
                    title=f"Đã gửi yêu cầu hủy đơn {order.order_code}",
                    message=(
                        f"Yêu cầu hủy đơn hàng {order.order_code} đã được gửi tới {village_label} để chờ xác nhận."
                        + (
                            " Khi làng nghề chấp nhận hủy, yêu cầu hoàn tiền sẽ tự động chuyển tới Quản trị viên duyệt."
                            if paid_payment
                            else ""
                        )
                    ),
                    target_type='ORDER',
                    target_id=order.order_id,
                )
                if order.village_id:
                    notify_village_manager(
                        order.village,
                        notification_type='ORDER_CANCEL_REQUESTED',
                        title=f"Khách yêu cầu hủy đơn {order.order_code}",
                        message=(
                            f"Khách hàng {order.recipient_name} yêu cầu hủy đơn đã xác nhận {order.order_code}. "
                            f"Lý do: {reason}. Vui lòng kiểm tra và xác nhận chấp nhận hoặc từ chối hủy."
                        ),
                        target_type='ORDER',
                        target_id=order.order_id,
                    )

                order = Order.objects.select_related('user', 'village').prefetch_related(*ORDER_PREFETCH).get(pk=pk)
                return api_success(
                    data=OrderSerializer(order).data,
                    message=(
                        f"Đã gửi yêu cầu hủy đơn tới {village_label}! "
                        "Khi làng nghề chấp nhận hủy, yêu cầu hoàn tiền sẽ tự động chuyển sang chờ duyệt."
                        if paid_payment
                        else f"Đã gửi yêu cầu hủy đơn tới {village_label}, vui lòng chờ xác nhận."
                    ),
                )

            # Case 2: PENDING -> Cancel immediately, restore inventory, and create refund request if paid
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
                cod_pay = (
                    Payment.objects.filter(order=order, payment_method__iexact='COD')
                    .order_by('-created_at')
                    .first()
                )
                if cod_pay:
                    if cod_pay.status != Payment.PaymentRecordStatus.SUCCESS:
                        cod_pay.status = Payment.PaymentRecordStatus.SUCCESS
                        cod_pay.paid_at = cod_pay.paid_at or now
                        cod_pay.save(update_fields=['status', 'paid_at', 'updated_at'])
                else:
                    Payment.objects.create(
                        order=order,
                        payment_method='COD',
                        payment_code=f"PAY-COD-{uuid.uuid4().hex[:8].upper()}",
                        amount=order.total_amount,
                        currency='VND',
                        status=Payment.PaymentRecordStatus.SUCCESS,
                        paid_at=now,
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

        # Status filter
        status_param = self.request.query_params.get('status')
        if status_param and status_param != 'ALL':
            qs = qs.filter(status=status_param)

        # Payment status filter
        payment_status_param = self.request.query_params.get('payment_status')
        if payment_status_param and payment_status_param != 'ALL':
            qs = qs.filter(payment_status=payment_status_param)

        # Search by order code, recipient name, phone, customer email/name
        search_param = (self.request.query_params.get('search') or self.request.query_params.get('q') or '').strip()
        if search_param:
            qs = qs.filter(
                Q(order_code__icontains=search_param)
                | Q(recipient_name__icontains=search_param)
                | Q(recipient_phone__icontains=search_param)
                | Q(user__full_name__icontains=search_param)
                | Q(user__email__icontains=search_param)
                | Q(tracking_code__icontains=search_param)
            )

        # Order code exact or partial
        order_code_param = (self.request.query_params.get('order_code') or '').strip()
        if order_code_param:
            qs = qs.filter(order_code__icontains=order_code_param)

        # Date range filtering
        from_date = self.request.query_params.get('from_date') or self.request.query_params.get('start_date')
        if from_date:
            qs = qs.filter(created_at__date__gte=from_date)

        to_date = self.request.query_params.get('to_date') or self.request.query_params.get('end_date')
        if to_date:
            qs = qs.filter(created_at__date__lte=to_date)

        return qs.order_by('-created_at')

    def list(self, request, *args, **kwargs):
        expire_unpaid_orders()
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
        Order.OrderStatus.CANCEL_REQUESTED: [
            Order.OrderStatus.CANCELLED,
            Order.OrderStatus.CONFIRMED,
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
            reject_note = str(request.data.get('reject_note') or request.data.get('note') or '').strip()
            order.status = new_status
            update_fields = [
                'status',
                'tracking_code',
                'shipped_at',
                'delivered_at',
                'expires_at',
                'updated_at',
            ]
            if new_status == Order.OrderStatus.SHIPPED:
                if not order.shipped_at:
                    order.shipped_at = now
                if 'tracking_code' in request.data:
                    order.tracking_code = request.data.get('tracking_code')
            elif new_status == Order.OrderStatus.COMPLETED:
                if not order.delivered_at:
                    order.delivered_at = now
                # COD orders are collected upon delivery -> mark PAID and safely upsert COD payment record
                if (order.payment_method or '').upper() == 'COD' and order.payment_status != Order.PaymentStatus.PAID:
                    order.payment_status = Order.PaymentStatus.PAID
                    update_fields.append('payment_status')
                    cod_pay = (
                        Payment.objects.filter(order=order, payment_method__iexact='COD')
                        .order_by('-created_at')
                        .first()
                    )
                    if cod_pay:
                        if cod_pay.status != Payment.PaymentRecordStatus.SUCCESS:
                            cod_pay.status = Payment.PaymentRecordStatus.SUCCESS
                            cod_pay.paid_at = cod_pay.paid_at or now
                            cod_pay.save(update_fields=['status', 'paid_at', 'updated_at'])
                    else:
                        Payment.objects.create(
                            order=order,
                            payment_method='COD',
                            payment_code=f"PAY-COD-{uuid.uuid4().hex[:8].upper()}",
                            amount=order.total_amount,
                            currency='VND',
                            status=Payment.PaymentRecordStatus.SUCCESS,
                            paid_at=now,
                        )
            elif new_status == Order.OrderStatus.CANCELLED:
                order.expires_at = None

            order.save(update_fields=update_fields)

            # If Craft Village REJECTS a customer cancel request (CANCEL_REQUESTED -> CONFIRMED):
            # mark any DRAFT refund as REJECTED
            if prev_status == Order.OrderStatus.CANCEL_REQUESTED and new_status == Order.OrderStatus.CONFIRMED:
                Refund.objects.filter(
                    payment__order=order,
                    status=Refund.RefundStatus.DRAFT,
                ).update(
                    status=Refund.RefundStatus.REJECTED,
                    admin_note=reject_note or 'Làng nghề từ chối yêu cầu hủy đơn.',
                    processed_at=now,
                    updated_at=now,
                )

            created_refund_for_cancel = False
            if (
                new_status == Order.OrderStatus.CANCELLED
                and prev_status != Order.OrderStatus.CANCELLED
            ):
                if prev_status in (
                    Order.OrderStatus.PENDING,
                    Order.OrderStatus.CONFIRMED,
                    Order.OrderStatus.CANCEL_REQUESTED,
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
                    if prev_status == Order.OrderStatus.CANCEL_REQUESTED:
                        draft_refund = (
                            Refund.objects.filter(payment=paid_payment, status=Refund.RefundStatus.DRAFT)
                            .order_by('-created_at')
                            .first()
                        )
                        refund_amount, matched_policy, _, _ = calculate_order_refund_amount(
                            order, paid_payment.amount
                        )
                        create_or_update_refund_request(
                            payment=paid_payment,
                            requested_by=order.user,
                            reason=(
                                draft_refund.reason
                                if draft_refund and draft_refund.reason
                                else 'Làng nghề chấp nhận yêu cầu hủy đơn của khách hàng.'
                            ),
                            bank_name=draft_refund.bank_name if draft_refund else '',
                            bank_account_number=draft_refund.bank_account_number if draft_refund else '',
                            bank_account_holder=draft_refund.bank_account_holder if draft_refund else '',
                            amount_requested=refund_amount,
                            refund_policy=matched_policy,
                            notify=True,
                            initial_status=Refund.RefundStatus.REQUESTED,
                        )
                    else:
                        create_or_update_refund_request(
                            payment=paid_payment,
                            requested_by=order.user,
                            reason='Làng nghề hủy đơn hàng đã thanh toán (hoàn 100%) — chờ hoàn tiền.',
                            amount_requested=paid_payment.amount,
                            notify=True,
                        )
                    created_refund_for_cancel = True

            village_label = order.village.village_name if order.village_id else 'Làng nghề'
            if prev_status == Order.OrderStatus.CANCEL_REQUESTED and new_status == Order.OrderStatus.CONFIRMED:
                notify_user(
                    order.user,
                    notification_type='ORDER_CANCEL_REJECTED',
                    title=f"Yêu cầu hủy đơn {order.order_code} không được chấp nhận",
                    message=(
                        f"{village_label} đã từ chối yêu cầu hủy đơn {order.order_code} và tiếp tục chuẩn bị giao hàng."
                        + (f" Ghi chú từ làng nghề: {reject_note}" if reject_note else "")
                    ),
                    target_type='ORDER',
                    target_id=order.order_id,
                )
            elif prev_status == Order.OrderStatus.CANCEL_REQUESTED and new_status == Order.OrderStatus.CANCELLED:
                if not created_refund_for_cancel:
                    notify_user(
                        order.user,
                        notification_type='ORDER_CANCELLED',
                        title=f"Làng nghề đã chấp nhận hủy đơn {order.order_code}",
                        message=f"{village_label} đã chấp nhận yêu cầu hủy đơn hàng {order.order_code} của bạn.",
                        target_type='ORDER',
                        target_id=order.order_id,
                    )
            else:
                status_messages = {
                    Order.OrderStatus.CONFIRMED: (
                        f"Đơn hàng {order.order_code} đã xác nhận & đang chuẩn bị",
                        f"{village_label} đã tiếp nhận và đang kiểm tra, đóng gói chống sốc cho tác phẩm của bạn.",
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


class VendorOrderListView(generics.ListAPIView):
    """
    GET /api/v1/vendor-orders/
    Craft Village / Admin view of per-village Orders with filtering & pagination support.
    """
    permission_classes = [permissions.IsAuthenticated, IsCraftVillage]
    serializer_class = VendorOrderSerializer

    def get_queryset(self):
        expire_unpaid_orders()
        user = self.request.user
        qs = Order.objects.select_related('user', 'village').prefetch_related(*ORDER_PREFETCH)

        if user_has_role(user, 'ADMIN'):
            village_id = self.request.query_params.get('village_id')
            if village_id and str(village_id).isdigit():
                qs = qs.filter(village_id=int(village_id))
        else:
            managed_village = getattr(user, 'managed_village', None)
            if not managed_village:
                return qs.none()
            qs = qs.filter(village=managed_village)

        status_param = (self.request.query_params.get('status') or '').strip().upper()
        if status_param and status_param != 'ALL':
            status_map = {
                'PROCESSING': Order.OrderStatus.CONFIRMED,
                'SHIPPING': Order.OrderStatus.SHIPPED,
                'DELIVERED': Order.OrderStatus.COMPLETED,
            }
            mapped = status_map.get(status_param, status_param)
            if mapped in Order.OrderStatus.values:
                qs = qs.filter(status=mapped)

        payment_status = (self.request.query_params.get('payment_status') or '').strip().upper()
        if payment_status and payment_status != 'ALL':
            qs = qs.filter(payment_status=payment_status)

        search = (self.request.query_params.get('search') or '').strip()
        if search:
            qs = qs.filter(
                Q(order_code__icontains=search)
                | Q(recipient_name__icontains=search)
                | Q(recipient_phone__icontains=search)
                | Q(user__full_name__icontains=search)
                | Q(user__email__icontains=search)
                | Q(tracking_code__icontains=search)
            )

        from_date = self.request.query_params.get('from_date') or self.request.query_params.get('start_date')
        if from_date:
            qs = qs.filter(created_at__date__gte=from_date)
        to_date = self.request.query_params.get('to_date') or self.request.query_params.get('end_date')
        if to_date:
            qs = qs.filter(created_at__date__lte=to_date)

        return qs.order_by('-created_at')

    def list(self, request, *args, **kwargs):
        expire_unpaid_orders()
        serializer = self.get_serializer(self.get_queryset(), many=True)
        return api_success(data=serializer.data, message="Lấy danh sách đơn hàng làng nghề thành công")


class VendorOrderSummaryView(generics.GenericAPIView):
    """
    GET /api/v1/vendor-orders/summary/
    Database-level KPI aggregations for craft village orders (backed by normalized Order).
    """
    permission_classes = [permissions.IsAuthenticated, IsCraftVillage]

    def get(self, request):
        expire_unpaid_orders()
        user = request.user
        base_qs = Order.objects.all()

        if user_has_role(user, 'ADMIN'):
            village_id = request.query_params.get('village_id')
            if village_id and str(village_id).isdigit():
                base_qs = base_qs.filter(village_id=int(village_id))
        else:
            managed_village = getattr(user, 'managed_village', None)
            if not managed_village:
                return api_success(data={
                    'total_orders': 0,
                    'total_vendor_orders': 0,
                    'total_parent_orders': 0,
                    'total_items_quantity': 0,
                    'pending_orders': 0,
                    'confirmed_orders': 0,
                    'cancel_requested_orders': 0,
                    'processing_orders': 0,
                    'shipped_orders': 0,
                    'delivered_orders': 0,
                    'completed_orders': 0,
                    'cancelled_orders': 0,
                    'total_subtotal': 0.0,
                    'total_shipping_fee': 0.0,
                    'total_discount_amount': 0.0,
                    'total_order_amount': 0.0,
                    'total_paid_amount': 0.0,
                    'total_refunded_amount': 0.0,
                    'net_realized_revenue': 0.0,
                    'total_village_revenue': 0.0,
                }, message="Thống kê đơn hàng")
            base_qs = base_qs.filter(village=managed_village)

        total_orders = base_qs.count()
        pending_orders = base_qs.filter(status=Order.OrderStatus.PENDING).count()
        confirmed_orders = base_qs.filter(status=Order.OrderStatus.CONFIRMED).count()
        cancel_requested_orders = base_qs.filter(status=Order.OrderStatus.CANCEL_REQUESTED).count()
        shipping_orders = base_qs.filter(status=Order.OrderStatus.SHIPPED).count()
        completed_orders = base_qs.filter(status=Order.OrderStatus.COMPLETED).count()
        cancelled_orders = base_qs.filter(status=Order.OrderStatus.CANCELLED).count()

        total_items_quantity = (
            OrderItem.objects.filter(order__in=base_qs).aggregate(total_qty=Sum('quantity'))['total_qty'] or 0
        )

        from apps.payments.revenue_service import compute_revenue_summary

        active_orders = base_qs.exclude(status=Order.OrderStatus.CANCELLED)
        total_subtotal = float(active_orders.aggregate(t=Sum('subtotal'))['t'] or 0)
        total_shipping_fee = float(active_orders.aggregate(t=Sum('shipping_fee'))['t'] or 0)
        total_discount_amount = 0.0
        total_order_amount = float(active_orders.aggregate(t=Sum('total_amount'))['t'] or 0)

        rev = compute_revenue_summary(
            prefetched_orders=list(base_qs.prefetch_related('payments__refunds')),
            include_bookings=False,
        )
        total_paid_amount = float(rev['gross_order_revenue'])
        total_refunded_amount = float(rev['refunded_order_amount'])
        net_realized_revenue = float(rev['net_order_revenue'])

        data = {
            'total_orders': total_orders,
            'total_vendor_orders': total_orders,
            'total_parent_orders': total_orders,
            'total_items_quantity': total_items_quantity,
            'pending_orders': pending_orders,
            'confirmed_orders': confirmed_orders,
            'cancel_requested_orders': cancel_requested_orders,
            'processing_orders': 0,
            'shipped_orders': shipping_orders,
            'delivered_orders': 0,
            'completed_orders': completed_orders,
            'cancelled_orders': cancelled_orders,
            'total_subtotal': total_subtotal,
            'total_shipping_fee': total_shipping_fee,
            'total_discount_amount': total_discount_amount,
            'total_order_amount': total_order_amount,
            'total_paid_amount': total_paid_amount,
            'total_refunded_amount': total_refunded_amount,
            'net_realized_revenue': net_realized_revenue,
            'total_village_revenue': total_subtotal,
        }
        return api_success(data=data, message="Lấy thống kê đơn hàng làng nghề thành công")


class VendorOrderDetailView(generics.RetrieveAPIView):
    """
    GET /api/v1/vendor-orders/<id>/
    """
    permission_classes = [permissions.IsAuthenticated, IsVillageManager]
    serializer_class = VendorOrderDetailSerializer

    def get_queryset(self):
        user = self.request.user
        qs = Order.objects.select_related('user', 'village').prefetch_related(*ORDER_PREFETCH)
        if user_has_role(user, 'ADMIN'):
            return qs
        managed_village = getattr(user, 'managed_village', None)
        if not managed_village:
            return qs.none()
        return qs.filter(village=managed_village)

    def retrieve(self, request, *args, **kwargs):
        expire_unpaid_orders()
        instance = self.get_object()
        serializer = self.get_serializer(instance)
        return api_success(data=serializer.data, message="Lấy chi tiết đơn hàng làng nghề thành công")


class VendorOrderStatusUpdateView(generics.GenericAPIView):
    """
    PATCH /api/v1/vendor-orders/<id>/status/
    Updates per-village Order status (accepts normalized PENDING->CONFIRMED->SHIPPED->COMPLETED/CANCELLED).
    """
    permission_classes = [permissions.IsAuthenticated, IsVillageManager]

    def patch(self, request, pk):
        raw_status = str(request.data.get('status') or '').strip().upper()
        status_alias = {
            'PROCESSING': Order.OrderStatus.CONFIRMED,
            'SHIPPING': Order.OrderStatus.SHIPPED,
            'DELIVERED': Order.OrderStatus.COMPLETED,
        }
        normalized_status = status_alias.get(raw_status, raw_status)
        mutable_data = request.data.copy()
        mutable_data['status'] = normalized_status
        request._full_data = mutable_data

        # Delegate to OrderStatusUpdateView and return VendorOrderDetailSerializer payload
        resp = OrderStatusUpdateView().patch(request, pk)
        if resp.status_code == 200:
            order = Order.objects.select_related('user', 'village').prefetch_related(*ORDER_PREFETCH).get(pk=pk)
            return api_success(
                data=VendorOrderDetailSerializer(order).data,
                message=resp.data.get('message', 'Cập nhật trạng thái đơn hàng thành công!'),
            )
        return resp
