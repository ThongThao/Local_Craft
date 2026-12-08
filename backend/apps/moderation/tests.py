from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import Role, User, UserRole


class AdminDashboardAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin_role, _ = Role.objects.get_or_create(
            role_code=Role.RoleCode.ADMIN,
            defaults={'role_name': 'Quản trị viên'},
        )
        self.tourist_role, _ = Role.objects.get_or_create(
            role_code=Role.RoleCode.TOURIST,
            defaults={'role_name': 'Du khách'},
        )

        self.admin = User.objects.create_user(
            email='admin_dash@localcraft.vn',
            full_name='Admin Dashboard',
            password='Password123!',
            status=User.UserStatus.ACTIVE,
        )
        UserRole.objects.create(user=self.admin, role=self.admin_role)

        self.tourist = User.objects.create_user(
            email='tourist_dash@localcraft.vn',
            full_name='Tourist User',
            password='Password123!',
            status=User.UserStatus.ACTIVE,
        )
        UserRole.objects.create(user=self.tourist, role=self.tourist_role)

    def test_requires_admin_role(self):
        unauth = self.client.get('/api/v1/admin/dashboard/')
        self.assertEqual(unauth.status_code, 401)

        self.client.force_authenticate(user=self.tourist)
        forbidden = self.client.get('/api/v1/admin/dashboard/')
        self.assertEqual(forbidden.status_code, 403)

    def test_admin_dashboard_returns_live_data_for_all_ranges(self):
        self.client.force_authenticate(user=self.admin)
        for rng, expected_points in [('7d', 7), ('30d', 7), ('12m', 12)]:
            res = self.client.get(f'/api/v1/admin/dashboard/?range={rng}')
            self.assertEqual(res.status_code, 200)
            payload = res.json()
            self.assertTrue(payload['success'])
            data = payload['data']
            self.assertEqual(data['kpis']['total_accounts'], 2)
            self.assertEqual(len(data['transaction_series']), expected_points)
            self.assertEqual(len(data['role_distribution']), 3)
            self.assertIn('content_stats', data)
            self.assertIn('recent_transactions', data)
            self.assertIn('recent_activities', data)
            self.assertIn('sidebar_badges', data)

    def test_admin_users_list_and_safe_updates(self):
        # Tourist gets 403
        self.client.force_authenticate(user=self.tourist)
        self.assertEqual(self.client.get('/api/v1/admin/users/').status_code, 403)

        # Admin lists users -> ADMIN accounts are excluded
        self.client.force_authenticate(user=self.admin)
        list_res = self.client.get('/api/v1/admin/users/')
        self.assertEqual(list_res.status_code, 200)
        body = list_res.json()['data']
        self.assertEqual(body['summary']['total'], 1)
        self.assertEqual(len(body['users']), 1)
        self.assertEqual(body['users'][0]['email'], self.tourist.email)

        # Viewing detail of a non-admin user returns rich live fields
        detail_res = self.client.get(f'/api/v1/admin/users/{self.tourist.user_id}/')
        self.assertEqual(detail_res.status_code, 200)
        detail = detail_res.json()['data']
        self.assertEqual(detail['email'], self.tourist.email)
        self.assertIn('total_spent', detail)
        self.assertIn('favorites_count', detail)
        self.assertIn('spent_breakdown', detail)
        self.assertIn('pending_support_requests', detail)
        self.assertIn('total_support_requests_count', detail)
        self.assertIn('recent_activities', detail)
        self.assertIn('suspicious_activities', detail)
        self.assertIn('risk_level', detail)
        self.assertIn('orders_count', detail)
        self.assertIn('bookings_count', detail)
        self.assertIn('reviews_count', detail)

        # Viewing detail or editing an ADMIN account is forbidden
        admin_detail = self.client.get(f'/api/v1/admin/users/{self.admin.user_id}/')
        self.assertEqual(admin_detail.status_code, 403)
        admin_edit = self.client.patch(
            f'/api/v1/admin/users/{self.admin.user_id}/',
            {'status': 'SUSPENDED'},
            format='json',
        )
        self.assertEqual(admin_edit.status_code, 403)

        # Role elevation is rejected
        role_edit = self.client.patch(
            f'/api/v1/admin/users/{self.tourist.user_id}/',
            {'role_code': 'ADMIN'},
            format='json',
        )
        self.assertEqual(role_edit.status_code, 400)

        # Lock & unlock tourist works
        lock_res = self.client.patch(
            f'/api/v1/admin/users/{self.tourist.user_id}/',
            {'status': 'SUSPENDED'},
            format='json',
        )
        self.assertEqual(lock_res.status_code, 200)
        self.assertEqual(lock_res.json()['data']['status'], 'SUSPENDED')

        unlock_res = self.client.patch(
            f'/api/v1/admin/users/{self.tourist.user_id}/',
            {'status': 'ACTIVE'},
            format='json',
        )
        self.assertEqual(unlock_res.status_code, 200)
        self.assertEqual(unlock_res.json()['data']['status'], 'ACTIVE')

    def test_support_requests_email_change_flow(self):
        # Tourist submits email change support request
        self.client.force_authenticate(user=self.tourist)
        create_res = self.client.post(
            '/api/v1/support-requests/',
            {
                'category': 'EMAIL_CHANGE',
                'subject': 'Yêu cầu đổi email tài khoản',
                'description': 'Email cũ của tôi không còn sử dụng nữa, mong Admin hỗ trợ cập nhật.',
                'requested_email': 'tourist_new@localcraft.vn',
            },
            format='json',
        )
        self.assertEqual(create_res.status_code, 201)
        created = create_res.json()['data']
        req_id = created['request_id']
        self.assertTrue(created['ticket_code'].startswith('SUP-'))
        self.assertEqual(created['status'], 'PENDING')

        # Duplicate open email change request is blocked
        dup_res = self.client.post(
            '/api/v1/support-requests/',
            {
                'category': 'EMAIL_CHANGE',
                'subject': 'Yêu cầu đổi email lần 2',
                'description': 'Thử gửi trùng yêu cầu khi yêu cầu cũ đang chờ duyệt.',
                'requested_email': 'tourist_another@localcraft.vn',
            },
            format='json',
        )
        self.assertEqual(dup_res.status_code, 400)

        # Tourist lists own requests, cannot view admin endpoint
        my_list = self.client.get('/api/v1/support-requests/')
        self.assertEqual(my_list.status_code, 200)
        self.assertEqual(len(my_list.json()['data']), 1)
        self.assertEqual(self.client.get('/api/v1/admin/support-requests/').status_code, 403)

        # Admin views list & summary
        self.client.force_authenticate(user=self.admin)
        admin_list = self.client.get('/api/v1/admin/support-requests/')
        self.assertEqual(admin_list.status_code, 200)
        body = admin_list.json()['data']
        self.assertEqual(body['summary']['pending'], 1)
        self.assertEqual(body['summary']['email_change_pending'], 1)

        # Rejecting without admin_note returns 400
        bad_reject = self.client.patch(
            f'/api/v1/admin/support-requests/{req_id}/',
            {'status': 'REJECTED'},
            format='json',
        )
        self.assertEqual(bad_reject.status_code, 400)

        # Admin approves and applies email change
        apply_res = self.client.patch(
            f'/api/v1/admin/support-requests/{req_id}/',
            {
                'status': 'RESOLVED',
                'admin_note': 'Đã xác minh danh tính và cập nhật email mới.',
                'apply_email_change': True,
            },
            format='json',
        )
        self.assertEqual(apply_res.status_code, 200)
        updated = apply_res.json()['data']
        self.assertEqual(updated['status'], 'RESOLVED')
        self.assertTrue(updated['email_applied'])

        self.tourist.refresh_from_db()
        self.assertEqual(self.tourist.email, 'tourist_new@localcraft.vn')

    def test_admin_villages_supervision_and_status_only(self):
        from apps.villages.models import CraftVillage, CraftVillageDetail

        # Tourist gets 403
        self.client.force_authenticate(user=self.tourist)
        self.assertEqual(self.client.get('/api/v1/admin/villages/').status_code, 403)

        # Create a village owned by a CRAFT_VILLAGE user (simulating self-managed village)
        cv_role, _ = Role.objects.get_or_create(
            role_code=Role.RoleCode.CRAFT_VILLAGE,
            defaults={'role_name': 'Làng nghề'},
        )
        manager = User.objects.create_user(
            email='manager_vlg@localcraft.vn',
            full_name='Đại diện Bát Tràng',
            password='Password123!',
            status=User.UserStatus.ACTIVE,
        )
        UserRole.objects.create(user=manager, role=cv_role)
        village = CraftVillage.objects.create(
            village_name='Làng gốm Bát Tràng',
            slug='lang-gom-bat-trang',
            province='Thành phố Hà Nội',
            district='Huyện Gia Lâm',
            description='Làng nghề gốm sứ truyền thống lâu đời.',
            manager_user=manager,
            status=CraftVillage.VillageStatus.ACTIVE,
        )
        CraftVillageDetail.objects.create(
            village=village,
            craft_specialty='Gốm sứ men lam',
            founded_era='Thế kỷ XIV',
        )

        # Admin cannot POST (create) villages directly
        self.client.force_authenticate(user=self.admin)
        post_res = self.client.post(
            '/api/v1/admin/villages/',
            {'village_name': 'Test', 'province': 'Hà Nội'},
            format='json',
        )
        self.assertEqual(post_res.status_code, 405)

        # Admin lists villages with summary & provinces
        list_res = self.client.get('/api/v1/admin/villages/')
        self.assertEqual(list_res.status_code, 200)
        body = list_res.json()['data']
        self.assertEqual(body['summary']['total'], 1)
        self.assertIn('total_revenue', body['summary'])
        self.assertEqual(len(body['villages']), 1)

        # Admin cannot edit village profile content or manager (400)
        edit_blocked = self.client.patch(
            f'/api/v1/admin/villages/{village.village_id}/',
            {'village_name': 'Đổi tên trái phép'},
            format='json',
        )
        self.assertEqual(edit_blocked.status_code, 400)

        # Admin CAN pause / re-activate display status
        pause_res = self.client.patch(
            f'/api/v1/admin/villages/{village.village_id}/',
            {'status': 'INACTIVE'},
            format='json',
        )
        self.assertEqual(pause_res.status_code, 200)
        self.assertEqual(pause_res.json()['data']['status'], 'INACTIVE')

        # Detail endpoint returns full live fields & related lists
        det_res = self.client.get(f'/api/v1/admin/villages/{village.village_id}/')
        self.assertEqual(det_res.status_code, 200)
        det = det_res.json()['data']
        self.assertEqual(det['detail']['craft_specialty'], 'Gốm sứ men lam')
        self.assertIn('total_revenue', det)
        self.assertIn('metrics', det)
        self.assertIn('artisans', det)
        self.assertIn('products', det)
        self.assertIn('workshops', det)
        self.assertIn('stories', det)
        self.assertIn('recent_transactions', det)

        # Pending village moderation workflow directly on craft_villages
        pending_manager = User.objects.create_user(
            email='pending_vlg@localcraft.vn',
            full_name='Đại diện Đông Hồ',
            password='Password123!',
            status=User.UserStatus.ACTIVE,
        )
        UserRole.objects.create(user=pending_manager, role=cv_role)
        pending_village = CraftVillage.objects.create(
            village_name='Làng tranh Đông Hồ',
            slug='lang-tranh-dong-ho',
            province='Tỉnh Bắc Ninh',
            description='Làng tranh dân gian truyền thống.',
            manager_user=pending_manager,
            status=CraftVillage.VillageStatus.PENDING,
        )

        # Queue filter returns pending village and accurate summary counts
        queue_res = self.client.get('/api/v1/admin/villages/?status=QUEUE')
        self.assertEqual(queue_res.status_code, 200)
        q_body = queue_res.json()['data']
        self.assertEqual(q_body['summary']['pending'], 1)
        self.assertEqual(len(q_body['villages']), 1)
        self.assertEqual(q_body['villages'][0]['village_id'], pending_village.village_id)

        # Rejecting without moderation_note returns 400
        bad_reject = self.client.patch(
            f'/api/v1/admin/villages/{pending_village.village_id}/',
            {'status': 'REJECTED'},
            format='json',
        )
        self.assertEqual(bad_reject.status_code, 400)

        # Rejecting with moderation_note succeeds and stores note
        good_reject = self.client.patch(
            f'/api/v1/admin/villages/{pending_village.village_id}/',
            {'status': 'REJECTED', 'moderation_note': 'Thiếu mô tả nghề truyền thống và ảnh minh họa.'},
            format='json',
        )
        self.assertEqual(good_reject.status_code, 200)
        self.assertEqual(good_reject.json()['data']['status'], 'REJECTED')
        self.assertIn('Thiếu mô tả', good_reject.json()['data']['moderation_note'])

        # Admin can subsequently approve (ACTIVE)
        approve_res = self.client.patch(
            f'/api/v1/admin/villages/{pending_village.village_id}/',
            {'status': 'ACTIVE', 'moderation_note': 'Hồ sơ bổ sung đạt yêu cầu.'},
            format='json',
        )
        self.assertEqual(approve_res.status_code, 200)
        self.assertEqual(approve_res.json()['data']['status'], 'ACTIVE')
