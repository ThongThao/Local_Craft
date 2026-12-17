"""
Django production settings for LocalCraft project.
Optimized for security and performance in production environments.
"""

from .base import *  # noqa: F401, F403

DEBUG = False

if not os.getenv('DJANGO_SECRET_KEY') or SECRET_KEY.startswith('localcraft-dev-insecure'):
    raise RuntimeError('DJANGO_SECRET_KEY must be set to a strong value in production.')

# Ensure strict hosts in production
ALLOWED_HOSTS = [
    host.strip()
    for host in os.getenv('DJANGO_ALLOWED_HOSTS', '*').split(',')
    if host.strip()
]

# Reverse proxy / Coolify Traefik HTTPS support
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
USE_X_FORWARDED_HOST = True

CSRF_TRUSTED_ORIGINS = [
    origin.strip()
    for origin in os.getenv('CSRF_TRUSTED_ORIGINS', '').split(',')
    if origin.strip()
]

# Security enhancements
SECURE_BROWSER_XSS_FILTER = True
X_FRAME_OPTIONS = 'DENY'
SECURE_CONTENT_TYPE_NOSNIFF = True

# HTTPS configuration (enable when SSL certificate is active)
if os.getenv('SECURE_SSL_REDIRECT', 'False').lower() in ('true', '1'):
    SECURE_SSL_REDIRECT = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
