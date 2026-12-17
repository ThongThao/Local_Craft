"""
Admin Handicraft Products Moderation & Supervision API Views.
Strictly restricted to authenticated users with the ADMIN role.
Policy:
  - Craft Villages create/submit handicraft products (DRAFT -> PENDING).
  - Administrators inspect full product details (images, description, variants, inventory,
    village & artisan info), APPROVE pending/rejected products for public display,
    REJECT with a mandatory moderation_note, or HIDE / UNHIDE live products.
"""

from decimal import Decimal

from django.db.models import Avg, Count, Q, Sum
from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

# pyrefly: ignore [missing-import]
from apps.common.permissions import IsAdmin
# pyrefly: ignore [missing-import]
from apps.common.responses import api_error, api_success
# pyrefly: ignore [missing-import]
from apps.notifications.services import VillageNotificationService
# pyrefly: ignore [missing-import]
from apps.orders.models import Order, OrderItem
# pyrefly: ignore [missing-import]
from apps.products.models import Category, Product
# pyrefly: ignore [missing-import]
from apps.reviews.models import Review
# pyrefly: ignore [missing-import]
from apps.villages.models import CraftVillage


def _serialize_admin_product(
    product: Product,
    sold_map: dict,
    rating_map: dict,
    include_detail: bool = False,
) -> dict:
    variants = list(product.variants.all())
    images = sorted(list(product.images.all()), key=lambda img: (img.display_order, img.product_image_id))

    prices = [float(v.price) for v in variants if v.price is not None]
    min_price = min(prices) if prices else float(product.base_price or 0)
    max_price = max(prices) if prices else float(product.base_price or 0)

    total_stock = 0
    total_available = 0
    for v in variants:
        inv = getattr(v, 'inventory', None)
        if inv:
            stock = int(inv.quantity or 0)
            reserved = int(inv.reserved_quantity or 0)
            total_stock += stock
            total_available += max(0, stock - reserved)

    rating_info = rating_map.get(product.product_id, {})

    data = {
        'product_id': product.product_id,
        'product_name': product.product_name,
        'slug': product.slug,
        'base_price': float(product.base_price or 0),
        'min_price': min_price,
        'max_price': max_price,
        'cover_image_url': product.cover_image_url or (images[0].image_url if images else None),
        'status': product.status,
        'moderation_note': product.moderation_note or '',
        'published_at': product.published_at.isoformat() if product.published_at else None,
        'created_at': product.created_at.isoformat() if product.created_at else None,
        'updated_at': product.updated_at.isoformat() if product.updated_at else None,
        'village_id': product.village_id,
        'village_name': product.village.village_name if product.village else '',
        'village_slug': product.village.slug if product.village else '',
        'village_status': product.village.status if product.village else '',
        'village_province': product.village.province if product.village else '',
        'artisan_id': product.artisan_id,
        'artisan_name': product.artisan.display_name if product.artisan else '',
        'category_id': product.category_id,
        'category_name': product.category.category_name if product.category else '',
        'variants_count': len(variants),
        'active_variants_count': sum(1 for v in variants if v.is_active),
        'total_stock': total_stock,
        'total_available': total_available,
        'images_count': len(images),
        'sold_count': int(sold_map.get(product.product_id, 0)),
        'average_rating': round(float(rating_info.get('avg') or 0), 1),
        'reviews_count': int(rating_info.get('count') or 0),
    }

    if include_detail:
        detail = getattr(product, 'detail', None)
        data['description'] = product.description or ''
        data['artisan_avatar_url'] = (
            product.artisan.avatar_url if product.artisan and product.artisan.avatar_url else None
        )
        data['artisan_verification_status'] = (
            product.artisan.verification_status if product.artisan else None
        )
        data['artisan_bio'] = (product.artisan.bio or '') if product.artisan else ''
        data['artisan_experience_years'] = (
            int(product.artisan.experience_years or 0) if product.artisan else 0
        )
        data['detail'] = {
            'heritage_code': getattr(detail, 'heritage_code', None) or '',
            'craft_subtitle': getattr(detail, 'craft_subtitle', None) or '',
            'compare_at_price': (
                float(detail.compare_at_price)
                if detail and detail.compare_at_price is not None
                else None
            ),
            'gift_packaging_note': getattr(detail, 'gift_packaging_note', None) or '',
            'artisan_craft_note': getattr(detail, 'artisan_craft_note', None) or '',
            'shipping_note': getattr(detail, 'shipping_note', None) or '',
            'specifications': list(getattr(detail, 'specifications', None) or []),
            'crafting_steps': list(getattr(detail, 'crafting_steps', None) or []),
            'care_guides': list(getattr(detail, 'care_guides', None) or []),
            'heritage_metrics': list(getattr(detail, 'heritage_metrics', None) or []),
        }
        data['images'] = [
            {
                'product_image_id': img.product_image_id,
                'image_url': img.image_url,
                'sort_order': img.display_order,
            }
            for img in images
        ]
        data['variants'] = [
            {
                'variant_id': v.variant_id,
                'sku': v.sku,
                'variant_name': v.variant_name,
                'color': v.color or '',
                'size': v.size or '',
                'price': float(v.price or 0),
                'weight_gram': v.weight_gram,
                'is_active': bool(v.is_active),
                'attributes': v.attributes or {},
                'stock_quantity': int(getattr(getattr(v, 'inventory', None), 'quantity', 0) or 0),
                'reserved_quantity': int(getattr(getattr(v, 'inventory', None), 'reserved_quantity', 0) or 0),
                'available_quantity': max(
                    0,
                    int(getattr(getattr(v, 'inventory', None), 'quantity', 0) or 0)
                    - int(getattr(getattr(v, 'inventory', None), 'reserved_quantity', 0) or 0),
                ),
            }
            for v in variants
        ]

        # Recent orders containing this product + total product revenue
        order_items = list(
            OrderItem.objects.select_related('order', 'order__user', 'variant')
            .filter(variant__product_id=product.product_id)
            .order_by('-order__created_at')[:10]
        )
        rev_agg = (
            OrderItem.objects.filter(variant__product_id=product.product_id)
            .exclude(order__status=Order.OrderStatus.CANCELLED)
            .aggregate(total=Sum('line_total'))['total']
            or Decimal('0')
        )
        data['revenue_total'] = float(rev_agg)
        data['recent_orders'] = [
            {
                'order_id': oi.order_id,
                'order_code': oi.order.order_code if oi.order else f'ORD-{oi.order_id}',
                'customer_name': (
                    (oi.order.recipient_name or (oi.order.user.full_name if oi.order.user else ''))
                    if oi.order
                    else ''
                ),
                'variant_name': oi.variant_name_snapshot or (oi.variant.variant_name if oi.variant else ''),
                'quantity': int(oi.quantity or 0),
                'line_total': float(oi.line_total or 0),
                'order_status': oi.order.status if oi.order else '',
                'payment_status': oi.order.payment_status if oi.order else '',
                'created_at': oi.order.created_at.isoformat() if oi.order and oi.order.created_at else None,
            }
            for oi in order_items
        ]

        recent_reviews = list(
            Review.objects.select_related('user')
            .filter(product_id=product.product_id)
            .order_by('-created_at')[:8]
        )
        data['recent_reviews'] = [
            {
                'review_id': rv.review_id,
                'user_name': rv.user.full_name if rv.user else 'Du khách',
                'rating': int(rv.rating or 0),
                'title': rv.title or '',
                'content': rv.content or '',
                'status': rv.status,
                'reply_content': rv.reply_content or '',
                'created_at': rv.created_at.isoformat() if rv.created_at else None,
            }
            for rv in recent_reviews
        ]

    return data


def _build_sold_and_rating_maps(product_ids: list) -> tuple[dict, dict]:
    if not product_ids:
        return {}, {}

    sold_rows = (
        OrderItem.objects.filter(
            variant__product_id__in=product_ids,
        )
        .exclude(order__status=Order.OrderStatus.CANCELLED)
        .values('variant__product_id')
        .annotate(total_qty=Sum('quantity'))
    )
    sold_map = {row['variant__product_id']: int(row['total_qty'] or 0) for row in sold_rows}

    rating_rows = (
        Review.objects.filter(
            product_id__in=product_ids,
            status=Review.ReviewStatus.VISIBLE,
        )
        .values('product_id')
        .annotate(avg=Avg('rating'), cnt=Count('review_id'))
    )
    rating_map = {
        row['product_id']: {'avg': float(row['avg'] or 0), 'count': int(row['cnt'] or 0)}
        for row in rating_rows
    }
    return sold_map, rating_map


class AdminProductListView(APIView):
    """
    GET /api/v1/admin/products/
    List all handicraft products for Admin moderation and catalog supervision.
    """

    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        all_qs = Product.objects.all()
        summary = {
            'total': all_qs.count(),
            'pending': all_qs.filter(status=Product.ProductStatus.PENDING).count(),
            'approved': all_qs.filter(status=Product.ProductStatus.APPROVED).count(),
            'rejected': all_qs.filter(status=Product.ProductStatus.REJECTED).count(),
            'hidden': all_qs.filter(status=Product.ProductStatus.HIDDEN).count(),
            'draft': all_qs.filter(status=Product.ProductStatus.DRAFT).count(),
        }

        qs = (
            Product.objects.select_related('village', 'artisan', 'category')
            .prefetch_related('images', 'variants__inventory')
        )

        status_param = (request.query_params.get('status') or 'ALL').strip().upper()
        if status_param == 'QUEUE':
            qs = qs.filter(status__in=[Product.ProductStatus.PENDING, Product.ProductStatus.REJECTED])
        elif status_param == 'LIVE':
            qs = qs.filter(status__in=[Product.ProductStatus.APPROVED, Product.ProductStatus.HIDDEN])
        elif status_param in Product.ProductStatus.values:
            qs = qs.filter(status=status_param)

        village_id = (request.query_params.get('village_id') or '').strip()
        if village_id and village_id != 'ALL' and village_id.isdigit():
            qs = qs.filter(village_id=int(village_id))

        category_id = (request.query_params.get('category_id') or '').strip()
        if category_id and category_id != 'ALL' and category_id.isdigit():
            qs = qs.filter(category_id=int(category_id))

        search = (request.query_params.get('search') or '').strip()
        if search:
            qs = qs.filter(
                Q(product_name__icontains=search)
                | Q(slug__icontains=search)
                | Q(description__icontains=search)
                | Q(village__village_name__icontains=search)
                | Q(artisan__display_name__icontains=search)
                | Q(category__category_name__icontains=search)
            )

        ordering = (request.query_params.get('ordering') or 'newest').strip().lower()
        if ordering == 'oldest':
            qs = qs.order_by('created_at')
        elif ordering == 'price_asc':
            qs = qs.order_by('base_price', '-created_at')
        elif ordering == 'price_desc':
            qs = qs.order_by('-base_price', '-created_at')
        elif ordering == 'name_asc':
            qs = qs.order_by('product_name')
        else:
            qs = qs.order_by('-created_at')

        products = list(qs)
        product_ids = [p.product_id for p in products]
        sold_map, rating_map = _build_sold_and_rating_maps(product_ids)

        serialized = [
            _serialize_admin_product(p, sold_map, rating_map, include_detail=False)
            for p in products
        ]

        villages = list(
            CraftVillage.objects.filter(products__isnull=False)
            .distinct()
            .order_by('village_name')
            .values('village_id', 'village_name')
        )
        categories = list(
            Category.objects.filter(status=Category.CategoryStatus.ACTIVE)
            .order_by('category_name')
            .values('category_id', 'category_name')
        )

        return api_success(
            data={
                'summary': summary,
                'villages': villages,
                'categories': categories,
                'products': serialized,
            },
            message='Lấy danh sách kiểm duyệt sản phẩm thành công.',
        )


class AdminProductDetailModerationView(APIView):
    """
    GET   /api/v1/admin/products/<product_id>/ - Full product details for inspection
    PATCH /api/v1/admin/products/<product_id>/ - Explicit moderation action:
      action: APPROVE | REJECT | HIDE | UNHIDE
      moderation_note: required when REJECT (min 5 chars), optional otherwise
    """

    permission_classes = [IsAuthenticated, IsAdmin]

    def _get_product(self, product_id: int):
        return (
            Product.objects.select_related('village', 'artisan', 'category', 'detail')
            .prefetch_related('images', 'variants__inventory')
            .filter(product_id=product_id)
            .first()
        )

    def get(self, request, product_id: int):
        product = self._get_product(product_id)
        if not product:
            return api_error(message='Không tìm thấy sản phẩm.', status_code=404)

        sold_map, rating_map = _build_sold_and_rating_maps([product.product_id])
        return api_success(
            data=_serialize_admin_product(product, sold_map, rating_map, include_detail=True),
            message='Lấy chi tiết sản phẩm thành công.',
        )

    def patch(self, request, product_id: int):
        product = self._get_product(product_id)
        if not product:
            return api_error(message='Không tìm thấy sản phẩm.', status_code=404)

        action = str(request.data.get('action') or '').strip().upper()
        note = str(request.data.get('moderation_note') or '').strip()

        if action not in ('APPROVE', 'REJECT', 'HIDE', 'UNHIDE'):
            return api_error(
                message='Hành động kiểm duyệt không hợp lệ. Chỉ chấp nhận: APPROVE, REJECT, HIDE, UNHIDE.',
                status_code=400,
            )

        current_status = product.status

        if action == 'APPROVE':
            if current_status not in (Product.ProductStatus.PENDING, Product.ProductStatus.REJECTED):
                return api_error(
                    message=f'Chỉ có thể phê duyệt sản phẩm đang Chờ duyệt hoặc Đã từ chối (hiện tại: {current_status}).',
                    status_code=400,
                )
            if product.village and product.village.status != CraftVillage.VillageStatus.ACTIVE:
                return api_error(
                    message='Không thể duyệt hiển thị công khai vì Làng nghề sở hữu chưa ở trạng thái Hoạt động (ACTIVE).',
                    status_code=400,
                )
            product.status = Product.ProductStatus.APPROVED
            product.published_at = product.published_at or timezone.now()
            product.moderation_note = note or ''
            product.save(update_fields=['status', 'published_at', 'moderation_note', 'updated_at'])

            try:
                VillageNotificationService.notify_product_status(
                    product.village, product, is_approved=True
                )
            except Exception:
                pass
            success_msg = f'Đã phê duyệt và hiển thị công khai sản phẩm "{product.product_name}".'

        elif action == 'REJECT':
            if current_status not in (Product.ProductStatus.PENDING, Product.ProductStatus.APPROVED):
                return api_error(
                    message=f'Chỉ có thể từ chối sản phẩm đang Chờ duyệt hoặc Đã duyệt (hiện tại: {current_status}).',
                    status_code=400,
                )
            if len(note) < 5:
                return api_error(
                    message='Vui lòng nhập lý do từ chối cụ thể (tối thiểu 5 ký tự) để làng nghề chỉnh sửa.',
                    status_code=400,
                )
            product.status = Product.ProductStatus.REJECTED
            product.moderation_note = note
            product.save(update_fields=['status', 'moderation_note', 'updated_at'])

            try:
                VillageNotificationService.notify_product_status(
                    product.village, product, is_approved=False, reason=note
                )
            except Exception:
                pass
            success_msg = f'Đã từ chối sản phẩm "{product.product_name}" và gửi ghi chú cho làng nghề.'

        elif action == 'HIDE':
            if current_status != Product.ProductStatus.APPROVED:
                return api_error(
                    message='Chỉ có thể tạm ẩn sản phẩm đang hiển thị công khai (APPROVED).',
                    status_code=400,
                )
            product.status = Product.ProductStatus.HIDDEN
            if note:
                product.moderation_note = note
            product.save(update_fields=['status', 'moderation_note', 'updated_at'])
            if product.village and product.village.manager_user_id:
                try:
                    from apps.notifications.services import notify_user
                    notify_user(
                        product.village.manager_user,
                        notification_type='PRODUCT_HIDDEN',
                        title=f'Sản phẩm "{product.product_name}" đã bị tạm ẩn',
                        message=(
                            f'Quản trị viên đã tạm ẩn sản phẩm "{product.product_name}" khỏi danh mục công khai.'
                            + (f' Ghi chú: {note}' if note else '')
                        ),
                        target_type='PRODUCT',
                        target_id=product.product_id,
                    )
                except Exception:
                    pass
            success_msg = f'Đã tạm ẩn sản phẩm "{product.product_name}" khỏi danh mục công khai.'

        else:  # UNHIDE
            if current_status != Product.ProductStatus.HIDDEN:
                return api_error(
                    message='Chỉ có thể khôi phục hiển thị cho sản phẩm đang bị tạm ẩn (HIDDEN).',
                    status_code=400,
                )
            if product.village and product.village.status != CraftVillage.VillageStatus.ACTIVE:
                return api_error(
                    message='Không thể khôi phục hiển thị vì Làng nghề sở hữu chưa ở trạng thái Hoạt động (ACTIVE).',
                    status_code=400,
                )
            product.status = Product.ProductStatus.APPROVED
            product.published_at = product.published_at or timezone.now()
            if note:
                product.moderation_note = note
            product.save(update_fields=['status', 'published_at', 'moderation_note', 'updated_at'])
            if product.village and product.village.manager_user_id:
                try:
                    from apps.notifications.services import notify_user
                    notify_user(
                        product.village.manager_user,
                        notification_type='PRODUCT_UNHIDDEN',
                        title=f'Sản phẩm "{product.product_name}" đã được khôi phục hiển thị',
                        message=(
                            f'Quản trị viên đã mở lại hiển thị công khai cho sản phẩm "{product.product_name}".'
                            + (f' Ghi chú: {note}' if note else '')
                        ),
                        target_type='PRODUCT',
                        target_id=product.product_id,
                    )
                except Exception:
                    pass
            success_msg = f'Đã khôi phục hiển thị công khai sản phẩm "{product.product_name}".'

        sold_map, rating_map = _build_sold_and_rating_maps([product.product_id])
        return api_success(
            data=_serialize_admin_product(product, sold_map, rating_map, include_detail=True),
            message=success_msg,
        )
