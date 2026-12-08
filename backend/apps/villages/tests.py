from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import Role, User, UserRole
from apps.villages.models import CraftVillage, CraftVillageDetail


class CraftVillageDetailSplitTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.role_village, _ = Role.objects.get_or_create(
            role_code='CRAFT_VILLAGE',
            defaults={'role_name': 'Làng nghề'},
        )
        self.manager = User.objects.create(
            email='detail.manager@localcraft.vn',
            full_name='Quản lý Làng nghề Test',
            status=User.UserStatus.ACTIVE,
        )
        self.manager.set_password('Test@123456')
        self.manager.save()
        UserRole.objects.create(user=self.manager, role=self.role_village)

        self.village = CraftVillage.objects.create(
            village_name='Làng Gốm Test',
            slug='lang-gom-test',
            province='Hà Nội',
            district='Gia Lâm',
            manager_user=self.manager,
            status=CraftVillage.VillageStatus.ACTIVE,
        )

    def test_retrieve_village_without_detail_row_returns_null_detail_fields(self):
        res = self.client.get(f'/api/v1/villages/slug/{self.village.slug}/')
        self.assertEqual(res.status_code, 200)
        data = res.json()['data']
        self.assertEqual(data['village_name'], 'Làng Gốm Test')
        self.assertIsNone(data['tagline'])
        self.assertIsNone(data['heritage_badge'])
        self.assertIsNone(data['craft_specialty'])
        self.assertIsNone(data['travel_guide'])

    def test_retrieve_village_with_detail_row_returns_all_detail_fields(self):
        CraftVillageDetail.objects.create(
            village=self.village,
            tagline='Hồn đất Việt',
            heritage_badge='Hơn 500 năm',
            founded_era='Thế kỷ XV',
            about_headline='Lò gốm đỏ lửa',
            craft_specialty='Gốm vuốt tay',
            craft_specialty_note='Nung củi truyền thống',
            location_highlight='Ven sông Hồng',
            signature_feature='Men rạn cổ',
            signature_feature_note='Sắc men tự nhiên',
            best_visit_time='08:30 - 16:30',
            opening_hours='08:00 - 18:00',
            travel_guide='Đi xe buýt tuyến 47A',
            nearby_landmarks='Bảo tàng Gốm',
        )
        res = self.client.get(f'/api/v1/villages/slug/{self.village.slug}/')
        self.assertEqual(res.status_code, 200)
        data = res.json()['data']
        self.assertEqual(data['tagline'], 'Hồn đất Việt')
        self.assertEqual(data['heritage_badge'], 'Hơn 500 năm')
        self.assertEqual(data['opening_hours'], '08:00 - 18:00')
        self.assertEqual(data['nearby_landmarks'], 'Bảo tàng Gốm')

    def test_update_my_village_creates_and_updates_detail_table(self):
        self.client.force_authenticate(user=self.manager)
        res = self.client.put(
            '/api/v1/villages/my-village/',
            {
                'tagline': 'Tinh hoa đất nung',
                'heritage_badge': 'Di sản 600 năm',
                'opening_hours': '07:30 - 18:00',
            },
            format='json',
        )
        self.assertEqual(res.status_code, 200)
        detail = CraftVillageDetail.objects.get(village=self.village)
        self.assertEqual(detail.tagline, 'Tinh hoa đất nung')
        self.assertEqual(detail.heritage_badge, 'Di sản 600 năm')
        self.assertEqual(detail.opening_hours, '07:30 - 18:00')

        # Partial update overwrites only changed fields
        res2 = self.client.put(
            '/api/v1/villages/my-village/',
            {'best_visit_time': 'Buổi sáng 08:00 - 11:00'},
            format='json',
        )
        self.assertEqual(res2.status_code, 200)
        detail.refresh_from_db()
        self.assertEqual(detail.tagline, 'Tinh hoa đất nung')
        self.assertEqual(detail.best_visit_time, 'Buổi sáng 08:00 - 11:00')

    def test_village_onboarding_creates_pending_with_detail_and_resubmits_after_rejection(self):
        from apps.notifications.models import Notification

        admin_role, _ = Role.objects.get_or_create(
            role_code='ADMIN',
            defaults={'role_name': 'Quản trị viên'},
        )
        admin = User.objects.create(
            email='admin.onboard@localcraft.vn',
            full_name='Admin Onboard',
            status=User.UserStatus.ACTIVE,
        )
        admin.set_password('Admin@123456')
        admin.save()
        UserRole.objects.create(user=admin, role=admin_role)

        new_manager = User.objects.create(
            email='new.village@localcraft.vn',
            full_name='Đại diện Làng Đan Mây',
            status=User.UserStatus.ACTIVE,
        )
        new_manager.set_password('Test@123456')
        new_manager.save()
        UserRole.objects.create(user=new_manager, role=self.role_village)

        self.client.force_authenticate(user=new_manager)
        create_res = self.client.post(
            '/api/v1/villages/',
            {
                'village_name': 'Làng Gốm Test',  # Same name as existing -> auto-deduplicates slug
                'slug': 'lang-gom-test',
                'province': 'Thành phố Hà Nội',
                'district': 'Xã Bát Tràng',
                'address': 'Thôn 2 Bát Tràng',
                'latitude': '',
                'longitude': '',
                'description': 'Làng nghề thủ công truyền thống lâu đời với kỹ thuật vẽ tay.',
                'tagline': 'Tinh hoa đất Việt',
                'heritage_badge': 'Di sản quốc gia',
                'craft_specialty': 'Gốm sứ thủ công',
                'opening_hours': '08:00 - 17:30 hàng ngày',
            },
            format='json',
        )
        self.assertEqual(create_res.status_code, 201)
        created = create_res.json()['data']
        self.assertEqual(created['status'], CraftVillage.VillageStatus.PENDING)
        self.assertEqual(created['slug'], 'lang-gom-test-2')
        self.assertEqual(created['craft_specialty'], 'Gốm sứ thủ công')

        # Admin rejects with moderation note
        village_obj = CraftVillage.objects.get(village_id=created['village_id'])
        village_obj.status = CraftVillage.VillageStatus.REJECTED
        village_obj.moderation_note = 'Vui lòng bổ sung ảnh bìa rõ nét.'
        village_obj.save(update_fields=['status', 'moderation_note'])
        Notification.objects.filter(user=admin).delete()

        # Manager updates & resubmits via PUT /api/v1/villages/my-village/
        resubmit_res = self.client.put(
            '/api/v1/villages/my-village/',
            {
                'cover_image_url': 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
                'description': 'Đã bổ sung ảnh bìa và thông tin chi tiết về các xưởng gốm cổ.',
            },
            format='json',
        )
        self.assertEqual(resubmit_res.status_code, 200)
        resubmitted = resubmit_res.json()['data']
        self.assertEqual(resubmitted['status'], CraftVillage.VillageStatus.PENDING)
        self.assertIsNone(resubmitted['moderation_note'])
        self.assertTrue(
            Notification.objects.filter(
                user=admin,
                notification_type='VILLAGE_APPROVAL_REQUEST',
                target_type='VILLAGE',
                target_id=village_obj.village_id,
            ).exists()
        )
