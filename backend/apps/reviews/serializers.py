from django.db import IntegrityError
from rest_framework import serializers
from .models import Review
# pyrefly: ignore [missing-import]
from apps.bookings.models import WorkshopBooking
# pyrefly: ignore [missing-import]
from apps.orders.models import Order, OrderItem
# pyrefly: ignore [missing-import]
from apps.products.models import Product


class ReviewSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source='user.full_name', read_only=True)
    user_avatar = serializers.CharField(source='user.avatar_url', read_only=True)

    class Meta:
        model = Review
        fields = [
            'review_id',
            'user',
            'user_name',
            'user_avatar',
            'product',
            'booking',
            'rating',
            'title',
            'content',
            'image_urls',
            'status',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['user', 'status', 'created_at', 'updated_at']


class CreateReviewSerializer(serializers.ModelSerializer):
    image_urls = serializers.ListField(
        child=serializers.CharField(max_length=1000),
        required=False,
        default=list,
        max_length=5,
    )

    class Meta:
        model = Review
        fields = [
            'product',
            'booking',
            'rating',
            'title',
            'content',
            'image_urls',
        ]

    def validate_image_urls(self, value):
        if not value:
            return []
        cleaned = [str(u).strip() for u in value if str(u).strip()]
        if len(cleaned) > 5:
            raise serializers.ValidationError("Chỉ được tải lên tối đa 5 ảnh cho mỗi đánh giá.")
        return cleaned

    def validate(self, attrs):
        product = attrs.get('product')
        booking = attrs.get('booking')
        user = self.context['request'].user

        if not product and not booking:
            raise serializers.ValidationError("Cần chọn sản phẩm hoặc đơn đặt workshop để đánh giá.")
        if product and booking:
            raise serializers.ValidationError("Đánh giá chỉ thuộc về sản phẩm HOẶC workshop.")

        if product:
            has_delivered_purchase = OrderItem.objects.filter(
                order__user=user,
                order__status=Order.OrderStatus.COMPLETED,
                order__payment_status=Order.PaymentStatus.PAID,
                variant__product=product,
            ).exists()
            if not has_delivered_purchase:
                raise serializers.ValidationError(
                    "Chỉ có thể đánh giá sản phẩm sau khi đơn hàng đã được thanh toán và giao thành công."
                )
            if Review.objects.filter(user=user, product=product).exists():
                raise serializers.ValidationError("Bạn đã đánh giá sản phẩm này rồi.")

        if booking:
            if booking.user_id != user.user_id:
                raise serializers.ValidationError("Bạn không có quyền đánh giá lượt đặt chỗ của người khác.")
            if booking.status != WorkshopBooking.BookingStatus.COMPLETED:
                raise serializers.ValidationError("Chỉ có thể đánh giá sau khi đã hoàn thành trải nghiệm workshop.")
            if Review.objects.filter(user=user, booking=booking).exists():
                raise serializers.ValidationError("Bạn đã đánh giá workshop này rồi.")

        return attrs

    def create(self, validated_data):
        validated_data['user'] = self.context['request'].user
        validated_data['status'] = Review.ReviewStatus.VISIBLE
        try:
            return super().create(validated_data)
        except IntegrityError:
            raise serializers.ValidationError("Bạn đã gửi đánh giá cho mục này rồi.")
