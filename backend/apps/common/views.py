"""
Common Views including Health Check Endpoint.
"""

from rest_framework.views import APIView
from rest_framework.permissions import AllowAny
from django.db import connection
from django.core.cache import cache
from .responses import api_success, api_error


class HealthCheckView(APIView):
    """
    Health check endpoint: GET /api/v1/health/
    Verifies database connection, cache status, and application status.
    """
    permission_classes = [AllowAny]

    def get(self, request):
        db_status = 'ok'
        try:
            with connection.cursor() as cursor:
                cursor.execute('SELECT 1;')
                cursor.fetchone()
        except Exception as e:
            db_status = f'error: {str(e)}'

        cache_status = 'ok'
        try:
            cache.set('health_check_ping', 'pong', timeout=10)
            if cache.get('health_check_ping') != 'pong':
                cache_status = 'degraded'
        except Exception as e:
            cache_status = f'error: {str(e)}'

        health_data = {
            'status': 'healthy' if db_status == 'ok' else 'degraded',
            'service': 'LocalCraft Backend API',
            'version': '1.0.0',
            'database': db_status,
            'cache': cache_status,
        }

        if db_status == 'ok':
            return api_success(data=health_data, message='Hệ thống LocalCraft đang hoạt động bình thường.')
        return api_error(message='Hệ thống gặp sự cố kết nối cơ sở dữ liệu.', errors=health_data, status_code=503)


import logging
import os
import uuid
import cloudinary
import cloudinary.uploader
from django.conf import settings
from django.core.files.storage import default_storage
from django.core.files.base import ContentFile
from rest_framework.parsers import MultiPartParser, FormParser
from rest_framework.permissions import IsAuthenticated

logger = logging.getLogger(__name__)

ALLOWED_UPLOAD_FOLDERS = {
    'localcraft/avatars',
    'localcraft/products',
    'localcraft/villages',
    'localcraft/workshops',
    'localcraft/stories',
    'localcraft/refund-bills',
    'localcraft/uploads',
}

ALLOWED_IMAGE_MIMES = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'image/avif': '.avif',
}


def _detect_image_extension(header_bytes: bytes) -> str | None:
    """Verify real image signature via magic bytes to prevent spoofed uploads / XSS."""
    if len(header_bytes) < 12:
        return None
    if header_bytes[:3] == b'\xff\xd8\xff':
        return '.jpg'
    if header_bytes[:8] == b'\x89PNG\r\n\x1a\n':
        return '.png'
    if header_bytes[:6] in (b'GIF87a', b'GIF89a'):
        return '.gif'
    if header_bytes[:4] == b'RIFF' and header_bytes[8:12] == b'WEBP':
        return '.webp'
    if header_bytes[4:8] == b'ftyp' and any(
        brand in header_bytes[8:16] for brand in (b'avif', b'avis', b'mif1')
    ):
        return '.avif'
    return None

logger = logging.getLogger(__name__)


class CloudinaryUploadView(APIView):
    """
    POST /api/v1/upload/
    Authenticated image upload to Cloudinary (or safe local fallback) with strict MIME & magic-byte checks.
    """
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        file_obj = request.FILES.get('file') or request.FILES.get('image')
        if not file_obj:
            return api_error(
                message='Không tìm thấy tệp tải lên. Vui lòng gửi trường "file" trong multipart/form-data.',
                status_code=400
            )

        # Validate file size (max 10MB)
        max_size = 10 * 1024 * 1024
        if file_obj.size > max_size:
            return api_error(
                message='Kích thước ảnh vượt quá giới hạn 10MB.',
                status_code=400
            )

        # Validate MIME type (SVG strictly disallowed to prevent Stored XSS)
        content_type = (getattr(file_obj, 'content_type', '') or '').lower().strip()
        if content_type not in ALLOWED_IMAGE_MIMES:
            return api_error(
                message='Định dạng tệp không được hỗ trợ. Chỉ chấp nhận ảnh JPG, PNG, WEBP, GIF hoặc AVIF.',
                status_code=400
            )

        # Validate actual file magic bytes
        raw_bytes = file_obj.read()
        verified_ext = _detect_image_extension(raw_bytes[:32])
        if not verified_ext:
            return api_error(
                message='Nội dung tệp không phải hình ảnh hợp lệ.',
                status_code=400
            )
        file_obj.seek(0)

        # Strict folder allowlist (prevents path traversal / arbitrary namespace writes)
        requested_folder = str(request.data.get('folder', 'localcraft/uploads') or '').strip().strip('/')
        folder = requested_folder if requested_folder in ALLOWED_UPLOAD_FOLDERS else 'localcraft/uploads'

        # Check if Cloudinary is configured
        cloud_name = getattr(settings, 'CLOUDINARY_CLOUD_NAME', None)
        api_key = getattr(settings, 'CLOUDINARY_API_KEY', None)
        api_secret = getattr(settings, 'CLOUDINARY_API_SECRET', None)

        if cloud_name and api_key and api_secret:
            try:
                upload_result = cloudinary.uploader.upload(
                    ContentFile(raw_bytes, name=f"{uuid.uuid4().hex}{verified_ext}"),
                    folder=folder,
                    resource_type='image',
                    overwrite=True,
                )

                secure_url = upload_result.get('secure_url') or upload_result.get('url')
                if secure_url and isinstance(secure_url, str) and secure_url.startswith(('http://', 'https://')):
                    response_data = {
                        'url': secure_url,
                        'secure_url': secure_url,
                        'public_id': upload_result.get('public_id'),
                        'format': upload_result.get('format'),
                        'width': upload_result.get('width'),
                        'height': upload_result.get('height'),
                        'bytes': upload_result.get('bytes'),
                        'storage': 'cloudinary',
                    }
                    return api_success(
                        data=response_data,
                        message='Tải ảnh lên Cloudinary thành công!'
                    )
            except Exception as exc:
                logger.warning('Cloudinary upload failed, falling back to local storage: %s', exc)

        # Safe fallback local media storage using verified extension & buffered bytes
        unique_filename = f"{uuid.uuid4().hex}{verified_ext}"
        relative_path = os.path.join(folder, unique_filename).replace('\\', '/')
        saved_path = default_storage.save(relative_path, ContentFile(raw_bytes))
        local_url = request.build_absolute_uri(settings.MEDIA_URL + saved_path)

        return api_success(
            data={
                'url': local_url,
                'secure_url': local_url,
                'public_id': saved_path,
                'storage': 'local_fallback',
            },
            message='Tải ảnh lên thành công (lưu trữ cục bộ).'
        )
