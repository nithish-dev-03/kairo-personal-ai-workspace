FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

RUN groupadd --system kairo && useradd --system --gid kairo kairo

RUN apt-get update && \
    apt-get install --no-install-recommends -y libpq5 && \
    rm -rf /var/lib/apt/lists/*

COPY backend/pyproject.toml backend/README.md backend/alembic.ini ./
COPY backend/alembic ./alembic
COPY backend/src ./src

RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir .

RUN chown -R kairo:kairo /app
USER kairo

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD sh -c "python -c \"import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:' + os.getenv('PORT', '8000') + '/api/v1/health/live', timeout=3)\""

# GitHub Actions runs `alembic upgrade head` before the Render deployment.
# The web process itself must not run migrations once per replica.
CMD ["sh", "-c", "uvicorn kairo_api.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
