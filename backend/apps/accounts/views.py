"""
Authentication & Account Management API Views.
"""

from django.utils import timezone
from django.db import transaction
from rest_framework.views import APIView
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenRefreshView

# pyrefly: ignore [missing-import]
from apps.common.responses import api_success, api_error
from .models import User, Role, UserRole
from .serializers import (
    RegisterSerializer,
    VerifyEmailSerializer,
    ResendOTPSerializer,
    LoginSerializer,
    UserSerializer,
    ForgotPasswordSerializer,
    ResetPasswordSerializer,
    ChangePasswordSerializer,
    UpdateProfileSerializer,
)
from .services.otp_service import OTPService


def _revoke_all_user_tokens(user: User):
    """Blacklist all active JWT refresh tokens for a user (e.g., on password change/reset)."""
    try:
        from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
        for token in OutstandingToken.objects.filter(user=user):
            BlacklistedToken.objects.get_or_create(token=token)
    except Exception:
        pass


def get_tokens_for_user(user):
    """Generate JWT access and refresh token pair for a user."""
    refresh = RefreshToken.for_user(user)
    return {
        'refresh': str(refresh),
        'access': str(refresh.access_token),
    }


class RegisterView(APIView):
    """
    POST /api/v1/auth/register/
    Register a new user account with default TOURIST role and send verification OTP.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        if not serializer.is_valid():
            return api_error(message='Thông tin đăng ký không hợp lệ', errors=serializer.errors, status_code=400)

        data = serializer.validated_data
        email = data['email']
        password = data['password']
        full_name = data['full_name']
        phone = data.get('phone')
        gender = data.get('gender', User.Gender.OTHER)

        requested_role = data.get('role', 'TOURIST')

        with transaction.atomic():
            # Reuse unverified INACTIVE account if user previously closed browser before OTP
            existing_unverified = User.objects.filter(
                email=email,
                email_verified_at__isnull=True,
                status=User.UserStatus.INACTIVE,
            ).first()
            if phone:
                # Release phone held by another abandoned unverified account
                User.objects.filter(
                    phone=phone,
                    email_verified_at__isnull=True,
                    status=User.UserStatus.INACTIVE,
                ).exclude(email=email).update(phone=None)

            if existing_unverified:
                user = existing_unverified
                user.full_name = full_name
                user.phone = phone
                user.gender = gender
                user.birth_date = data.get('birth_date')
                user.set_password(password)
                user.save()
            else:
                user = User.objects.create(
                    email=email,
                    full_name=full_name,
                    phone=phone,
                    gender=gender,
                    birth_date=data.get('birth_date'),
                    status=User.UserStatus.INACTIVE,
                    email_verified_at=None,
                )
                user.set_password(password)
                user.save()

            # Assign chosen public role (TOURIST or CRAFT_VILLAGE).
            # CRAFT_VILLAGE users then complete village onboarding, saving directly into
            # craft_villages with status=PENDING for Admin review.
            if requested_role == Role.RoleCode.CRAFT_VILLAGE:
                role_obj, _ = Role.objects.get_or_create(
                    role_code=Role.RoleCode.CRAFT_VILLAGE,
                    defaults={
                        'role_name': 'Làng nghề',
                        'description': 'Tài khoản đại diện quản lý làng nghề',
                    },
                )
            else:
                role_obj, _ = Role.objects.get_or_create(
                    role_code=Role.RoleCode.TOURIST,
                    defaults={
                        'role_name': 'Du khách',
                        'description': 'Khách du lịch trải nghiệm',
                    },
                )
            UserRole.objects.update_or_create(user=user, defaults={'role': role_obj})

        # Generate & send OTP
        OTPService.create_and_send_otp(email, OTPService.PURPOSE_VERIFY_EMAIL, full_name)

        resp_data = {
            'email': email,
            'requires_verification': True,
            'requested_role': requested_role,
        }

        return api_success(
            data=resp_data,
            message=(
                'Đăng ký tài khoản Làng nghề thành công! Vui lòng xác thực OTP qua email để tiếp tục hoàn thiện hồ sơ Làng nghề.'
                if requested_role == Role.RoleCode.CRAFT_VILLAGE
                else 'Đăng ký tài khoản thành công! Mã OTP xác thực đã được gửi đến email của bạn.'
            ),
            status_code=201
        )


class VerifyEmailView(APIView):
    """
    POST /api/v1/auth/verify-email/
    Verify email with 6-digit OTP and activate account.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = VerifyEmailSerializer(data=request.data)
        if not serializer.is_valid():
            return api_error(message='Dữ liệu xác thực không hợp lệ', errors=serializer.errors, status_code=400)

        email = serializer.validated_data['email'].strip().lower()
        otp = serializer.validated_data['otp'].strip()

        is_valid, msg = OTPService.verify_otp(email, OTPService.PURPOSE_VERIFY_EMAIL, otp)
        if not is_valid:
            return api_error(message=msg, status_code=400)

        try:
            user = User.objects.get(email=email)
        except User.DoesNotExist:
            return api_error(message='Không tìm thấy tài khoản với email này.', status_code=404)

        if user.status == User.UserStatus.SUSPENDED:
            return api_error(message='Tài khoản của bạn đã bị tạm khóa. Vui lòng liên hệ hỗ trợ.', status_code=403)

        now = timezone.now()
        user.email_verified_at = now
        user.status = User.UserStatus.ACTIVE
        user.last_login = now
        user.save(update_fields=['email_verified_at', 'status', 'last_login'])

        # pyrefly: ignore[missing-import]
        from apps.notifications.services import notify_user
        notify_user(
            user,
            notification_type='WELCOME',
            title='Chào mừng bạn đến với LocalCraft!',
            message=f'Tài khoản {user.full_name} đã được kích hoạt thành công. Chúc bạn có những trải nghiệm làng nghề đáng nhớ!',
            target_type='PROFILE',
            target_id=user.user_id,
        )

        tokens = get_tokens_for_user(user)
        user_data = UserSerializer(user).data

        return api_success(
            data={
                'tokens': tokens,
                'user': user_data
            },
            message='Xác thực email thành công! Tài khoản của bạn đã được kích hoạt.'
        )


class ResendVerificationOTPView(APIView):
    """
    POST /api/v1/auth/resend-verification-otp/
    Resend verification OTP with cooldown.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = ResendOTPSerializer(data=request.data)
        if not serializer.is_valid():
            return api_error(message='Dữ liệu không hợp lệ', errors=serializer.errors, status_code=400)

        email = serializer.validated_data['email'].strip().lower()
        user = User.objects.filter(email=email).first()
        if not user:
            return api_error(message='Không tìm thấy tài khoản với email này.', status_code=404)

        if user.email_verified_at:
            return api_error(message='Tài khoản này đã được xác thực trước đó.', status_code=400)

        success, msg = OTPService.create_and_send_otp(email, OTPService.PURPOSE_VERIFY_EMAIL, user.full_name)
        if not success:
            return api_error(message=msg, status_code=429)

        return api_success(message='Mã OTP mới đã được gửi đến email của bạn.')


class LoginView(APIView):
    """
    POST /api/v1/auth/login/
    Authenticate with email & password, return JWT tokens and user info.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        if not serializer.is_valid():
            return api_error(message='Đăng nhập không thành công', errors=serializer.errors, status_code=400)

        user = serializer.validated_data['user']
        user.last_login = timezone.now()
        user.save(update_fields=['last_login'])

        tokens = get_tokens_for_user(user)
        user_data = UserSerializer(user).data

        return api_success(
            data={
                'tokens': tokens,
                'user': user_data,
            },
            message='Đăng nhập thành công!'
        )


class CustomTokenRefreshView(TokenRefreshView):
    """
    POST /api/v1/auth/token/refresh/
    Refresh access token wrapped in standard LocalCraft response.
    Blocks refresh if the account is no longer ACTIVE (SUSPENDED / INACTIVE).
    """
    def post(self, request, *args, **kwargs):
        try:
            raw_refresh = request.data.get('refresh')
            if raw_refresh:
                from rest_framework_simplejwt.tokens import RefreshToken
                token_obj = RefreshToken(raw_refresh)
                uid = token_obj.get('user_id')
                if uid:
                    u = User.objects.filter(pk=uid).only('user_id', 'status').first()
                    if not u or u.status != User.UserStatus.ACTIVE:
                        return api_error(
                            message='Tài khoản đã bị tạm khóa hoặc ngừng hoạt động.',
                            status_code=401,
                        )
            response = super().post(request, *args, **kwargs)
            if response.status_code == 200:
                return api_success(data=response.data, message='Làm mới access token thành công.')
            return api_error(message='Token không hợp lệ hoặc đã hết hạn.', errors=response.data, status_code=401)
        except Exception:
            return api_error(message='Phiên đăng nhập đã hết hạn hoặc không tồn tại. Vui lòng đăng nhập lại.', status_code=401)


class LogoutView(APIView):
    """
    POST /api/v1/auth/logout/
    Revoke refresh token and log user out.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request):
        refresh_token = request.data.get('refresh')
        if refresh_token:
            try:
                token = RefreshToken(refresh_token)
                token.blacklist()
            except Exception:
                pass
        return api_success(message='Đăng xuất thành công!')


class MeView(APIView):
    """
    GET /api/v1/auth/me/ - Get current user profile and roles.
    PUT /api/v1/auth/me/ - Update current user profile.
    """
    permission_classes = [IsAuthenticated]

    def get(self, request):
        serializer = UserSerializer(request.user)
        return api_success(data=serializer.data, message='Lấy thông tin tài khoản thành công.')

    def put(self, request):
        serializer = UpdateProfileSerializer(request.user, data=request.data, partial=True)
        if not serializer.is_valid():
            return api_error(message='Dữ liệu cập nhật không hợp lệ', errors=serializer.errors, status_code=400)

        serializer.save()
        full_user = UserSerializer(request.user).data
        return api_success(data=full_user, message='Cập nhật thông tin tài khoản thành công!')


class ForgotPasswordView(APIView):
    """
    POST /api/v1/auth/forgot-password/
    Send password-reset OTP without revealing account existence.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = ForgotPasswordSerializer(data=request.data)
        if not serializer.is_valid():
            return api_error(message='Dữ liệu không hợp lệ', errors=serializer.errors, status_code=400)

        email = serializer.validated_data['email'].strip().lower()
        user = User.objects.filter(email=email).first()

        if user:
            OTPService.create_and_send_otp(email, OTPService.PURPOSE_RESET_PASSWORD, user.full_name)

        # Always return generic message to protect privacy
        return api_success(message='Nếu email tồn tại trong hệ thống, mã OTP đã được gửi đến hộp thư của bạn.')


class VerifyResetOTPView(APIView):
    """
    POST /api/v1/auth/verify-reset-otp/
    Validate reset-password OTP without consuming it yet so ResetPasswordView can consume it.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = VerifyEmailSerializer(data=request.data)
        if not serializer.is_valid():
            return api_error(message='Dữ liệu xác thực không hợp lệ', errors=serializer.errors, status_code=400)

        email = serializer.validated_data['email'].strip().lower()
        otp = serializer.validated_data['otp'].strip()

        is_valid, msg = OTPService.check_otp(email, OTPService.PURPOSE_RESET_PASSWORD, otp, consume=False)
        if not is_valid:
            return api_error(message=msg, status_code=400)

        return api_success(message='Xác thực mã OTP thành công! Vui lòng nhập mật khẩu mới.')


class ChangePasswordView(APIView):
    """
    POST /api/v1/auth/change-password/
    Change password for an authenticated user after verifying current_password.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data)
        if not serializer.is_valid():
            return api_error(message='Dữ liệu đổi mật khẩu không hợp lệ', errors=serializer.errors, status_code=400)

        user = request.user
        if not user.check_password(serializer.validated_data['current_password']):
            return api_error(message='Mật khẩu hiện tại không chính xác.', status_code=400)

        if serializer.validated_data['current_password'] == serializer.validated_data['new_password']:
            return api_error(message='Mật khẩu mới phải khác mật khẩu hiện tại.', status_code=400)

        user.set_password(serializer.validated_data['new_password'])
        user.password_changed_at = timezone.now()
        user.save(update_fields=['password', 'password_changed_at'])
        _revoke_all_user_tokens(user)
        new_tokens = get_tokens_for_user(user)
        # pyrefly: ignore[missing-import]
        from apps.notifications.services import notify_user
        notify_user(
            user,
            notification_type='PASSWORD_CHANGED',
            title='Mật khẩu tài khoản vừa được thay đổi',
            message='Mật khẩu của bạn vừa được cập nhật thành công và các phiên đăng nhập trên thiết bị khác đã được đăng xuất.',
            target_type='PROFILE',
            target_id=user.user_id,
        )
        return api_success(
            data={
                'password_changed_at': user.password_changed_at.isoformat(),
                'tokens': new_tokens,
            },
            message='Đổi mật khẩu thành công!',
        )


class ResetPasswordView(APIView):
    """
    POST /api/v1/auth/reset-password/
    Verify OTP and set new password.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = ResetPasswordSerializer(data=request.data)
        if not serializer.is_valid():
            return api_error(message='Dữ liệu đặt lại mật khẩu không hợp lệ', errors=serializer.errors, status_code=400)

        email = serializer.validated_data['email'].strip().lower()
        otp = serializer.validated_data['otp'].strip()
        new_password = serializer.validated_data['new_password']

        is_valid, msg = OTPService.verify_otp(email, OTPService.PURPOSE_RESET_PASSWORD, otp)
        if not is_valid:
            return api_error(message=msg, status_code=400)

        user = User.objects.filter(email=email).first()
        if not user:
            return api_error(message='Không tìm thấy tài khoản.', status_code=404)

        user.set_password(new_password)
        user.password_changed_at = timezone.now()
        user.save(update_fields=['password', 'password_changed_at'])
        _revoke_all_user_tokens(user)
        # pyrefly: ignore[missing-import]
        from apps.notifications.services import notify_user
        notify_user(
            user,
            notification_type='PASSWORD_CHANGED',
            title='Đặt lại mật khẩu thành công',
            message='Mật khẩu tài khoản LocalCraft của bạn vừa được đặt lại và các phiên đăng nhập cũ đã bị thu hồi.',
            target_type='PROFILE',
            target_id=user.user_id,
        )

        return api_success(message='Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới.')


class ResendResetOTPView(APIView):
    """
    POST /api/v1/auth/resend-reset-otp/
    Resend reset password OTP.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = ForgotPasswordSerializer(data=request.data)
        if not serializer.is_valid():
            return api_error(message='Dữ liệu không hợp lệ', errors=serializer.errors, status_code=400)

        email = serializer.validated_data['email'].strip().lower()
        user = User.objects.filter(email=email).first()

        if user:
            success, msg = OTPService.create_and_send_otp(email, OTPService.PURPOSE_RESET_PASSWORD, user.full_name)
            if not success:
                return api_error(message=msg, status_code=429)

        return api_success(message='Nếu email tồn tại, mã OTP mới đã được gửi.')
