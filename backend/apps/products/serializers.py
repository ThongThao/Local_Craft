import uuid
from django.db.models import Avg
from django.utils.text import slugify
from rest_framework import serializers
from .models import Category, Product, ProductDetail, ProductImage, ProductVariant, Inventory


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = [
            'category_id',
            'parent_category',
            'category_name',
            'slug',
            'description',
            'status',
            'created_at',
        ]


class ProductImageSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductImage
        fields = [
            'product_image_id',
            'image_url',
            'alt_text',
            'display_order',
            'is_primary',
        ]


class ProductVariantSerializer(serializers.ModelSerializer):
    product_id = serializers.IntegerField(source='product.product_id', read_only=True)
    product_name = serializers.CharField(source='product.product_name', read_only=True)
    quantity = serializers.SerializerMethodField()
    reserved_quantity = serializers.SerializerMethodField()
    sellable_quantity = serializers.SerializerMethodField()

    class Meta:
        model = ProductVariant
        fields = [
            'variant_id',
            'product_id',
            'product_name',
            'sku',
            'variant_name',
            'color',
            'size',
            'attributes',
            'price',
            'weight_gram',
            'is_active',
            'quantity',
            'reserved_quantity',
            'sellable_quantity',
            'created_at',
            'updated_at',
        ]

    def get_quantity(self, obj):
        return getattr(obj, 'inventory', None).quantity if hasattr(obj, 'inventory') and obj.inventory else 0

    def get_reserved_quantity(self, obj):
        return getattr(obj, 'inventory', None).reserved_quantity if hasattr(obj, 'inventory') and obj.inventory else 0

    def get_sellable_quantity(self, obj):
        if hasattr(obj, 'inventory') and obj.inventory:
            return obj.inventory.sellable_quantity
        return 0


class ProductVariantCreateUpdateSerializer(serializers.ModelSerializer):
    initial_quantity = serializers.IntegerField(write_only=True, required=False, default=0, min_value=0)

    class Meta:
        model = ProductVariant
        fields = [
            'sku',
            'variant_name',
            'color',
            'size',
            'attributes',
            'price',
            'weight_gram',
            'is_active',
            'initial_quantity',
        ]
        extra_kwargs = {
            'sku': {
                'error_messages': {
                    'unique': 'Mã SKU này đã tồn tại trong hệ thống. Vui lòng chọn mã SKU khác.'
                }
            }
        }

    def validate_variant_name(self, value):
        val = value.strip()
        if not val:
            raise serializers.ValidationError("Tên biến thể không được để trống.")
        return val

    def validate_sku(self, value):
        val = value.strip().upper()
        if not val:
            raise serializers.ValidationError("Mã SKU không được để trống.")
        instance = getattr(self, 'instance', None)
        qs = ProductVariant.objects.filter(sku=val)
        if instance:
            qs = qs.exclude(pk=instance.pk)
        if qs.exists():
            raise serializers.ValidationError("Mã SKU này đã tồn tại trong hệ thống. Vui lòng chọn mã SKU khác.")
        return val

    def validate_price(self, value):
        if value < 0:
            raise serializers.ValidationError("Giá bán của biến thể phải lớn hơn hoặc bằng 0.")
        return value

    def validate_weight_gram(self, value):
        if value is not None and value <= 0:
            raise serializers.ValidationError("Khối lượng (gram) nếu nhập phải lớn hơn 0.")
        return value


class ProductSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.category_name', read_only=True)
    category_slug = serializers.CharField(source='category.slug', read_only=True)
    village_name = serializers.CharField(source='village.village_name', read_only=True)
    village_slug = serializers.CharField(source='village.slug', read_only=True)
    village_province = serializers.CharField(source='village.province', read_only=True)
    artisan_name = serializers.SerializerMethodField()
    average_rating = serializers.SerializerMethodField()
    review_count = serializers.SerializerMethodField()
    total_stock = serializers.SerializerMethodField()
    in_stock = serializers.SerializerMethodField()
    is_unique_piece = serializers.SerializerMethodField()
    craft_badge = serializers.SerializerMethodField()
    artisan_avatar_url = serializers.SerializerMethodField()
    images = ProductImageSerializer(many=True, read_only=True)
    business_state = serializers.SerializerMethodField()

    class Meta:
        model = Product
        fields = [
            'product_id',
            'village',
            'village_name',
            'village_slug',
            'village_province',
            'artisan',
            'artisan_name',
            'artisan_avatar_url',
            'category',
            'category_name',
            'category_slug',
            'product_name',
            'slug',
            'description',
            'base_price',
            'cover_image_url',
            'status',
            'average_rating',
            'review_count',
            'total_stock',
            'in_stock',
            'is_unique_piece',
            'craft_badge',
            'business_state',
            'moderation_note',
            'images',
            'published_at',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['created_at', 'updated_at', 'business_state', 'moderation_note', 'published_at']
        extra_kwargs = {
            'slug': {'required': False, 'allow_blank': True},
        }

    def get_artisan_name(self, obj):
        return obj.artisan.display_name if obj.artisan else ''

    def get_average_rating(self, obj):
        agg = obj.reviews.filter(status='VISIBLE').aggregate(avg=Avg('rating'))
        return round(float(agg['avg']), 2) if agg['avg'] is not None else None

    def get_review_count(self, obj):
        return obj.reviews.filter(status='VISIBLE').count()

    def get_total_stock(self, obj):
        total = 0
        for variant in obj.variants.all():
            if not variant.is_active:
                continue
            inv = getattr(variant, 'inventory', None)
            if inv is not None:
                total += inv.sellable_quantity
        return total

    def get_in_stock(self, obj):
        return self.get_total_stock(obj) > 0

    def get_is_unique_piece(self, obj):
        text = f'{obj.product_name} {obj.description}'.lower()
        unique_keywords = ('độc bản', 'vuốt tay', 'vẽ tay', 'dệt tay', 'sơn mài', 'cẩn', 'thủ công')
        has_keyword = any(kw in text for kw in unique_keywords)
        stock = self.get_total_stock(obj)
        return bool(obj.artisan_id and (has_keyword or (0 < stock <= 25)))

    def get_craft_badge(self, obj):
        cat_name = (obj.category.category_name if obj.category else '').lower()
        text = f'{obj.product_name} {obj.description}'.lower()
        if 'độc bản' in text or (obj.artisan_id and 0 < self.get_total_stock(obj) <= 12):
            return {'label': 'Độc bản', 'tone': 'terracotta'}
        if 'trầm' in text or 'hương' in cat_name or 'thảo mộc' in text:
            return {'label': 'Mộc thảo tự nhiên', 'tone': 'sage'}
        if 'lụa' in cat_name or 'tơ tằm' in text or 'tự nhiên' in text:
            return {'label': 'Thuần tự nhiên 100%', 'tone': 'moss'}
        if obj.artisan_id and getattr(obj.artisan, 'experience_years', 0) >= 20:
            return {'label': 'Nghệ nhân ưu tú', 'tone': 'coral'}
        return {'label': 'Thủ công truyền thống', 'tone': 'parchment'}
    def get_artisan_avatar_url(self, obj):
        return obj.artisan.avatar_url if obj.artisan else None

    def get_business_state(self, obj):
        """
        Derived business status based on:
        - Product.status
        - Artisan verification_status (must be APPROVED)
        - Active variants
        - Sellable inventory (quantity - reserved_quantity > 0)
        """
        if obj.status == Product.ProductStatus.HIDDEN:
            return 'HIDDEN'
        if obj.village and obj.village.status != 'ACTIVE':
            return 'NOT_READY'
        if obj.status != Product.ProductStatus.APPROVED:
            return 'NOT_READY'
        if obj.artisan and obj.artisan.verification_status != 'APPROVED':
            return 'NOT_READY'

        # Check active variants
        variants = [v for v in obj.variants.all() if v.is_active]
        if not variants:
            return 'NOT_READY'

        total_sellable = 0
        has_inventory = False
        for v in variants:
            inv = getattr(v, 'inventory', None)
            if inv:
                has_inventory = True
                sellable = max(0, inv.quantity - inv.reserved_quantity)
                total_sellable += sellable

        if not has_inventory:
            return 'NOT_READY'

        return 'SELLING' if total_sellable > 0 else 'OUT_OF_STOCK'

    def validate(self, attrs):
        if not self.instance and not (attrs.get('slug') or '').strip():
            raw_name = (attrs.get('product_name') or 'san-pham').replace('đ', 'd').replace('Đ', 'D')
            base_slug = slugify(raw_name)[:190] or 'san-pham'
            candidate = base_slug
            if Product.objects.filter(slug=candidate).exists():
                candidate = f"{base_slug}-{uuid.uuid4().hex[:6]}"
            attrs['slug'] = candidate
        village = attrs.get('village') or (self.instance.village if self.instance else None)
        artisan = attrs.get('artisan') or (self.instance.artisan if self.instance else None)
        if artisan and village and artisan.village_id != village.village_id:
            raise serializers.ValidationError({
                'artisan': 'Nghệ nhân được chỉ định phải thuộc về làng nghề này.'
            })
        product_status = attrs.get('status') or (self.instance.status if self.instance else None)
        if artisan and product_status == 'APPROVED' and artisan.verification_status != 'APPROVED':
            raise serializers.ValidationError({
                'artisan': 'Chỉ nghệ nhân có hồ sơ đã được duyệt (APPROVED) mới được phép gắn với sản phẩm công khai.'
            })
        return attrs


class ProductDetailInfoSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductDetail
        fields = [
            'detail_id',
            'heritage_code',
            'craft_subtitle',
            'compare_at_price',
            'gift_packaging_note',
            'artisan_craft_note',
            'shipping_note',
            'variant_option_label',
            'specs_tab_label',
            'process_tab_label',
            'care_tab_label',
            'specifications',
            'crafting_steps',
            'care_guides',
            'heritage_metrics',
        ]


class ProductDetailSerializer(ProductSerializer):
    variants = serializers.SerializerMethodField()
    detail = serializers.SerializerMethodField()
    village_info = serializers.SerializerMethodField()
    artisan_info = serializers.SerializerMethodField()
    related_products = serializers.SerializerMethodField()
    refund_policy = serializers.SerializerMethodField()

    class Meta(ProductSerializer.Meta):
        fields = ProductSerializer.Meta.fields + [
            'variants',
            'detail',
            'village_info',
            'artisan_info',
            'related_products',
            'refund_policy',
        ]

    def get_variants(self, obj):
        request = self.context.get('request')
        user = getattr(request, 'user', None) if request else None
        include_inactive = False
        if user and user.is_authenticated:
            from apps.common.permissions import user_has_role
            if user_has_role(user, 'ADMIN'):
                include_inactive = True
            elif user_has_role(user, 'CRAFT_VILLAGE'):
                managed = getattr(user, 'managed_village', None)
                if managed and managed.village_id == obj.village_id:
                    include_inactive = True
        qs = obj.variants.all() if include_inactive else obj.variants.filter(is_active=True)
        return ProductVariantSerializer(qs, many=True).data

    def get_detail(self, obj):
        detail = getattr(obj, 'detail', None)
        if detail is None:
            return None
        return ProductDetailInfoSerializer(detail).data

    def get_refund_policy(self, obj):
        from apps.payments.refund_services import get_product_refund_policy_summary
        return get_product_refund_policy_summary(obj, village_id=obj.village_id)

    def get_village_info(self, obj):
        v = obj.village
        if not v:
            return None
        v_detail = getattr(v, 'detail', None)
        return {
            'village_id': v.village_id,
            'village_name': v.village_name,
            'slug': v.slug,
            'province': v.province,
            'district': v.district,
            'address': v.address,
            'description': v.description,
            'cover_image_url': v.cover_image_url,
            'about_headline': getattr(v_detail, 'about_headline', None),
            'heritage_badge': getattr(v_detail, 'heritage_badge', None),
            'founded_era': getattr(v_detail, 'founded_era', None),
        }

    def get_artisan_info(self, obj):
        a = obj.artisan
        if not a:
            return None
        return {
            'artisan_id': a.artisan_id,
            'display_name': a.display_name,
            'avatar_url': a.avatar_url,
            'bio': a.bio,
            'experience_years': a.experience_years,
            'verification_status': a.verification_status,
            'village_name': obj.village.village_name if obj.village else '',
            'product_count': a.products.filter(status=Product.ProductStatus.APPROVED).count(),
            'workshop_count': a.workshops.filter(status='APPROVED').count(),
        }

    def get_related_products(self, obj):
        base_qs = (
            Product.objects.filter(status=Product.ProductStatus.APPROVED)
            .exclude(product_id=obj.product_id)
            .select_related('category', 'village', 'artisan')
            .prefetch_related('images', 'variants__inventory')
        )
        same_cat_or_village = list(
            base_qs.filter(category_id=obj.category_id).order_by('-created_at')[:3]
        )
        if len(same_cat_or_village) < 3:
            existing_ids = {p.product_id for p in same_cat_or_village}
            extras = list(
                base_qs.exclude(product_id__in=existing_ids).order_by('-created_at')[: 3 - len(same_cat_or_village)]
            )
            same_cat_or_village.extend(extras)
        return ProductSerializer(same_cat_or_village, many=True).data
