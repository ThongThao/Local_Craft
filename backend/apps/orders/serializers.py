import re
import uuid
from datetime import timedelta
from decimal import Decimal
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
# pyrefly: ignore [missing-import]
from apps.notifications.services import notify_user, notify_village_manager
# pyrefly: ignore [missing-import]
from apps.products.models import Inventory, Product, ProductVariant
from .models import Cart, CartItem, Order, OrderItem

ORDER_UNPAID_TTL_MINUTES = 30

SHIPPING_FEES = {
    Order.ShippingMethod.STANDARD: Decimal('30000.00'),
    Order.ShippingMethod.EXPRESS: Decimal('60000.00'),
}


def infer_packaging_note(village_name: str, category_name: str = '') -> str:
    text = f'{village_name} {category_name}'.lower()
    if 'gốm' in text or 'sứ' in text:
        return 'Đóng gói chống sốc gốm sứ chuyên dụng'
    if 'lụa' in text or 'dệt' in text or 'thêu' in text:
        return 'Hộp quà lụa truyền thống chống ẩm'
    if 'mây' in text or 'tre' in text or 'nón' in text:
        return 'Thùng carton cứng định hình thủ công'
    if 'gỗ' in text or 'sơn mài' in text or 'đồng' in text:
        return 'Bọc xốp bảo vệ bề mặt chế tác tay'
    return 'Đóng gói bảo vệ sản phẩm thủ công chuẩn xưởng'


class CartItemSerializer(serializers.ModelSerializer):
    product_id = serializers.IntegerField(source='variant.product.product_id', read_only=True)
    product_slug = serializers.CharField(source='variant.product.slug', read_only=True)
    product_name = serializers.CharField(source='variant.product.product_name', read_only=True)
    product_image = serializers.CharField(source='variant.product.cover_image_url', read_only=True)
    variant_name = serializers.CharField(source='variant.variant_name', read_only=True)
    variant_color = serializers.CharField(source='variant.color', read_only=True, allow_null=True)
    variant_size = serializers.CharField(source='variant.size', read_only=True, allow_null=True)
    village_id = serializers.IntegerField(source='variant.product.village.village_id', read_only=True)
    village_name = serializers.CharField(source='variant.product.village.village_name', read_only=True)
    village_slug = serializers.CharField(source='variant.product.village.slug', read_only=True)
    village_district = serializers.CharField(source='variant.product.village.district', read_only=True, allow_null=True)
    village_province = serializers.CharField(source='variant.product.village.province', read_only=True, allow_null=True)
    artisan_name = serializers.SerializerMethodField()
    sellable_quantity = serializers.SerializerMethodField()
    is_available = serializers.SerializerMethodField()
    price = serializers.DecimalField(source='variant.price', max_digits=12, decimal_places=2, read_only=True)
    line_total = serializers.SerializerMethodField()

    class Meta:
        model = CartItem
        fields = [
            'cart_item_id',
            'variant',
            'product_id',
            'product_slug',
            'product_name',
            'product_image',
            'variant_name',
            'variant_color',
            'variant_size',
            'village_id',
            'village_name',
            'village_slug',
            'village_district',
            'village_province',
            'artisan_name',
            'sellable_quantity',
            'is_available',
            'price',
            'quantity',
            'line_total',
            'updated_at',
        ]

    def get_artisan_name(self, obj):
        artisan = getattr(obj.variant.product, 'artisan', None)
        return artisan.display_name if artisan else ''

    def get_sellable_quantity(self, obj):
        inv = getattr(obj.variant, 'inventory', None)
        return inv.sellable_quantity if inv else 0

    def get_is_available(self, obj):
        inv = getattr(obj.variant, 'inventory', None)
        avail = inv.sellable_quantity if inv else 0
        return (
            bool(obj.variant.is_active)
            and obj.variant.product.status == Product.ProductStatus.APPROVED
            and avail >= obj.quantity
        )

    def get_line_total(self, obj):
        return obj.variant.price * obj.quantity


class CartSerializer(serializers.ModelSerializer):
    items = CartItemSerializer(many=True, read_only=True)
    total_amount = serializers.SerializerMethodField()
    total_items = serializers.SerializerMethodField()

    class Meta:
        model = Cart
        fields = [
            'cart_id',
            'items',
            'total_items',
            'total_amount',
            'updated_at',
        ]

    def _is_item_sellable(self, item) -> bool:
        inv = getattr(item.variant, 'inventory', None)
        avail = inv.sellable_quantity if inv else 0
        return (
            bool(item.variant.is_active)
            and item.variant.product.status == Product.ProductStatus.APPROVED
            and avail >= item.quantity
        )

    def get_total_amount(self, obj):
        return sum(
            item.variant.price * item.quantity
            for item in obj.items.all()
            if self._is_item_sellable(item)
        )

    def get_total_items(self, obj):
        return sum(
            item.quantity
            for item in obj.items.all()
            if self._is_item_sellable(item)
        )


from apps.payments.models import Payment, Refund


class PaymentBriefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Payment
        fields = [
            'payment_id',
            'payment_code',
            'payment_method',
            'amount',
            'currency',
            'status',
            'provider_transaction_id',
            'paid_at',
            'created_at',
        ]


class RefundBriefSerializer(serializers.ModelSerializer):
    requested_by_email = serializers.CharField(source='requested_by.email', read_only=True, default='')

    class Meta:
        model = Refund
        fields = [
            'refund_id',
            'refund_code',
            'payment_id',
            'amount_requested',
            'amount_approved',
            'reason',
            'admin_note',
            'status',
            'requested_by_email',
            'requested_at',
            'processed_at',
        ]


class OrderItemSerializer(serializers.ModelSerializer):
    # Prefer immutable purchase-time snapshots; fall back to variant FK for legacy rows
    product_id = serializers.IntegerField(source='variant.product.product_id', read_only=True)
    product_slug = serializers.CharField(source='variant.product.slug', read_only=True)
    product_image = serializers.SerializerMethodField()
    product_name_snapshot = serializers.SerializerMethodField()
    variant_name_snapshot = serializers.SerializerMethodField()
    sku_snapshot = serializers.SerializerMethodField()
    is_reviewed = serializers.SerializerMethodField()

    class Meta:
        model = OrderItem
        fields = [
            'order_item_id',
            'order',
            'variant',
            'product_id',
            'product_slug',
            'product_image',
            'product_name_snapshot',
            'variant_name_snapshot',
            'sku_snapshot',
            'is_reviewed',
            'unit_price',
            'quantity',
            'line_total',
            'created_at',
        ]

    def get_product_image(self, obj):
        if obj.image_url_snapshot:
            return obj.image_url_snapshot
        return obj.variant.product.cover_image_url if obj.variant_id else ''

    def get_product_name_snapshot(self, obj):
        if obj.product_name_snapshot:
            return obj.product_name_snapshot
        return obj.variant.product.product_name if obj.variant_id else ''

    def get_variant_name_snapshot(self, obj):
        if obj.variant_name_snapshot:
            return obj.variant_name_snapshot
        return obj.variant.variant_name if obj.variant_id else ''

    def get_sku_snapshot(self, obj):
        if obj.sku_snapshot:
            return obj.sku_snapshot
        return obj.variant.sku if obj.variant_id else ''

    def get_is_reviewed(self, obj):
        reviewed_ids = self.context.get('reviewed_product_ids')
        if not reviewed_ids or not obj.variant_id:
            return False
        return obj.variant.product_id in reviewed_ids

    def get_customer_name(self, obj):
        if not obj.order or not obj.order.user:
            return obj.recipient_name
        full_name = (getattr(obj.order.user, 'full_name', '') or '').strip()
        return full_name if full_name else (obj.order.user.email or obj.recipient_name)


class OrderSerializer(serializers.ModelSerializer):
    recipient_email = serializers.EmailField(source='user.email', read_only=True)
    village_name = serializers.SerializerMethodField()
    village_slug = serializers.SerializerMethodField()
    artisan_name = serializers.SerializerMethodField()
    packaging_note = serializers.SerializerMethodField()
    refund = serializers.SerializerMethodField()
    refund_policy_preview = serializers.SerializerMethodField()
    items = OrderItemSerializer(many=True, read_only=True)

    class Meta:
        model = Order
        fields = [
            'order_id',
            'order_code',
            'village',
            'village_name',
            'village_slug',
            'artisan_name',
            'subtotal',
            'shipping_fee',
            'total_amount',
            'recipient_name',
            'recipient_phone',
            'recipient_email',
            'shipping_address',
            'shipping_note',
            'shipping_method',
            'packaging_note',
            'payment_method',
            'status',
            'payment_status',
            'tracking_code',
            'placed_at',
            'expires_at',
            'shipped_at',
            'delivered_at',
            'refund',
            'refund_policy_preview',
            'items',
            'created_at',
            'updated_at',
        ]

    def get_refund(self, obj):
        latest_refund = None
        for p in obj.payments.all():
            for r in p.refunds.all():
                if latest_refund is None or r.created_at > latest_refund.created_at:
                    latest_refund = r
        if not latest_refund:
            return None
        return {
            'refund_id': latest_refund.refund_id,
            'refund_code': latest_refund.refund_code,
            'status': latest_refund.status,
            'amount_requested': str(latest_refund.amount_requested),
            'amount_approved': str(latest_refund.amount_approved) if latest_refund.amount_approved is not None else None,
            'reason': latest_refund.reason,
            'bank_name': latest_refund.bank_name,
            'bank_account_number': latest_refund.bank_account_number,
            'bank_account_holder': latest_refund.bank_account_holder,
            'transfer_proof_url': latest_refund.transfer_proof_url or '',
            'admin_note': latest_refund.admin_note,
            'requested_at': latest_refund.requested_at.isoformat() if latest_refund.requested_at else None,
            'processed_at': latest_refund.processed_at.isoformat() if latest_refund.processed_at else None,
        }

    def get_refund_policy_preview(self, obj):
        from apps.payments.refund_services import calculate_order_refund_amount
        amt, pol, pct, summary = calculate_order_refund_amount(obj, obj.total_amount)
        return {
            'policy_id': pol.refund_policy_id if pol else None,
            'policy_name': pol.policy_name if pol else 'Chính sách hoàn tiền mặc định',
            'refund_percentage': float(pct),
            'estimated_refund_amount': str(amt),
            'summary': summary,
        }

    def get_village_name(self, obj):
        if obj.village_id and obj.village:
            return obj.village.village_name
        first_item = next(iter(obj.items.all()), None)
        if first_item and first_item.variant_id:
            return first_item.variant.product.village.village_name
        return 'Làng nghề LocalCraft'

    def get_village_slug(self, obj):
        if obj.village_id and obj.village:
            return obj.village.slug
        return ''

    def get_artisan_name(self, obj):
        for item in obj.items.all():
            variant = getattr(item, 'variant', None)
            product = getattr(variant, 'product', None) if variant else None
            artisan = getattr(product, 'artisan', None) if product else None
            if artisan and artisan.display_name:
                return artisan.display_name
        return ''

    def get_packaging_note(self, obj):
        v_name = self.get_village_name(obj)
        cat_name = ''
        first_item = next(iter(obj.items.all()), None)
        if first_item and first_item.variant_id:
            cat = getattr(first_item.variant.product, 'category', None)
            cat_name = cat.category_name if cat else ''
        return infer_packaging_note(v_name, cat_name)


class CreateOrderSerializer(serializers.Serializer):
    """
    Creates ONE independent Order per Craft Village represented in the checkout items.
    No parent order or child vendor_order split is created.
    """

    recipient_name = serializers.CharField(max_length=150)
    recipient_phone = serializers.CharField(max_length=20)
    shipping_address = serializers.CharField(max_length=500)
    shipping_note = serializers.CharField(required=False, allow_blank=True, default='')
    payment_method = serializers.ChoiceField(choices=['VNPAY', 'COD'], required=False, default='VNPAY')
    # Map of { "<village_id>": "STANDARD" | "EXPRESS" }
    vendor_shipping_methods = serializers.DictField(
        child=serializers.ChoiceField(choices=Order.ShippingMethod.values),
        required=False,
        default=dict,
    )
    # Optional direct Buy-Now mode (orders a single variant without touching existing cart items)
    variant_id = serializers.IntegerField(required=False, allow_null=True)
    quantity = serializers.IntegerField(required=False, min_value=1, default=1)
    # Optional selective cart checkout (orders & deletes only chosen cart_item_ids)
    cart_item_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        required=False,
        allow_empty=False,
    )

    def validate_recipient_phone(self, value):
        cleaned = re.sub(r'\s+', '', value or '')
        if not re.match(r'^[0-9+]{9,15}$', cleaned):
            raise serializers.ValidationError('Số điện thoại người nhận không hợp lệ (9–15 chữ số).')
        return cleaned

    def validate_shipping_address(self, value):
        cleaned = (value or '').strip()
        if len(cleaned) < 6:
            raise serializers.ValidationError('Vui lòng nhập địa chỉ giao hàng chi tiết hơn.')
        return cleaned

    def validate(self, attrs):
        user = self.context['request'].user
        variant_id = attrs.get('variant_id')
        cart_item_ids = attrs.get('cart_item_ids')

        if variant_id:
            qty = attrs.get('quantity', 1)
            try:
                variant = ProductVariant.objects.select_related(
                    'product__village', 'product__artisan', 'product__category', 'inventory'
                ).get(
                    pk=variant_id,
                    is_active=True,
                    product__status=Product.ProductStatus.APPROVED,
                    product__village__status='ACTIVE',
                )
            except ProductVariant.DoesNotExist:
                raise serializers.ValidationError({'variant_id': 'Biến thể sản phẩm không tồn tại hoặc không khả dụng.'})
            if variant.product.artisan_id and variant.product.artisan.verification_status != 'APPROVED':
                raise serializers.ValidationError({'variant_id': 'Nghệ nhân của sản phẩm này chưa được xác minh.'})
            inv = getattr(variant, 'inventory', None)
            if not inv or inv.sellable_quantity < qty:
                raise serializers.ValidationError(
                    f"Sản phẩm {variant.variant_name} không đủ số lượng tồn kho."
                )
            attrs['direct_item'] = (variant, qty)
            attrs['cart'] = None
            attrs['selected_cart_item_ids'] = None
            return attrs

        cart = Cart.objects.filter(user=user).prefetch_related(
            'items__variant__inventory', 'items__variant__product__village', 'items__variant__product__artisan'
        ).first()
        if not cart or not cart.items.exists():
            raise serializers.ValidationError("Giỏ hàng của bạn đang trống.")

        items_qs = cart.items.all()
        if cart_item_ids:
            items_qs = [it for it in items_qs if it.cart_item_id in set(cart_item_ids)]
            if not items_qs:
                raise serializers.ValidationError("Không tìm thấy sản phẩm đã chọn trong giỏ hàng.")

        for item in items_qs:
            prod = item.variant.product
            if (
                not item.variant.is_active
                or prod.status != Product.ProductStatus.APPROVED
                or not prod.village_id
                or prod.village.status != 'ACTIVE'
                or (prod.artisan_id and prod.artisan.verification_status != 'APPROVED')
            ):
                raise serializers.ValidationError(
                    f"Sản phẩm {prod.product_name} hiện không khả dụng."
                )
            inv = getattr(item.variant, 'inventory', None)
            if not inv or inv.sellable_quantity < item.quantity:
                raise serializers.ValidationError(
                    f"Sản phẩm {item.variant.variant_name} không đủ số lượng tồn kho."
                )

        attrs['cart'] = cart
        attrs['direct_item'] = None
        attrs['selected_cart_item_ids'] = list(set(cart_item_ids)) if cart_item_ids else None
        return attrs

    def create(self, validated_data):
        user = self.context['request'].user
        cart = validated_data.get('cart')
        direct_item = validated_data.get('direct_item')
        selected_ids = validated_data.get('selected_cart_item_ids')
        vendor_shipping_methods = validated_data.get('vendor_shipping_methods') or {}
        now = timezone.now()

        created_orders: list[Order] = []

        with transaction.atomic():
            if direct_item:
                variant_obj, direct_qty = direct_item
                line_entries = [(variant_obj, direct_qty)]
            else:
                qs = cart.items.select_related(
                    'variant__product__village',
                    'variant__product__category',
                    'variant__product__artisan',
                    'variant__inventory',
                )
                if selected_ids:
                    qs = qs.filter(cart_item_id__in=selected_ids)
                cart_items = list(qs)
                if not cart_items:
                    raise serializers.ValidationError("Giỏ hàng của bạn đang trống.")
                line_entries = [(it.variant, it.quantity) for it in cart_items]

            # Lock and re-verify inventory inside atomic transaction to prevent overselling
            variant_ids = [v.variant_id for v, _ in line_entries]
            locked_invs = {
                inv.variant_id: inv
                for inv in Inventory.objects.select_for_update().filter(variant_id__in=variant_ids)
            }

            items_by_village = {}
            for variant, qty in line_entries:
                if not variant.is_active or variant.product.status != Product.ProductStatus.APPROVED:
                    raise serializers.ValidationError(
                        f"Sản phẩm {variant.product.product_name} hiện không khả dụng."
                    )
                inv = locked_invs.get(variant.variant_id)
                if not inv or inv.sellable_quantity < qty:
                    raise serializers.ValidationError(
                        f"Sản phẩm {variant.variant_name} không đủ số lượng tồn kho."
                    )
                village = variant.product.village
                items_by_village.setdefault(village, []).append((variant, qty, inv))

            # Create ONE independent Order per Craft Village
            for village, v_entries in items_by_village.items():
                v_subtotal = sum(v.price * qty for v, qty, _ in v_entries)
                chosen_method = str(
                    vendor_shipping_methods.get(str(village.village_id))
                    or vendor_shipping_methods.get(village.village_id)
                    or Order.ShippingMethod.STANDARD
                ).upper()
                if chosen_method not in SHIPPING_FEES:
                    chosen_method = Order.ShippingMethod.STANDARD
                if chosen_method == Order.ShippingMethod.EXPRESS and village.province:
                    import unicodedata
                    def _norm_prov(s: str) -> str:
                        n = unicodedata.normalize('NFD', s or '')
                        n = ''.join(ch for ch in n if unicodedata.category(ch) != 'Mn')
                        return n.replace('đ', 'd').replace('Đ', 'd').lower().strip()
                    v_prov = _norm_prov(village.province).replace('thanh pho ', '').replace('tinh ', '').strip()
                    addr_norm = _norm_prov(validated_data.get('shipping_address', ''))
                    if v_prov and v_prov not in addr_norm:
                        raise serializers.ValidationError(
                            f"Giao hàng Hỏa tốc chỉ áp dụng trong cùng tỉnh/thành phố với {village.village_name} ({village.province})."
                        )
                v_shipping = SHIPPING_FEES[chosen_method]
                v_total = v_subtotal + v_shipping

                order_code = f"ORD-{village.village_id}-{uuid.uuid4().hex[:6].upper()}"
                pay_method = validated_data.get('payment_method', 'VNPAY')
                order = Order.objects.create(
                    order_code=order_code,
                    user=user,
                    village=village,
                    subtotal=v_subtotal,
                    shipping_fee=v_shipping,
                    total_amount=v_total,
                    recipient_name=validated_data['recipient_name'],
                    recipient_phone=validated_data['recipient_phone'],
                    shipping_address=validated_data['shipping_address'],
                    shipping_note=validated_data.get('shipping_note', ''),
                    shipping_method=chosen_method,
                    payment_method=pay_method,
                    status=Order.OrderStatus.PENDING,
                    payment_status=Order.PaymentStatus.UNPAID,
                    placed_at=now,
                    expires_at=(
                        now + timedelta(minutes=ORDER_UNPAID_TTL_MINUTES)
                        if pay_method == 'VNPAY'
                        else None
                    ),
                )

                for variant, qty, inv in v_entries:
                    OrderItem.objects.create(
                        order=order,
                        variant=variant,
                        product_name_snapshot=variant.product.product_name,
                        variant_name_snapshot=variant.variant_name,
                        sku_snapshot=variant.sku or '',
                        image_url_snapshot=variant.product.cover_image_url or '',
                        unit_price=variant.price,
                        quantity=qty,
                        line_total=variant.price * qty,
                    )
                    inv.quantity = max(0, inv.quantity - qty)
                    inv.save(update_fields=['quantity', 'updated_at'])

                created_orders.append(order)
                notify_user(
                    user,
                    notification_type='ORDER_CREATED',
                    title=f"Đã tạo đơn hàng {order.order_code}",
                    message=(
                        f"Đơn hàng tại {village.village_name} ({int(v_total):,}₫ - "
                        f"{'Thanh toán khi nhận hàng COD' if pay_method == 'COD' else 'Chờ thanh toán VNPay trong 30 phút'}) đã được ghi nhận."
                    ),
                    target_type='ORDER',
                    target_id=order.order_id,
                )
                notify_village_manager(
                    village,
                    notification_type='ORDER_CREATED',
                    title=f"Đơn hàng mới {order.order_code}",
                    message=f"Khách hàng {order.recipient_name} vừa đặt đơn {order.order_code} ({int(v_total):,}₫, {pay_method}).",
                    target_type='ORDER',
                    target_id=order.order_id,
                )
                # Auto-send HTML invoice email immediately for COD orders (VNPay sends on payment success)
                if pay_method == 'COD':
                    from apps.notifications.email_service import send_order_invoice_email
                    send_order_invoice_email(order)

            # Clear only checked-out items (never wipe unchecked items or cart during direct Buy-Now!)
            if cart is not None:
                if selected_ids:
                    cart.items.filter(cart_item_id__in=selected_ids).delete()
                else:
                    cart.items.all().delete()

        # Re-fetch with prefetched FK relations for clean zero-N+1 serialization
        created_ids = [o.order_id for o in created_orders]
        orders_map = {
            o.order_id: o
            for o in Order.objects.filter(order_id__in=created_ids).select_related(
                'user', 'village'
            ).prefetch_related(
                'items__variant__product__artisan',
                'items__variant__product__category',
                'items__variant__product__village',
                'payments__refunds',
            )
        }
        return [orders_map[oid] for oid in created_ids]


class VendorOrderSerializer(OrderSerializer):
    """
    Craft Village order serializer backed by the normalized per-village Order model.
    Exposes vendor_order_* aliases so the Craft Village Dashboard (VillageOrdersTab) works seamlessly.
    """
    vendor_order_id = serializers.IntegerField(source='order_id', read_only=True)
    vendor_order_code = serializers.CharField(source='order_code', read_only=True)
    parent_order_status = serializers.CharField(source='status', read_only=True)
    parent_payment_status = serializers.CharField(source='payment_status', read_only=True)
    discount_amount = serializers.SerializerMethodField()
    customer_name = serializers.SerializerMethodField()
    customer_email = serializers.CharField(source='user.email', read_only=True, default='')
    customer_phone = serializers.SerializerMethodField()
    items_count = serializers.SerializerMethodField()

    class Meta(OrderSerializer.Meta):
        fields = OrderSerializer.Meta.fields + [
            'vendor_order_id',
            'vendor_order_code',
            'parent_order_status',
            'parent_payment_status',
            'discount_amount',
            'customer_name',
            'customer_email',
            'customer_phone',
            'items_count',
        ]

    def get_discount_amount(self, obj):
        return '0.00'

    def get_customer_name(self, obj):
        return obj.recipient_name or (obj.user.full_name if obj.user_id and obj.user else '')

    def get_customer_phone(self, obj):
        return obj.recipient_phone or (obj.user.phone if obj.user_id and obj.user else '')

    def get_items_count(self, obj):
        return sum(item.quantity for item in obj.items.all())


class VendorOrderDetailSerializer(VendorOrderSerializer):
    payments = PaymentBriefSerializer(many=True, read_only=True)
    refunds = serializers.SerializerMethodField()

    class Meta(VendorOrderSerializer.Meta):
        fields = VendorOrderSerializer.Meta.fields + ['payments', 'refunds']

    def get_refunds(self, obj):
        all_refunds = []
        for p in obj.payments.all():
            all_refunds.extend(list(p.refunds.all()))
        all_refunds.sort(key=lambda r: r.requested_at or r.refund_id, reverse=True)
        return RefundBriefSerializer(all_refunds, many=True).data
