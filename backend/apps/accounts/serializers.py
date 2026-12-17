"""
Serializers for Authentication & Account Management.
"""

from rest_framework import serializers
from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from .models import User, Role, UserRole


class UserSerializer(serializers.ModelSerializer):
    """Serializer for displaying User details and roles."""
    roles = serializers.SerializerMethodField()
    role_id = serializers.SerializerMethodField()
    managed_village_id = serializers.SerializerMethodField()
    managed_village_status = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'user_id',
            'email',
            'full_name',
            'gender',
            'birth_date',
            'phone',
            'address',
            'avatar_url',
            'status',
            'roles',
            'role_id',
            'managed_village_id',
            'managed_village_status',
            'email_verified_at',
            'password_changed_at',
            'last_login',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'user_id',
            'email',
            'status',
            'email_verified_at',
            'password_changed_at',
            'last_login',
            'created_at',
            'updated_at',
        ]

    def get_roles(self, obj):
        return list(obj.user_roles.values_list('role__role_code', flat=True))

    def get_role_id(self, obj):
        first_role = obj.user_roles.select_related('role').first()
        return first_role.role.role_id if first_role and first_role.role else None

    def get_managed_village_id(self, obj):
        mv = getattr(obj, 'managed_village', None)
        return mv.village_id if mv else None

    def get_managed_village_status(self, obj):
        mv = getattr(obj, 'managed_village', None)
        return mv.status if mv else None


class RegisterSerializer(serializers.Serializer):
    """Validate registration payload (TOURIST or CRAFT_VILLAGE account creation)."""
    email = serializers.EmailField(required=True)
    password = serializers.CharField(write_only=True, required=True, min_length=6)
    full_name = serializers.CharField(required=True, max_length=150)
    phone = serializers.CharField(required=False, allow_blank=True, max_length=20)
    gender = serializers.CharField(required=False, allow_blank=True, default='OTHER')
    birth_date = serializers.DateField(required=False, allow_null=True)
    role = serializers.CharField(required=False, allow_blank=True, default='TOURIST')

    def validate_role(self, value):
        if not value:
            return 'TOURIST'
        val = str(value).strip().upper()
        if val == 'ADMIN':
            raise serializers.ValidationError('Không thể đăng ký tài khoản Quản trị viên công khai.')
        if val not in ['TOURIST', 'CRAFT_VILLAGE']:
            raise serializers.ValidationError('Vai trò không hợp lệ. Chỉ chấp nhận TOURIST hoặc CRAFT_VILLAGE.')
        return val

    def validate_email(self, value):
        normalized = value.strip().lower()
        existing = User.objects.filter(email=normalized).first()
        if existing and (existing.email_verified_at is not None or existing.status != User.UserStatus.INACTIVE):
            raise serializers.ValidationError('Địa chỉ email này đã được sử dụng.')
        return normalized

    def validate_phone(self, value):
        if value:
            import re
            cleaned = re.sub(r'[\s.-]+', '', value.strip())
            if cleaned:
                if not re.match(r'^[0-9+]{9,15}$', cleaned):
                    raise serializers.ValidationError('Số điện thoại không hợp lệ (9–15 chữ số).')
                existing = User.objects.filter(phone=cleaned).first()
                if existing and (existing.email_verified_at is not None or existing.status != User.UserStatus.INACTIVE):
                    raise serializers.ValidationError('Số điện thoại này đã được sử dụng.')
            return cleaned or None
        return None

    def validate_gender(self, value):
        if not value or str(value).upper() not in User.Gender.values:
            return User.Gender.OTHER
        return str(value).upper()

    def validate_password(self, value):
        validate_password(value)
        return value


class VerifyEmailSerializer(serializers.Serializer):
    """Validate email OTP verification payload."""
    email = serializers.EmailField(required=True)
    otp = serializers.CharField(required=True, min_length=6, max_length=6)


class ResendOTPSerializer(serializers.Serializer):
    """Validate resend OTP payload."""
    email = serializers.EmailField(required=True)


class LoginSerializer(serializers.Serializer):
    """Validate login credentials."""
    email = serializers.EmailField(required=True)
    password = serializers.CharField(write_only=True, required=True)

    def validate(self, attrs):
        email = attrs.get('email', '').strip().lower()
        password = attrs.get('password', '')

        try:
            user = User.objects.get(email=email)
        except User.DoesNotExist:
            raise serializers.ValidationError('Email hoặc mật khẩu không chính xác.')

        if not user.check_password(password):
            raise serializers.ValidationError('Email hoặc mật khẩu không chính xác.')

        if user.status == User.UserStatus.SUSPENDED:
            raise serializers.ValidationError('Tài khoản của bạn đã bị tạm khóa. Vui lòng liên hệ hỗ trợ.')

        if not user.email_verified_at:
            raise serializers.ValidationError({
                'is_unverified': True,
                'email': user.email,
                'detail': 'Tài khoản chưa được xác thực email. Vui lòng nhập mã OTP để kích hoạt.'
            })

        if user.status == User.UserStatus.INACTIVE:
            raise serializers.ValidationError('Tài khoản của bạn hiện đang tạm ngưng hoạt động. Vui lòng liên hệ hỗ trợ.')

        attrs['user'] = user
        return attrs


class ForgotPasswordSerializer(serializers.Serializer):
    """Validate email for sending reset password OTP."""
    email = serializers.EmailField(required=True)


class ResetPasswordSerializer(serializers.Serializer):
    """Validate reset password payload with OTP."""
    email = serializers.EmailField(required=True)
    otp = serializers.CharField(required=True, min_length=6, max_length=6)
    new_password = serializers.CharField(required=True, min_length=6)

    def validate_new_password(self, value):
        validate_password(value)
        return value


class ChangePasswordSerializer(serializers.Serializer):
    """Validate authenticated password change payload."""
    current_password = serializers.CharField(write_only=True, required=True)
    new_password = serializers.CharField(write_only=True, required=True, min_length=8)

    def validate_new_password(self, value):
        validate_password(value)
        return value


class UpdateProfileSerializer(serializers.ModelSerializer):
    """Update profile fields."""
    class Meta:
        model = User
        fields = ['full_name', 'phone', 'gender', 'birth_date', 'address', 'avatar_url']

    def validate_avatar_url(self, value):
        if value is None:
            return None
        cleaned = str(value).strip()
        if not cleaned:
            return None
        if not (cleaned.startswith('https://') or cleaned.startswith('http://')):
            raise serializers.ValidationError('Đường dẫn ảnh đại diện không hợp lệ (chỉ chấp nhận http/https).')
        return cleaned

    def validate_phone(self, value):
        if value is None:
            return None
        import re
        cleaned = re.sub(r'[\s.-]+', '', str(value).strip())
        if not cleaned:
            return None
        if not re.match(r'^[0-9+]{9,15}$', cleaned):
            raise serializers.ValidationError('Số điện thoại không hợp lệ (9–15 chữ số).')
        user = self.instance
        if User.objects.filter(phone=cleaned).exclude(user_id=user.user_id).exists():
            raise serializers.ValidationError('Số điện thoại này đã được sử dụng bởi tài khoản khác.')
        return cleaned
