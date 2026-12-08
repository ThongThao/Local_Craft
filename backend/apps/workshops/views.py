from django.db.models import F, Min, Q
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import generics, permissions, status
# pyrefly: ignore [missing-import]
from apps.common.responses import api_success, api_error
# pyrefly: ignore [missing-import]
from apps.common.permissions import IsVillageManager, IsCraftVillage, user_has_role
from .models import Workshop, WorkshopSession
from .serializers import WorkshopSerializer, WorkshopDetailSerializer, WorkshopSessionSerializer


class WorkshopListView(generics.ListCreateAPIView):
    """
    GET /api/v1/workshops/ - List active workshops with village/search filters.
    POST /api/v1/workshops/ - Create workshop (Village Manager for own village, or Admin).
    """
    serializer_class = WorkshopSerializer

    def get_permissions(self):
        if self.request.method == 'POST':
            return [permissions.IsAuthenticated(), IsCraftVillage()]
        return [permissions.AllowAny()]

    def get_queryset(self):
        qs = Workshop.objects.select_related('village', 'artisan', 'category').prefetch_related('sessions')

        user = self.request.user
        if user and user.is_authenticated and user_has_role(user, 'ADMIN'):
            pass
        elif user and user.is_authenticated and user_has_role(user, 'CRAFT_VILLAGE'):
            managed_village = getattr(user, 'managed_village', None)
            if managed_village:
                qs = qs.filter(
                    Q(status=Workshop.WorkshopStatus.APPROVED)
                    | Q(village_id=managed_village.village_id)
                )
            else:
                qs = qs.filter(status=Workshop.WorkshopStatus.APPROVED)
        else:
            qs = qs.filter(status=Workshop.WorkshopStatus.APPROVED)

        search = self.request.query_params.get('search')
        if search:
            qs = qs.filter(
                Q(workshop_name__icontains=search)
                | Q(description__icontains=search)
                | Q(village__village_name__icontains=search)
                | Q(village__province__icontains=search)
                | Q(artisan__display_name__icontains=search)
                | Q(category__category_name__icontains=search)
                | Q(location_address__icontains=search)
            )

        province = self.request.query_params.get('province')
        if province:
            qs = qs.filter(village__province__icontains=province)

        category = self.request.query_params.get('category')
        if category:
            qs = qs.filter(
                Q(category__slug=category) | Q(category__category_name__icontains=category)
            )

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
                    Q(price_per_person__gte=val)
                    | Q(sessions__status=WorkshopSession.SessionStatus.OPEN, sessions__price_per_person__gte=val)
                ).distinct()
            except (TypeError, ValueError):
                pass

        max_price = self.request.query_params.get('max_price')
        if max_price:
            try:
                val = float(max_price)
                qs = qs.filter(
                    Q(price_per_person__lte=val)
                    | Q(sessions__status=WorkshopSession.SessionStatus.OPEN, sessions__price_per_person__lte=val)
                ).distinct()
            except (TypeError, ValueError):
                pass

        date_str = self.request.query_params.get('date')
        if date_str:
            parsed = parse_date(date_str)
            if parsed:
                qs = qs.filter(
                    sessions__status=WorkshopSession.SessionStatus.OPEN,
                    sessions__start_at__gte=timezone.now(),
                    sessions__start_at__date__gte=parsed,
                ).distinct()

        sort_by = self.request.query_params.get('sort', 'upcoming')
        if sort_by == 'upcoming':
            now = timezone.now()
            qs = qs.annotate(
                earliest_open_session=Min(
                    'sessions__start_at',
                    filter=Q(
                        sessions__status=WorkshopSession.SessionStatus.OPEN,
                        sessions__start_at__gte=now,
                    ),
                )
            ).order_by(F('earliest_open_session').asc(nulls_last=True), '-created_at')
        elif sort_by in ['price_per_person', '-price_per_person', 'duration_minutes', '-duration_minutes', '-created_at', 'created_at']:
            qs = qs.order_by(sort_by)
        else:
            qs = qs.order_by('-created_at')

        return qs

    def list(self, request, *args, **kwargs):
        from apps.bookings.views import expire_unpaid_bookings
        expire_unpaid_bookings()
        serializer = self.get_serializer(self.get_queryset(), many=True)
        return api_success(data=serializer.data, message="Lấy danh sách workshop thành công")

    def create(self, request, *args, **kwargs):
        user = request.user
        data = request.data.copy()

        # Enforce village ownership: village managers can only create for their own village
        if not user_has_role(user, 'ADMIN'):
            if not hasattr(user, 'managed_village') or not user.managed_village:
                return api_error(message="Tài khoản chưa quản lý làng nghề nào.", status_code=403)
            data['village'] = user.managed_village.village_id

        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        workshop = serializer.save()
        return api_success(
            data=serializer.data,
            message="Tạo workshop thành công!",
            status_code=status.HTTP_201_CREATED
        )


class WorkshopDetailView(generics.RetrieveUpdateDestroyAPIView):
    """
    GET /api/v1/workshops/<id>/
    PUT/PATCH /api/v1/workshops/<id>/ - Update workshop (Village Manager or Admin)
    DELETE /api/v1/workshops/<id>/ - Delete workshop (Village Manager or Admin)
    """
    serializer_class = WorkshopDetailSerializer
    def get_queryset(self):
        qs = Workshop.objects.select_related(
            'village',
            'village__detail',
            'artisan',
            'category',
            'detail',
        ).prefetch_related('sessions')
        if self.request.method not in permissions.SAFE_METHODS:
            return qs
        user = self.request.user
        if user and user.is_authenticated and user_has_role(user, 'ADMIN'):
            return qs
        if user and user.is_authenticated and user_has_role(user, 'CRAFT_VILLAGE'):
            managed_village = getattr(user, 'managed_village', None)
            if managed_village:
                return qs.filter(
                    Q(status=Workshop.WorkshopStatus.APPROVED)
                    | Q(village_id=managed_village.village_id)
                )
        return qs.filter(status=Workshop.WorkshopStatus.APPROVED)

    def get_permissions(self):
        if self.request.method in permissions.SAFE_METHODS:
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated(), IsVillageManager()]

    def retrieve(self, request, *args, **kwargs):
        from apps.bookings.views import expire_unpaid_bookings
        expire_unpaid_bookings()
        instance = self.get_object()
        serializer = self.get_serializer(instance)
        return api_success(data=serializer.data, message="Lấy chi tiết workshop thành công")

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        self.check_object_permissions(request, instance)

        # Prevent changing village for village managers
        data = request.data.copy()
        if not user_has_role(request.user, 'ADMIN') and 'village' in data:
            data['village'] = instance.village_id

        serializer = WorkshopSerializer(instance, data=data, partial=partial)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        return api_success(data=serializer.data, message="Cập nhật workshop thành công!")

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        self.check_object_permissions(request, instance)
        self.perform_destroy(instance)
        return api_success(data=None, message="Xóa workshop thành công!")


class WorkshopSessionsView(generics.ListAPIView):
    """
    GET /api/v1/workshops/<id>/sessions/
    """
    permission_classes = [permissions.AllowAny]
    serializer_class = WorkshopSessionSerializer

    def get_queryset(self):
        workshop_id = self.kwargs.get('pk')
        return WorkshopSession.objects.filter(
            workshop_id=workshop_id,
            workshop__status=Workshop.WorkshopStatus.APPROVED,
            status=WorkshopSession.SessionStatus.OPEN,
            start_at__gte=timezone.now(),
        ).order_by('start_at')

    def list(self, request, *args, **kwargs):
        from apps.bookings.views import expire_unpaid_bookings
        expire_unpaid_bookings()
        serializer = self.get_serializer(self.get_queryset(), many=True)
        return api_success(data=serializer.data, message="Lấy danh sách phiên workshop thành công")
