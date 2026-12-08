from django.db.models import Avg, F, Q
from rest_framework import generics, permissions, status
# pyrefly: ignore [missing-import]
from apps.common.responses import api_success, api_error
# pyrefly: ignore [missing-import]
from apps.common.permissions import IsVillageManager, IsCraftVillage, user_has_role
from .models import Category, Product, ProductVariant, Inventory
from .serializers import CategorySerializer, ProductSerializer, ProductDetailSerializer


class CategoryListView(generics.ListAPIView):
    """
    GET /api/v1/categories/
    """
    permission_classes = [permissions.AllowAny]
    serializer_class = CategorySerializer
    queryset = Category.objects.filter(status=Category.CategoryStatus.ACTIVE)

    def list(self, request, *args, **kwargs):
        serializer = self.get_serializer(self.get_queryset(), many=True)
        return api_success(data=serializer.data, message="Lấy danh mục thành công")


class ProductListView(generics.ListCreateAPIView):
    """
    GET /api/v1/products/ - Filter by category, search, village, artisan, min/max price.
    POST /api/v1/products/ - Create product (Village Manager for own village, or Admin).
    """
    serializer_class = ProductSerializer

    def get_permissions(self):
        if self.request.method == 'POST':
            return [permissions.IsAuthenticated(), IsCraftVillage()]
        return [permissions.AllowAny()]

    def get_queryset(self):
        qs = Product.objects.select_related('category', 'village', 'artisan').prefetch_related(
            'images',
            'variants__inventory',
        )

        user = self.request.user
        if user and user.is_authenticated and user_has_role(user, 'ADMIN'):
            pass
        elif user and user.is_authenticated and user_has_role(user, 'CRAFT_VILLAGE'):
            managed_village = getattr(user, 'managed_village', None)
            if managed_village:
                qs = qs.filter(
                    Q(status=Product.ProductStatus.APPROVED)
                    | Q(village_id=managed_village.village_id)
                )
            else:
                qs = qs.filter(status=Product.ProductStatus.APPROVED)
        else:
            qs = qs.filter(status=Product.ProductStatus.APPROVED)

        category = self.request.query_params.get('category')
        if category:
            qs = qs.filter(
                Q(category__slug=category) | Q(category__category_name__icontains=category)
            )

        search = self.request.query_params.get('search')
        if search:
            qs = qs.filter(
                Q(product_name__icontains=search)
                | Q(description__icontains=search)
                | Q(village__village_name__icontains=search)
                | Q(village__province__icontains=search)
                | Q(artisan__display_name__icontains=search)
                | Q(category__category_name__icontains=search)
            )

        province = self.request.query_params.get('province')
        if province:
            qs = qs.filter(village__province__icontains=province)

        artisan_id = self.request.query_params.get('artisan_id')
        if artisan_id and str(artisan_id).isdigit():
            qs = qs.filter(artisan_id=int(artisan_id))

        village_id = self.request.query_params.get('village_id')
        if village_id and str(village_id).isdigit():
            qs = qs.filter(village_id=int(village_id))

        min_price = self.request.query_params.get('min_price')
        if min_price:
            try:
                val = float(min_price)
                qs = qs.filter(
                    Q(base_price__gte=val)
                    | Q(variants__is_active=True, variants__price__gte=val)
                ).distinct()
            except (TypeError, ValueError):
                pass

        max_price = self.request.query_params.get('max_price')
        if max_price:
            try:
                val = float(max_price)
                qs = qs.filter(
                    Q(base_price__lte=val)
                    | Q(variants__is_active=True, variants__price__lte=val)
                ).distinct()
            except (TypeError, ValueError):
                pass

        in_stock = self.request.query_params.get('in_stock')
        if in_stock and in_stock.lower() in ('true', '1', 'yes'):
            qs = qs.filter(
                variants__is_active=True,
                variants__inventory__quantity__gt=F('variants__inventory__reserved_quantity'),
            ).distinct()

        unique_only = self.request.query_params.get('unique_only')
        if unique_only and unique_only.lower() in ('true', '1', 'yes'):
            qs = qs.filter(
                artisan__isnull=False,
            ).filter(
                Q(product_name__icontains='độc bản')
                | Q(description__icontains='độc bản')
                | Q(product_name__icontains='vuốt tay')
                | Q(product_name__icontains='vẽ tay')
                | Q(product_name__icontains='dệt tay')
                | Q(variants__is_active=True, variants__inventory__quantity__lte=25, variants__inventory__quantity__gt=0)
            ).distinct()

        sort_by = self.request.query_params.get('sort', '-created_at')
        if sort_by == '-rating':
            qs = qs.annotate(
                avg_review_rating=Avg('reviews__rating', filter=Q(reviews__status='VISIBLE'))
            ).order_by('-avg_review_rating', '-created_at')
        elif sort_by in ['base_price', '-base_price', 'created_at', '-created_at', 'product_name']:
            qs = qs.order_by(sort_by)

        return qs

    def list(self, request, *args, **kwargs):
        from apps.orders.views import expire_unpaid_orders
        expire_unpaid_orders()
        serializer = self.get_serializer(self.get_queryset(), many=True)
        return api_success(data=serializer.data, message="Lấy danh sách sản phẩm thành công")

    def create(self, request, *args, **kwargs):
        user = request.user
        data = request.data.copy()

        # Enforce village ownership & moderation: village managers cannot self-approve products
        if not user_has_role(user, 'ADMIN'):
            if not hasattr(user, 'managed_village') or not user.managed_village:
                return api_error(message="Tài khoản chưa quản lý làng nghề nào.", status_code=403)
            data['village'] = user.managed_village.village_id
            data['status'] = Product.ProductStatus.PENDING

        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        product = serializer.save()

        # Auto-create default variant & inventory if none exists
        if not product.variants.exists():
            variant = ProductVariant.objects.create(
                product=product,
                sku=f"SKU-{product.product_id}-DEF",
                variant_name="Tiêu chuẩn",
                price=product.base_price,
                is_active=True,
            )
            Inventory.objects.create(variant=variant, quantity=100, reserved_quantity=0)

        return api_success(
            data=serializer.data,
            message="Tạo sản phẩm thành công!",
            status_code=status.HTTP_201_CREATED
        )


class ProductDetailView(generics.RetrieveUpdateDestroyAPIView):
    """
    GET /api/v1/products/<id>/
    PUT/PATCH /api/v1/products/<id>/ - Update product (Village Manager or Admin)
    DELETE /api/v1/products/<id>/ - Delete product (Village Manager or Admin)
    """
    serializer_class = ProductDetailSerializer
    def get_queryset(self):
        qs = Product.objects.select_related(
            'category',
            'village',
            'village__detail',
            'artisan',
            'detail',
        ).prefetch_related('images', 'variants__inventory')
        if self.request.method not in permissions.SAFE_METHODS:
            return qs
        user = self.request.user
        if user and user.is_authenticated and user_has_role(user, 'ADMIN'):
            return qs
        if user and user.is_authenticated and user_has_role(user, 'CRAFT_VILLAGE'):
            managed_village = getattr(user, 'managed_village', None)
            if managed_village:
                return qs.filter(
                    Q(status=Product.ProductStatus.APPROVED)
                    | Q(village_id=managed_village.village_id)
                )
        return qs.filter(status=Product.ProductStatus.APPROVED)

    def get_permissions(self):
        if self.request.method in permissions.SAFE_METHODS:
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated(), IsVillageManager()]

    def retrieve(self, request, *args, **kwargs):
        from apps.orders.views import expire_unpaid_orders
        expire_unpaid_orders()
        instance = self.get_object()
        serializer = self.get_serializer(instance)
        return api_success(data=serializer.data, message="Lấy chi tiết sản phẩm thành công")

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        self.check_object_permissions(request, instance)

        # Prevent changing village or self-approving status for village managers
        data = request.data.copy()
        if not user_has_role(request.user, 'ADMIN'):
            if 'village' in data:
                data['village'] = instance.village_id
            if 'status' in data and str(data.get('status')).upper() == Product.ProductStatus.APPROVED:
                data['status'] = instance.status

        serializer = ProductSerializer(instance, data=data, partial=partial)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        return api_success(data=serializer.data, message="Cập nhật sản phẩm thành công!")

    def destroy(self, request, *args, **kwargs):
        from django.db.models.deletion import ProtectedError
        instance = self.get_object()
        self.check_object_permissions(request, instance)
        try:
            self.perform_destroy(instance)
            return api_success(data=None, message="Xóa sản phẩm thành công!")
        except ProtectedError:
            instance.status = Product.ProductStatus.ARCHIVED
            instance.save(update_fields=['status', 'updated_at'])
            instance.variants.update(is_active=False)
            return api_success(
                data=None,
                message="Sản phẩm đã có đơn hàng lịch sử nên đã được lưu trữ (ngừng bán) an toàn.",
            )
