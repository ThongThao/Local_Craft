"""
Django base settings for LocalCraft project.
Shared across all deployment environments (development, production).
"""

import os
import sys
from pathlib import Path

# Build paths inside the project like this: BASE_DIR / 'subdir'.
# BASE_DIR points to backend/
BASE_DIR = Path(__file__).resolve().parent.parent.parent

# Add apps folder to Python path
APPS_DIR = BASE_DIR / 'apps'
if str(APPS_DIR) not in sys.path:
    sys.path.insert(0, str(APPS_DIR))

# Optional loading of environment variables via python-dotenv if present
try:
    from dotenv import load_dotenv

    # Try loading from backend/.env first, then root .env
    backend_env = BASE_DIR / '.env'
    root_env = BASE_DIR.parent / '.env'
    if backend_env.exists():
        load_dotenv(backend_env)
    elif root_env.exists():
        load_dotenv(root_env)
except ImportError:
    pass

# Security settings
SECRET_KEY = os.getenv(
    'DJANGO_SECRET_KEY',
    'localcraft-dev-insecure-secret-key-change-in-production-2026'
)

DEBUG = False

ALLOWED_HOSTS = [
    host.strip()
    for host in os.getenv('DJANGO_ALLOWED_HOSTS', 'localhost,127.0.0.1').split(',')
    if host.strip()
]

# Application definition
DJANGO_APPS = [
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.staticfiles',
]

# Disable migrations for Django built-in auth and contenttypes so no default tables are created
MIGRATION_MODULES = {
    'auth': None,
    'contenttypes': None,
    'sessions': None,
}

SESSION_ENGINE = 'django.contrib.sessions.backends.cache'

THIRD_PARTY_APPS = [
    'rest_framework',
    'rest_framework_simplejwt',
    'rest_framework_simplejwt.token_blacklist',
    'corsheaders',
]

LOCAL_APPS = [
    'apps.common',
    'apps.accounts',
    'apps.villages',
    'apps.artisans',
    'apps.stories',
    'apps.products',
    'apps.workshops',
    'apps.bookings',
    'apps.reviews',
    'apps.orders',
    'apps.payments',
    'apps.recommendations',
    'apps.chatbot',
    'apps.notifications',
    'apps.moderation',
]

INSTALLED_APPS = DJANGO_APPS + THIRD_PARTY_APPS + LOCAL_APPS

AUTH_USER_MODEL = 'accounts.User'

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [BASE_DIR / 'templates'],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'
ASGI_APPLICATION = 'config.asgi.application'

# Database Configuration (MySQL - supports Coolify Internal DATABASE_URL or individual DB_* vars)
from urllib.parse import urlparse as _urlparse, unquote as _unquote

_database_url = (os.getenv('DATABASE_URL') or os.getenv('MYSQL_URL') or '').strip()
if _database_url:
    _parsed_db = _urlparse(_database_url)
    _db_name = _parsed_db.path.lstrip('/') or os.getenv('DB_NAME', 'localcraft_db')
    _db_user = _unquote(_parsed_db.username or '') or os.getenv('DB_USER', 'localcraft_user')
    _db_password = _unquote(_parsed_db.password or '') or os.getenv('DB_PASSWORD', '')
    _db_host = _parsed_db.hostname or os.getenv('DB_HOST', '127.0.0.1')
    _db_port = str(_parsed_db.port or os.getenv('DB_PORT', '3306'))
else:
    _db_name = os.getenv('DB_NAME', 'localcraft_db')
    _db_user = os.getenv('DB_USER', 'localcraft_user')
    _db_password = os.getenv('DB_PASSWORD', 'localcraft_secret_pass')
    _db_host = os.getenv('DB_HOST', '127.0.0.1')
    _db_port = os.getenv('DB_PORT', '3306')

DATABASES = {
    'default': {
        'ENGINE': os.getenv('DB_ENGINE', 'django.db.backends.mysql'),
        'NAME': _db_name,
        'USER': _db_user,
        'PASSWORD': _db_password,
        'HOST': _db_host,
        'PORT': _db_port,
        'CONN_MAX_AGE': int(os.getenv('DB_CONN_MAX_AGE', '60')),
        'OPTIONS': {
            'charset': 'utf8mb4',
            'init_command': "SET sql_mode='STRICT_TRANS_TABLES'",
        },
    }
}

# Password validation
AUTH_PASSWORD_VALIDATORS = [
    {
        'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator',
    },
]

# Internationalization
LANGUAGE_CODE = os.getenv('DJANGO_LANGUAGE_CODE', 'vi')
TIME_ZONE = os.getenv('DJANGO_TIME_ZONE', 'Asia/Ho_Chi_Minh')
USE_I18N = True
USE_TZ = True

# Static files (CSS, JavaScript, Images)
STATIC_URL = '/static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'

# Media files (User uploads, artisan pictures, workshop media)
MEDIA_URL = '/media/'
MEDIA_ROOT = BASE_DIR / 'media'

# Cloudinary Configuration (Object Storage for user avatars, artisan photos, craft media)
import cloudinary
import cloudinary.uploader
import cloudinary.api

CLOUDINARY_CLOUD_NAME = os.getenv('CLOUDINARY_CLOUD_NAME', '').strip()
CLOUDINARY_API_KEY = os.getenv('CLOUDINARY_API_KEY', '').strip()
CLOUDINARY_API_SECRET = os.getenv('CLOUDINARY_API_SECRET', '').strip()

if CLOUDINARY_CLOUD_NAME and CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET:
    cloudinary.config(
        cloud_name=CLOUDINARY_CLOUD_NAME,
        api_key=CLOUDINARY_API_KEY,
        api_secret=CLOUDINARY_API_SECRET,
        secure=True,
    )

# Default primary key field type
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# Django REST Framework Configuration
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': (
        'rest_framework_simplejwt.authentication.JWTAuthentication',
    ),
    'DEFAULT_PAGINATION_CLASS': 'rest_framework.pagination.PageNumberPagination',
    'PAGE_SIZE': 20,
    'EXCEPTION_HANDLER': 'apps.common.exceptions.custom_exception_handler',
}

# Cache Configuration (Redis Cache when available, automatic LocMemCache fallback for tests/local dev)
import socket as _socket

CACHE_BACKEND = os.getenv('CACHE_BACKEND', 'django.core.cache.backends.redis.RedisCache')
REDIS_URL = os.getenv('REDIS_URL', 'redis://127.0.0.1:6379/1')
_is_test_run = 'test' in sys.argv
_redis_required = os.getenv('REDIS_REQUIRED', 'False').lower() in ('true', '1')


def _is_redis_reachable(url: str) -> bool:
    try:
        from urllib.parse import urlparse
        parsed = urlparse(url)
        host = parsed.hostname or '127.0.0.1'
        port = parsed.port or 6379
        with _socket.create_connection((host, port), timeout=0.25):
            return True
    except OSError:
        return False


if _is_test_run or ('redis' in CACHE_BACKEND.lower() and not _redis_required and not _is_redis_reachable(REDIS_URL)):
    CACHES = {
        'default': {
            'BACKEND': 'django.core.cache.backends.locmem.LocMemCache',
            'LOCATION': 'localcraft-local-cache',
        }
    }
else:
    CACHES = {
        'default': {
            'BACKEND': CACHE_BACKEND,
            'LOCATION': REDIS_URL if 'redis' in CACHE_BACKEND.lower() else str(BASE_DIR / '.cache'),
        }
    }

# Email Configuration (SMTP with Gmail or custom SMTP, console fallback)
EMAIL_HOST_USER = os.getenv('EMAIL_HOST_USER', '').strip()
EMAIL_HOST_PASSWORD = os.getenv('EMAIL_HOST_PASSWORD', '').strip()
_backend_from_env = os.getenv('EMAIL_BACKEND', '').strip()

if _backend_from_env:
    EMAIL_BACKEND = _backend_from_env
elif EMAIL_HOST_USER and EMAIL_HOST_PASSWORD:
    EMAIL_BACKEND = 'django.core.mail.backends.smtp.EmailBackend'
else:
    EMAIL_BACKEND = 'django.core.mail.backends.console.EmailBackend'

EMAIL_HOST = os.getenv('EMAIL_HOST', 'smtp.gmail.com')
EMAIL_PORT = int(os.getenv('EMAIL_PORT', '587'))
EMAIL_USE_TLS = os.getenv('EMAIL_USE_TLS', 'True') == 'True'
DEFAULT_FROM_EMAIL = os.getenv(
    'DEFAULT_FROM_EMAIL',
    f'LocalCraft <{EMAIL_HOST_USER}>' if EMAIL_HOST_USER else 'LocalCraft <no-reply@localcraft.vn>'
)

# Simple JWT Configuration
from datetime import timedelta
SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(
        minutes=int(os.getenv('JWT_ACCESS_TOKEN_LIFETIME_MINUTES', '60'))
    ),
    'REFRESH_TOKEN_LIFETIME': timedelta(
        days=int(os.getenv('JWT_REFRESH_TOKEN_LIFETIME_DAYS', '7'))
    ),
    'USER_ID_FIELD': 'user_id',
    'USER_ID_CLAIM': 'user_id',
    'AUTH_HEADER_TYPES': ('Bearer',),
}

# CORS Configuration
CORS_ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        'CORS_ALLOWED_ORIGINS',
        'http://localhost:5173,http://127.0.0.1:5173'
    ).split(',')
    if origin.strip()
]

# VNPay Payment Gateway Configuration (v2.1.0 - HMAC-SHA512)
VNPAY_TMN_CODE = os.getenv('VNPAY_TMN_CODE', '').strip()
VNPAY_HASH_SECRET = os.getenv('VNPAY_HASH_SECRET', '').strip()
VNPAY_PAYMENT_URL = os.getenv(
    'VNPAY_PAYMENT_URL',
    'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html'
).strip()
VNPAY_RETURN_URL = os.getenv(
    'VNPAY_RETURN_URL',
    'http://localhost:5173/payment/vnpay-return'
).strip()
VNPAY_API_URL = os.getenv(
    'VNPAY_API_URL',
    'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction'
).strip()
VNPAY_VERSION = os.getenv('VNPAY_VERSION', '2.1.0').strip()
VNPAY_CURR_CODE = 'VND'

# AI Chatbot (Independent RAG + Groq LLM Configuration)
GROQ_API_KEY = os.getenv('GROQ_API_KEY', '').strip()
GROQ_MODEL = os.getenv('GROQ_MODEL', 'openai/gpt-oss-20b').strip()
GROQ_API_BASE_URL = os.getenv('GROQ_API_BASE_URL', 'https://api.groq.com/openai/v1').strip().rstrip('/')
GROQ_TIMEOUT_SECONDS = float(os.getenv('GROQ_TIMEOUT_SECONDS', '25'))
CHATBOT_EMBEDDING_MODEL = os.getenv(
    'CHATBOT_EMBEDDING_MODEL',
    'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2',
).strip()
