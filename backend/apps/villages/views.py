from django.db.models import Q
from django.utils.text import slugify
from rest_framework import generics, permissions, status
# pyrefly: ignore [missing-import]
from apps.common.responses import api_success, api_error
# pyrefly: ignore [missing-import]
from apps.common.permissions import IsVillageManager, IsCraftVillage, user_has_role
from .models import CraftVillage
from .serializers import CraftVillageSerializer, CraftVillageDetailSerializer
from .services import VillageAnalyticsService


def _ensure_unique_village_slug(raw_slug: str, village_name: str, exclude_id=None) -> str:
    raw = (raw_slug or village_name or '').replace('đ', 'd').replace('Đ', 'D')
    base = slugify(raw)[:190] or 'lang-nghe'
    candidate = base
    suffix = 2
    qs = CraftVillage.objects.all()
    if exclude_id is not None:
        qs = qs.exclude(village_id=exclude_id)
    while qs.filter(slug=candidate).exists():
        candidate = f'{base}-{suffix}'
        suffix += 1
    return candidate


def _clean_optional_coords(data):
    for key in ('latitude', 'longitude'):
        if key in data and isinstance(data[key], str) and not data[key].strip():
            data[key] = None
    return data


class CraftVillageListView(generics.ListCreateAPIView):
    """
    GET /api/v1/villages/ - List active craft villages with search & province filters.
    POST /api/v1/villages/ - Create new village (Admin or newly registered CRAFT_VILLAGE manager).
    """
    serializer_class = CraftVillageSerializer

    def get_permissions(self):
        if self.request.method == 'POST':
            return [permissions.IsAuthenticated(), IsCraftVillage()]
        return [permissions.AllowAny()]

    def get_queryset(self):
        qs = (
            CraftVillage.objects.filter(status=CraftVillage.VillageStatus.ACTIVE)
            .select_related('manager_user', 'detail')
            .prefetch_related('artisans', 'stories', 'products__category', 'workshops__category')
        )
        province = self.request.query_params.get('province')
        if province:
            qs = qs.filter(province__icontains=province)
        search = self.request.query_params.get('search')
        if search:
            qs = qs.filter(
                Q(village_name__icontains=search)
                | Q(province__icontains=search)
                | Q(district__icontains=search)
                | Q(description__icontains=search)
                | Q(detail__tagline__icontains=search)
                | Q(detail__craft_specialty__icontains=search)
                | Q(products__category__category_name__icontains=search)
                | Q(workshops__category__category_name__icontains=search)
            ).distinct()
        has_workshop = self.request.query_params.get('has_workshop')
        if has_workshop and has_workshop.lower() in ('true', '1', 'yes'):
            qs = qs.filter(workshops__status='APPROVED').distinct()
        category = self.request.query_params.get('category')
        if category:
            qs = qs.filter(
                Q(products__category__slug=category)
                | Q(products__category__category_name__icontains=category)
                | Q(workshops__category__slug=category)
                | Q(workshops__category__category_name__icontains=category)
            ).distinct()
        return qs.order_by('village_name')

    def list(self, request, *args, **kwargs):
        queryset = self.get_queryset()
        serializer = self.get_serializer(queryset, many=True)
        return api_success(
            data=serializer.data,
            message="Lấy danh sách làng nghề thành công"
        )

    def create(self, request, *args, **kwargs):
        user = request.user
        data = _clean_optional_coords(request.data.copy())

        # Enforce one-village-per-manager rule and always start as PENDING for Admin approval
        if not user_has_role(user, 'ADMIN'):
            if CraftVillage.objects.filter(manager_user=user).exists():
                return api_error(message="Tài khoản này đã quản lý một làng nghề khác.", status_code=400)
            data['manager_user'] = user.user_id
            data['status'] = CraftVillage.VillageStatus.PENDING

        data['slug'] = _ensure_unique_village_slug(
            str(data.get('slug') or ''),
            str(data.get('village_name') or ''),
        )

        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        village = serializer.save()

        if village.status == CraftVillage.VillageStatus.PENDING:
            try:
                from apps.notifications.services import notify_admins
                notify_admins(
                    notification_type='VILLAGE_APPROVAL_REQUEST',
                    title=f'Làng nghề mới chờ phê duyệt: {village.village_name}',
                    message=(
                        f'{user.full_name} ({user.email}) vừa gửi hồ sơ làng nghề '
                        f'"{village.village_name}" tại {village.province}. Vui lòng kiểm tra và xét duyệt.'
                    ),
                    target_type='VILLAGE',
                    target_id=village.village_id,
                )
            except Exception:
                pass

        return api_success(
            data=serializer.data,
            message="Đã gửi hồ sơ làng nghề thành công! Hồ sơ đang chờ Quản trị viên xét duyệt.",
            status_code=status.HTTP_201_CREATED
        )


class CraftVillageDetailView(generics.RetrieveUpdateAPIView):
    """
    GET /api/v1/villages/<id>/ or /api/v1/villages/slug/<slug>/
    PUT/PATCH /api/v1/villages/<id>/ - Update village (Village Manager or Admin)
    """
    serializer_class = CraftVillageDetailSerializer
    def get_queryset(self):
        qs = CraftVillage.objects.select_related('manager_user', 'detail').prefetch_related(
            'artisans',
            'stories',
            'products__category',
            'workshops__category',
            'workshops__sessions',
        )
        user = self.request.user
        if user and user.is_authenticated and user_has_role(user, 'ADMIN'):
            return qs
        if user and user.is_authenticated and user_has_role(user, 'CRAFT_VILLAGE'):
            managed_village = getattr(user, 'managed_village', None)
            if managed_village:
                return qs.filter(
                    Q(status=CraftVillage.VillageStatus.ACTIVE)
                    | Q(village_id=managed_village.village_id)
                )
        return qs.filter(status=CraftVillage.VillageStatus.ACTIVE)

    def get_serializer_class(self):
        if self.request.method in permissions.SAFE_METHODS:
            return CraftVillageDetailSerializer
        return CraftVillageSerializer

    def get_permissions(self):
        if self.request.method in permissions.SAFE_METHODS:
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated(), IsVillageManager()]

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        serializer = self.get_serializer(instance)
        return api_success(
            data=serializer.data,
            message="Lấy thông tin làng nghề thành công"
        )

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        self.check_object_permissions(request, instance)

        # Non-admin cannot reassign manager_user or self-change village status
        data = request.data.copy()
        if not user_has_role(request.user, 'ADMIN'):
            data.pop('manager_user', None)
            data.pop('status', None)

        serializer = self.get_serializer(instance, data=data, partial=partial)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        return api_success(
            data=serializer.data,
            message="Cập nhật thông tin làng nghề thành công!"
        )


class MyVillageView(generics.GenericAPIView):
    """
    GET /api/v1/villages/my-village/ - Get logged-in user's managed village
    PUT /api/v1/villages/my-village/ - Update logged-in user's managed village
    """
    permission_classes = [permissions.IsAuthenticated, IsCraftVillage]
    serializer_class = CraftVillageSerializer

    def get(self, request):
        village = (
            CraftVillage.objects.select_related('manager_user', 'detail')
            .filter(manager_user=request.user)
            .first()
        )
        if not village:
            return api_error(message="Tài khoản chưa được chỉ định quản lý làng nghề nào.", status_code=404)
        serializer = self.get_serializer(village)
        return api_success(data=serializer.data, message="Lấy thông tin làng nghề thành công")

    def put(self, request):
        village = (
            CraftVillage.objects.select_related('manager_user', 'detail')
            .filter(manager_user=request.user)
            .first()
        )
        if not village:
            return api_error(message="Tài khoản chưa được chỉ định quản lý làng nghề nào.", status_code=404)
        was_rejected = village.status == CraftVillage.VillageStatus.REJECTED

        data = _clean_optional_coords(request.data.copy())
        if 'slug' in data and str(data.get('slug') or '').strip():
            data['slug'] = _ensure_unique_village_slug(
                str(data.get('slug')),
                str(data.get('village_name') or village.village_name),
                exclude_id=village.village_id,
            )
        # Non-admin cannot reassign manager or self-approve status
        if not user_has_role(request.user, 'ADMIN'):
            data.pop('manager_user', None)
            if was_rejected:
                data['status'] = CraftVillage.VillageStatus.PENDING
            else:
                data.pop('status', None)

        serializer = self.get_serializer(village, data=data, partial=True)
        serializer.is_valid(raise_exception=True)
        updated = serializer.save()
        if was_rejected and updated.status == CraftVillage.VillageStatus.PENDING:
            updated.moderation_note = None
            updated.save(update_fields=['moderation_note'])
            try:
                from apps.notifications.services import notify_admins
                notify_admins(
                    notification_type='VILLAGE_APPROVAL_REQUEST',
                    title=f'Hồ sơ làng nghề gửi duyệt lại: {updated.village_name}',
                    message=(
                        f'{request.user.full_name} ({request.user.email}) vừa cập nhật và gửi duyệt lại '
                        f'hồ sơ làng nghề "{updated.village_name}" tại {updated.province}.'
                    ),
                    target_type='VILLAGE',
                    target_id=updated.village_id,
                )
            except Exception:
                pass
        return api_success(
            data=self.get_serializer(updated).data,
            message=(
                "Đã cập nhật và gửi lại hồ sơ làng nghề tới Quản trị viên phê duyệt!"
                if was_rejected
                else "Cập nhật thông tin làng nghề thành công!"
            ),
        )


class VillageActivityAnalyticsView(generics.GenericAPIView):
    """
    GET /api/v1/analytics/village-activity/
    GET /api/v1/villages/activity-statistics/
    Screen V17 - Comprehensive Activity & Revenue Analytics Dashboard for Craft Village.
    Strictly scoped to the logged-in CRAFT_VILLAGE user's managed village.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, *args, **kwargs):
        user = request.user
        is_admin = user_has_role(user, 'ADMIN')
        is_village_manager = user_has_role(user, 'CRAFT_VILLAGE')

        if not (is_admin or is_village_manager):
            return api_error(
                message="Bạn không có quyền truy cập dữ liệu thống kê hoạt động làng nghề.",
                status_code=status.HTTP_403_FORBIDDEN
            )

        village = None
        if is_admin:
            v_id = request.query_params.get('village_id')
            if v_id and str(v_id).isdigit():
                try:
                    village = CraftVillage.objects.get(pk=int(v_id))
                except CraftVillage.DoesNotExist:
                    return api_error(message="Không tìm thấy làng nghề chỉ định.", status_code=status.HTTP_404_NOT_FOUND)
            elif hasattr(user, 'managed_village') and user.managed_village:
                village = user.managed_village
            else:
                village = CraftVillage.objects.first()
                if not village:
                    return api_error(message="Hệ thống chưa có dữ liệu làng nghề.", status_code=status.HTTP_404_NOT_FOUND)
        else:
            if not hasattr(user, 'managed_village') or not user.managed_village:
                return api_error(
                    message="Tài khoản chưa được liên kết với làng nghề.",
                    status_code=status.HTTP_403_FORBIDDEN
                )
            village = user.managed_village

        time_range = request.query_params.get('time_range', '30_DAYS')
        from_date = request.query_params.get('from_date') or request.query_params.get('start_date')
        to_date = request.query_params.get('to_date') or request.query_params.get('end_date')

        dashboard_data, error_msg = VillageAnalyticsService.get_village_activity_dashboard(
            village=village,
            time_range_param=time_range,
            from_date_str=from_date,
            to_date_str=to_date,
        )

        if error_msg:
            return api_error(message=error_msg, status_code=status.HTTP_400_BAD_REQUEST)

        return api_success(
            data=dashboard_data,
            message="Lấy số liệu thống kê hoạt động làng nghề thành công"
        )
