#!/bin/sh
set -e

echo "[LocalCraft Backend] Starting container..."

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "[LocalCraft Backend] Running database migrations..."
  python manage.py migrate --noinput
fi

if [ "${RUN_COLLECTSTATIC:-true}" = "true" ]; then
  echo "[LocalCraft Backend] Collecting static files..."
  python manage.py collectstatic --noinput
fi

if [ "${SYNC_CHATBOT_KNOWLEDGE:-false}" = "true" ]; then
  echo "[LocalCraft Backend] Syncing AI chatbot knowledge base..."
  python manage.py sync_chatbot_knowledge || true
fi

echo "[LocalCraft Backend] Launching Gunicorn on 0.0.0.0:8000..."
exec gunicorn config.wsgi:application \
  --bind 0.0.0.0:8000 \
  --worker-class gthread \
  --workers "${GUNICORN_WORKERS:-1}" \
  --threads "${GUNICORN_THREADS:-8}" \
  --timeout "${GUNICORN_TIMEOUT:-120}" \
  --max-requests "${GUNICORN_MAX_REQUESTS:-1000}" \
  --max-requests-jitter 100 \
  --access-logfile - \
  --error-logfile -
