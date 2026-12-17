from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


def backfill_index_statuses(apps, schema_editor):
    KnowledgeSource = apps.get_model('chatbot', 'KnowledgeSource')
    KnowledgeChunk = apps.get_model('chatbot', 'KnowledgeChunk')
    for src in KnowledgeSource.objects.all():
        has_chunks = KnowledgeChunk.objects.filter(knowledge_source_id=src.knowledge_source_id).exists()
        if src.status == 'ARCHIVED':
            src.index_status = 'DISABLED'
        elif src.status == 'REJECTED':
            src.index_status = 'FAILED'
        elif has_chunks:
            src.index_status = 'INDEXED'
            src.last_indexed_at = src.updated_at
        else:
            src.index_status = 'UPLOADED'
        src.save(update_fields=['index_status', 'last_indexed_at'])


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ('chatbot', '0001_initial'),
    ]

    operations = [
        migrations.AddField(
            model_name='knowledgesource',
            name='description',
            field=models.TextField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='knowledgesource',
            name='file_type',
            field=models.CharField(default='TEXT', max_length=20),
        ),
        migrations.AddField(
            model_name='knowledgesource',
            name='version',
            field=models.PositiveIntegerField(default=1),
        ),
        migrations.AddField(
            model_name='knowledgesource',
            name='index_status',
            field=models.CharField(
                choices=[
                    ('UPLOADED', 'Đã tải lên'),
                    ('PROCESSING', 'Đang xử lý'),
                    ('INDEXED', 'Đã lập chỉ mục'),
                    ('FAILED', 'Xử lý thất bại'),
                    ('NEEDS_REINDEX', 'Cần lập chỉ mục lại'),
                    ('DISABLED', 'Đã tắt'),
                ],
                default='UPLOADED',
                max_length=20,
            ),
        ),
        migrations.AddField(
            model_name='knowledgesource',
            name='effective_from',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='knowledgesource',
            name='effective_until',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='knowledgesource',
            name='last_indexed_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='knowledgesource',
            name='processing_log',
            field=models.TextField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='knowledgesource',
            name='created_by',
            field=models.ForeignKey(
                blank=True,
                db_column='created_by',
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='created_knowledge_sources',
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddField(
            model_name='knowledgechunk',
            name='metadata',
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.RunPython(backfill_index_statuses, migrations.RunPython.noop),
    ]
