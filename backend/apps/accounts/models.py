from django.contrib.auth.models import AbstractBaseUser, BaseUserManager
from django.db import models


class UserQuerySet(models.QuerySet):
    """Enforce soft-lock convention: never hard-delete users via bulk queryset delete."""

    def delete(self):
        from django.utils import timezone
        count = self.update(status=User.UserStatus.SUSPENDED, updated_at=timezone.now())
        return count, {self.model._meta.label: count}


class UserManager(BaseUserManager):
    """Custom manager for the User model with email as unique identifier."""

    def get_queryset(self):
        return UserQuerySet(self.model, using=self._db)

    def create_user(self, email, full_name, password=None, **extra_fields):
        if not email:
            raise ValueError('Email là bắt buộc')
        email = self.normalize_email(email).lower()
        user = self.model(email=email, full_name=full_name, **extra_fields)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_superuser(self, email, full_name, password=None, **extra_fields):
        from django.utils import timezone
        extra_fields.setdefault('status', User.UserStatus.ACTIVE)
        extra_fields.setdefault('email_verified_at', timezone.now())
        user = self.create_user(email, full_name, password, **extra_fields)
        admin_role, _ = Role.objects.get_or_create(
            role_code=Role.RoleCode.ADMIN,
            defaults={'role_name': 'Quản trị viên', 'description': 'Quản trị viên hệ thống'},
        )
        UserRole.objects.get_or_create(user=user, defaults={'role': admin_role})
        return user


class User(AbstractBaseUser):
    """
    Table 1: users
    Custom user model following LocalCraft specification.
    """

    class UserStatus(models.TextChoices):
        ACTIVE = 'ACTIVE', 'Hoạt động'
        INACTIVE = 'INACTIVE', 'Không hoạt động'
        SUSPENDED = 'SUSPENDED', 'Bị khóa'

    class Gender(models.TextChoices):
        MALE = 'MALE', 'Nam'
        FEMALE = 'FEMALE', 'Nữ'
        OTHER = 'OTHER', 'Khác'

    user_id = models.BigAutoField(primary_key=True)
    email = models.EmailField(max_length=255, unique=True, db_index=True)
    password = models.CharField(max_length=255, db_column='password_hash')
    full_name = models.CharField(max_length=150)
    gender = models.CharField(
        max_length=10,
        choices=Gender.choices,
        default=Gender.OTHER,
        null=True,
        blank=True,
        verbose_name='Giới tính',
    )
    birth_date = models.DateField(null=True, blank=True, verbose_name='Ngày sinh')
    phone = models.CharField(max_length=20, null=True, blank=True, unique=True)
    address = models.CharField(max_length=255, null=True, blank=True, verbose_name='Địa chỉ')
    avatar_url = models.CharField(max_length=500, null=True, blank=True)
    status = models.CharField(
        max_length=20,
        choices=UserStatus.choices,
        default=UserStatus.ACTIVE,
        db_index=True,
    )
    email_verified_at = models.DateTimeField(null=True, blank=True)
    password_changed_at = models.DateTimeField(null=True, blank=True)
    last_login = models.DateTimeField(null=True, blank=True, db_column='last_login_at')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = UserManager()

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = ['full_name']

    class Meta:
        db_table = 'users'
        verbose_name = 'Người dùng'
        verbose_name_plural = 'Người dùng'
        indexes = [
            models.Index(fields=['status'], name='idx_users_status'),
        ]

    def __str__(self):
        return f'{self.full_name} ({self.email})'

    @property
    def is_active(self):
        return self.status == self.UserStatus.ACTIVE

    @is_active.setter
    def is_active(self, value):
        self.status = self.UserStatus.ACTIVE if value else self.UserStatus.INACTIVE

    def suspend(self, revoke_tokens: bool = True):
        """Soft-lock account (LocalCraft policy: never hard-delete user accounts)."""
        self.status = self.UserStatus.SUSPENDED
        self.save(update_fields=['status', 'updated_at'])
        if revoke_tokens:
            try:
                from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
                for token in OutstandingToken.objects.filter(user=self):
                    BlacklistedToken.objects.get_or_create(token=token)
            except Exception:
                pass

    def delete(self, using=None, keep_parents=False):
        """
        Policy enforcement: lock/suspend user account instead of hard-deleting DB rows
        to preserve orders, workshop bookings, refunds, and audit history.
        """
        self.suspend(revoke_tokens=True)
        return 1, {self._meta.label: 1}


class Role(models.Model):
    """
    Table 2: roles
    System roles (TOURIST, CRAFT_VILLAGE, ADMIN).
    """

    class RoleCode(models.TextChoices):
        TOURIST = 'TOURIST', 'Du khách'
        CRAFT_VILLAGE = 'CRAFT_VILLAGE', 'Làng nghề'
        ADMIN = 'ADMIN', 'Quản trị viên'

    role_id = models.BigAutoField(primary_key=True)
    role_code = models.CharField(max_length=50, unique=True)
    role_name = models.CharField(max_length=100)
    description = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'roles'
        verbose_name = 'Vai trò'
        verbose_name_plural = 'Vai trò'

    def __str__(self):
        return self.role_name


class UserRole(models.Model):
    """
    Table 3: user_roles
    Mapping table between users and roles.
    Enforces exactly one role per user.
    """

    user_role_id = models.BigAutoField(primary_key=True)
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='user_roles',
        db_column='user_id',
    )
    role = models.ForeignKey(
        Role,
        on_delete=models.CASCADE,
        related_name='user_roles',
        db_column='role_id',
    )
    assigned_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'user_roles'
        verbose_name = 'Phân quyền người dùng'
        verbose_name_plural = 'Phân quyền người dùng'
        constraints = [
            models.UniqueConstraint(
                fields=['user'],
                name='uq_user_roles_user_unique',
            )
        ]

    def __str__(self):
        return f'{self.user.email} - {self.role.role_code}'
