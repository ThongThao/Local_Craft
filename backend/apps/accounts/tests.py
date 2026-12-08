"""
Automated unit tests for LocalCraft Authentication & Accounts.
"""

from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

# pyrefly: ignore[missing-import]
from apps.accounts.models import User, Role, UserRole
# pyrefly: ignore[missing-import]
from apps.accounts.services.otp_service import OTPService
from django.core.cache import cache


class AuthenticationTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.role_tourist, _ = Role.objects.get_or_create(
            role_code='TOURIST',
            defaults={'role_name': 'Du khách'}
        )
        cache.clear()

    def test_01_successful_registration(self):
        """Test registration creates user with unverified status and sends OTP."""
        payload = {
            'email': 'tourist.test@localcraft.vn',
            'password': 'StrongPassword123!',
            'full_name': 'Nguyễn Văn Test',
            'phone': '0901234567',
            'gender': 'MALE'
        }
        response = self.client.post('/api/v1/auth/register/', payload, format='json')
        self.assertEqual(response.status_code, 201)
        self.assertTrue(response.data['success'])

        user = User.objects.get(email='tourist.test@localcraft.vn')
        self.assertFalse(user.is_active)
        self.assertIsNone(user.email_verified_at)
        self.assertTrue(user.user_roles.filter(role__role_code='TOURIST').exists())

    def test_02_duplicate_email_rejected(self):
        """Test duplicate email registration is rejected."""
        User.objects.create(email='duplicate@localcraft.vn', full_name='User Existing')
        payload = {
            'email': 'duplicate@localcraft.vn',
            'password': 'StrongPassword123!',
            'full_name': 'User Duplicate',
        }
        response = self.client.post('/api/v1/auth/register/', payload, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertFalse(response.data['success'])

    def test_03_verify_email_otp(self):
        """Test verifying OTP marks user active and returns JWT tokens."""
        email = 'verify.test@localcraft.vn'
        user = User.objects.create(email=email, full_name='Verify Test', status=User.UserStatus.INACTIVE)
        user.set_password('StrongPassword123!')
        user.save()

        # Seed OTP directly in cache
        cache.set(f"otp:verify_email:{email}", {'otp': '123456', 'attempts': 0}, timeout=300)

        response = self.client.post('/api/v1/auth/verify-email/', {'email': email, 'otp': '123456'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['success'])
        self.assertIn('tokens', response.data['data'])
        self.assertIn('access', response.data['data']['tokens'])

        user.refresh_from_db()
        self.assertTrue(user.is_active)
        self.assertIsNotNone(user.email_verified_at)

    def test_04_invalid_otp_rejected(self):
        """Test invalid OTP is rejected."""
        email = 'invalid.otp@localcraft.vn'
        User.objects.create(email=email, full_name='Invalid OTP Test')
        cache.set(f"otp:verify_email:{email}", {'otp': '123456', 'attempts': 0}, timeout=300)

        response = self.client.post('/api/v1/auth/verify-email/', {'email': email, 'otp': '999999'}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertFalse(response.data['success'])

    def test_05_login_flow(self):
        """Test login with verified credentials succeeds."""
        email = 'login.test@localcraft.vn'
        user = User.objects.create(
            email=email,
            full_name='Login Test',
            status=User.UserStatus.ACTIVE,
            email_verified_at=timezone.now()
        )
        user.set_password('Secret123!')
        user.save()

        # Valid login
        response = self.client.post('/api/v1/auth/login/', {'email': email, 'password': 'Secret123!'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['success'])
        self.assertIn('access', response.data['data']['tokens'])

        # Invalid password
        bad_response = self.client.post('/api/v1/auth/login/', {'email': email, 'password': 'WrongPassword'}, format='json')
        self.assertEqual(bad_response.status_code, 400)
        self.assertFalse(bad_response.data['success'])

    def test_06_profile_me(self):
        """Test GET and PUT /api/v1/auth/me/."""
        email = 'profile.test@localcraft.vn'
        user = User.objects.create(email=email, full_name='Profile Test', status=User.UserStatus.ACTIVE)
        self.client.force_authenticate(user=user)

        # GET
        get_res = self.client.get('/api/v1/auth/me/')
        self.assertEqual(get_res.status_code, 200)
        self.assertEqual(get_res.data['data']['email'], email)

        # PUT
        put_res = self.client.put('/api/v1/auth/me/', {'full_name': 'Profile Updated', 'gender': 'FEMALE'}, format='json')
        self.assertEqual(put_res.status_code, 200)
        self.assertEqual(put_res.data['data']['full_name'], 'Profile Updated')
        self.assertEqual(put_res.data['data']['gender'], 'FEMALE')

    def test_07_forgot_and_reset_password(self):
        """Test forgot password and reset password using OTP."""
        email = 'reset.test@localcraft.vn'
        user = User.objects.create(email=email, full_name='Reset Test', status=User.UserStatus.ACTIVE)
        user.set_password('OldPassword123!')
        user.save()

        # Forgot password request
        forgot_res = self.client.post('/api/v1/auth/forgot-password/', {'email': email}, format='json')
        self.assertEqual(forgot_res.status_code, 200)

        # Seed reset OTP
        cache.set(f"otp:reset_password:{email}", {'otp': '654321', 'attempts': 0}, timeout=300)

        # Reset password
        reset_res = self.client.post(
            '/api/v1/auth/reset-password/',
            {'email': email, 'otp': '654321', 'new_password': 'NewPassword123!'},
            format='json'
        )
        self.assertEqual(reset_res.status_code, 200)
        self.assertTrue(reset_res.data['success'])

        # Verify new password works
        user.refresh_from_db()
        self.assertTrue(user.check_password('NewPassword123!'))

    def test_08_craft_village_registration_and_onboarding_pending_approval(self):
        """Test public CRAFT_VILLAGE signup grants CRAFT_VILLAGE role for onboarding,
        and submitting the village profile saves directly to craft_villages with status=PENDING for Admin approval."""
        # pyrefly: ignore[missing-import]
        from apps.notifications.models import Notification
        # pyrefly: ignore[missing-import]
        from apps.villages.models import CraftVillage

        role_admin, _ = Role.objects.get_or_create(role_code='ADMIN', defaults={'role_name': 'Quản trị viên'})
        admin = User.objects.create(
            email='admin.approver@localcraft.vn',
            full_name='Admin Approver',
            status=User.UserStatus.ACTIVE,
            email_verified_at=timezone.now(),
        )
        admin.set_password('AdminPass123!')
        admin.save()
        UserRole.objects.create(user=admin, role=role_admin)

        # Step 1: Register account with role=CRAFT_VILLAGE (no village details required yet)
        payload = {
            'email': 'village.applicant@localcraft.vn',
            'password': 'StrongPassword123!',
            'full_name': 'Nghệ nhân Nguyễn Minh',
            'phone': '0988777666',
            'role': 'CRAFT_VILLAGE',
        }
        res = self.client.post('/api/v1/auth/register/', payload, format='json')
        self.assertEqual(res.status_code, 201)
        self.assertTrue(res.data['data']['requires_verification'])
        self.assertEqual(res.data['data']['requested_role'], 'CRAFT_VILLAGE')

        applicant = User.objects.get(email='village.applicant@localcraft.vn')
        self.assertTrue(applicant.user_roles.filter(role__role_code='CRAFT_VILLAGE').exists())

        # Verify email OTP
        cache.set(f"otp:verify_email:{applicant.email}", {'otp': '123456', 'attempts': 0}, timeout=300)
        verify_res = self.client.post(
            '/api/v1/auth/verify-email/',
            {'email': applicant.email, 'otp': '123456'},
            format='json',
        )
        self.assertEqual(verify_res.status_code, 200)

        # Step 2 (Onboarding): CRAFT_VILLAGE submits village profile -> stored directly in craft_villages with status=PENDING
        self.client.force_authenticate(user=applicant)
        create_res = self.client.post(
            '/api/v1/villages/',
            {
                'village_name': 'Làng Gốm Chu Đậu',
                'slug': 'lang-gom-chu-dau',
                'province': 'Hải Dương',
                'district': 'Huyện Nam Sách',
                'description': 'Làng nghề gốm cổ truyền lâu đời.',
                'status': 'ACTIVE',  # Must be ignored/forced to PENDING for non-admin
            },
            format='json',
        )
        self.assertEqual(create_res.status_code, 201)
        village = CraftVillage.objects.get(slug='lang-gom-chu-dau')
        self.assertEqual(village.status, CraftVillage.VillageStatus.PENDING)
        self.assertEqual(village.manager_user_id, applicant.user_id)

        # Public listing must NOT expose PENDING villages
        public_list = self.client.get('/api/v1/villages/')
        self.assertEqual(public_list.status_code, 200)
        public_ids = [v['village_id'] for v in public_list.data['data']]
        self.assertNotIn(village.village_id, public_ids)

        # Admin is notified about the pending village
        self.assertTrue(
            Notification.objects.filter(
                user=admin,
                notification_type='VILLAGE_APPROVAL_REQUEST',
                target_type='VILLAGE',
                target_id=village.village_id,
            ).exists()
        )

        # Step 3: Admin lists pending villages and approves directly on craft_villages
        self.client.force_authenticate(user=admin)
        admin_list = self.client.get('/api/v1/admin/villages/?status=PENDING')
        self.assertEqual(admin_list.status_code, 200)
        self.assertEqual(len(admin_list.data['data']['villages']), 1)

        approve_res = self.client.patch(
            f'/api/v1/admin/villages/{village.village_id}/',
            {'status': 'ACTIVE', 'moderation_note': 'Hồ sơ làng nghề hợp lệ'},
            format='json',
        )
        self.assertEqual(approve_res.status_code, 200)
        village.refresh_from_db()
        self.assertEqual(village.status, CraftVillage.VillageStatus.ACTIVE)

        # Manager is notified and village now appears publicly
        self.assertTrue(
            Notification.objects.filter(
                user=applicant,
                notification_type='VILLAGE_APPROVED',
                target_type='VILLAGE',
                target_id=village.village_id,
            ).exists()
        )
        public_list_after = self.client.get('/api/v1/villages/')
        public_ids_after = [v['village_id'] for v in public_list_after.data['data']]
        self.assertIn(village.village_id, public_ids_after)
