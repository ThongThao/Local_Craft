from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from .models import Notification

User = get_user_model()


class NotificationApiTests(APITestCase):
    def setUp(self):
        self.user_a = User.objects.create_user(
            email='notif_a@localcraft.vn',
            password='Password@123',
            full_name='Người dùng A',
            is_active=True,
        )
        self.user_b = User.objects.create_user(
            email='notif_b@localcraft.vn',
            password='Password@123',
            full_name='Người dùng B',
            is_active=True,
        )
        self.n1 = Notification.objects.create(
            user=self.user_a,
            notification_type='ORDER_CREATED',
            title='Đặt hàng thành công ORD-001',
            message='Đơn hàng ORD-001 của bạn đã được tạo.',
            target_type='ORDER',
            target_id=101,
        )
        self.n2 = Notification.objects.create(
            user=self.user_a,
            notification_type='BOOKING_CONFIRMED',
            title='Xác nhận lịch Workshop LC-002',
            message='Vé điện tử QR cho ca học đã sẵn sàng.',
            target_type='BOOKING',
            target_id=202,
        )

    def test_list_detail_mark_read_and_delete(self):
        self.client.force_authenticate(user=self.user_a)

        # List
        res = self.client.get('/api/v1/notifications/?limit=50')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data['data']), 2)

        # Detail
        detail = self.client.get(f'/api/v1/notifications/{self.n1.notification_id}/')
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data['data']['target_type'], 'ORDER')
        self.assertEqual(detail.data['data']['target_id'], 101)

        # Mark single read
        read_res = self.client.post(f'/api/v1/notifications/{self.n1.notification_id}/read/')
        self.assertEqual(read_res.status_code, 200)
        self.assertTrue(read_res.data['data']['is_read'])
        self.assertIsNotNone(read_res.data['data']['read_at'])

        # Mark all read
        read_all = self.client.post('/api/v1/notifications/read-all/')
        self.assertEqual(read_all.status_code, 200)
        self.assertEqual(read_all.data['data']['updated_count'], 1)

        # Delete
        del_res = self.client.delete(f'/api/v1/notifications/{self.n1.notification_id}/')
        self.assertEqual(del_res.status_code, 200)
        self.assertFalse(Notification.objects.filter(pk=self.n1.notification_id).exists())

    def test_other_user_cannot_access_or_delete(self):
        self.client.force_authenticate(user=self.user_b)
        self.assertEqual(
            self.client.get(f'/api/v1/notifications/{self.n1.notification_id}/').status_code,
            404,
        )
        self.assertEqual(
            self.client.delete(f'/api/v1/notifications/{self.n1.notification_id}/').status_code,
            404,
        )
        self.assertTrue(Notification.objects.filter(pk=self.n1.notification_id).exists())
