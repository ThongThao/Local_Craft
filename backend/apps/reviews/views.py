from rest_framework import generics, permissions, status
from apps.common.responses import api_success, api_error
from .models import Review
from .serializers import ReviewSerializer, CreateReviewSerializer


class ReviewListCreateView(generics.GenericAPIView):
    """
    GET /api/v1/reviews/ - List reviews for product or booking
    POST /api/v1/reviews/ - Create review (authenticated)
    """
    def get_permissions(self):
        if self.request.method == 'POST':
            return [permissions.IsAuthenticated()]
        return [permissions.AllowAny()]

    def get(self, request):
        mine = request.query_params.get('mine')
        if mine in ('1', 'true', 'True'):
            if not request.user or not request.user.is_authenticated:
                return api_error(message="Vui lòng đăng nhập để xem đánh giá của bạn.", status_code=401)
            qs = Review.objects.filter(user=request.user).select_related('user')
        else:
            qs = Review.objects.filter(status=Review.ReviewStatus.VISIBLE).select_related('user')

        product_id = request.query_params.get('product_id')
        if product_id and str(product_id).isdigit():
            qs = qs.filter(product_id=int(product_id))
        booking_id = request.query_params.get('booking_id')
        if booking_id and str(booking_id).isdigit():
            qs = qs.filter(booking_id=int(booking_id))
        workshop_id = request.query_params.get('workshop_id')
        if workshop_id and str(workshop_id).isdigit():
            qs = qs.filter(booking__session__workshop_id=int(workshop_id))

        serializer = ReviewSerializer(qs.order_by('-created_at'), many=True)
        return api_success(data=serializer.data, message="Lấy danh sách đánh giá thành công")

    def post(self, request):
        serializer = CreateReviewSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        review = serializer.save()
        return api_success(
            data=ReviewSerializer(review).data,
            message="Gửi đánh giá thành công!",
            status_code=status.HTTP_201_CREATED
        )


class ReviewDetailView(generics.GenericAPIView):
    """
    PATCH /api/v1/reviews/<id>/ - Edit own review (rating, title, content)
    DELETE /api/v1/reviews/<id>/ - Delete own review
    """
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, pk):
        review = Review.objects.select_related('user').filter(pk=pk, user=request.user).first()
        if not review:
            return api_error(message="Không tìm thấy đánh giá của bạn.", status_code=404)

        rating = request.data.get('rating')
        if rating is not None:
            try:
                rating_int = int(rating)
                if rating_int < 1 or rating_int > 5:
                    raise ValueError
                review.rating = rating_int
            except (TypeError, ValueError):
                return api_error(message="Số sao đánh giá phải từ 1 đến 5.", status_code=400)

        if 'title' in request.data:
            review.title = str(request.data.get('title') or '').strip()[:200]
        if 'content' in request.data:
            review.content = str(request.data.get('content') or '').strip()
        if 'image_urls' in request.data:
            raw_imgs = request.data.get('image_urls')
            if isinstance(raw_imgs, list):
                review.image_urls = [str(u).strip() for u in raw_imgs if str(u).strip()][:5]
        review.save(update_fields=['rating', 'title', 'content', 'image_urls', 'updated_at'])
        return api_success(data=ReviewSerializer(review).data, message="Cập nhật đánh giá thành công!")

    def delete(self, request, pk):
        review = Review.objects.filter(pk=pk, user=request.user).first()
        if not review:
            return api_error(message="Không tìm thấy đánh giá của bạn.", status_code=404)
        review.delete()
        return api_success(data=None, message="Đã xóa đánh giá thành công!")
