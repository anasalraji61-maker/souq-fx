# syntax=docker/dockerfile:1
# MATRIX — صورة نشر واحدة (S3): تبني ويب `src/` ثم تقدّمه من الخادم نفسه مع /legal/*.
#
#   docker build -f backend/Dockerfile -t matrix-app .
#   docker run -d -p 8110:8110 -v matrix-data:/data matrix-app
#
# سياق البناء هو **جذر المستودع** (‏`.dockerignore` يمنع .env والقواعد والاختبارات من الدخول).
# الإنتاج الكامل (Caddy + https تلقائي + قرص دائم) في `docker-compose.yml` بالجذر.

# ── 1) بناء واجهة الويب من src/ (Vite) ─────────────────────────────────────────────────────────
FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
COPY public ./public
RUN npm run build

# ── 2) الخادم (FastAPI) + الويب المبني + /data للقاعدة الدائمة ───────────────────────────────────
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    MATRIX_DB_PATH=/data/matrix.db \
    FRONTEND_DIST_DIR=/app/web

WORKDIR /app

# libgomp1: مطلوب لـ onnxruntime (piper-tts المحلي) على slim — اختياري للتشغيل الأساسي.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# الكود فقط (‏.dockerignore يستثني tests/venv/db/backups/audio_cache/__pycache__).
COPY backend/ ./
# الويب المبني (‏index.html + assets + legal/*) يُقدَّم من FRONTEND_DIST_DIR عبر spa_static.py.
COPY --from=web /web/dist ./web

RUN mkdir -p /data
VOLUME ["/data"]
EXPOSE 8110

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
    CMD ["python", "-c", "import sys,urllib.request; r=urllib.request.urlopen('http://127.0.0.1:8110/api/health', timeout=4); sys.exit(0 if r.status == 200 else 1)"]

# run_api.py: يستمع على 0.0.0.0:8110، ويقرأ MATRIX_FORWARDED_ALLOW_IPS لـX-Forwarded-For (Caddy في compose).
CMD ["python", "run_api.py"]
