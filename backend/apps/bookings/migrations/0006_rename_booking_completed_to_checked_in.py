from django.db import migrations, models


def migrate_completed_to_checked_in(apps, schema_editor):
    WorkshopBooking = apps.get_model('bookings', 'WorkshopBooking')
    WorkshopBooking.objects.filter(status='COMPLETED').update(status='CHECKED_IN')


def migrate_checked_in_to_completed(apps, schema_editor):
    WorkshopBooking = apps.get_model('bookings', 'WorkshopBooking')
    WorkshopBooking.objects.filter(status='CHECKED_IN').update(status='COMPLETED')


class Migration(migrations.Migration):

    dependencies = [
        ('bookings', '0005_alter_workshopbooking_status'),
    ]

    operations = [
        migrations.RunPython(migrate_completed_to_checked_in, migrate_checked_in_to_completed),
        migrations.AlterField(
            model_name='workshopbooking',
            name='status',
            field=models.CharField(
                choices=[
                    ('PENDING', 'Chờ thanh toán'),
                    ('CONFIRMED', 'Đã xác nhận'),
                    ('CHECKED_IN', 'Đã check-in'),
                    ('NO_SHOW', 'Không tham gia'),
                    ('CANCELLED', 'Đã hủy'),
                ],
                default='PENDING',
                max_length=20,
            ),
        ),
    ]
