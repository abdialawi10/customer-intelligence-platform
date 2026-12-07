# One container: builds the React frontend, downloads the public datasets, runs
# the analytics pipeline, and serves API + frontend with FastAPI on $PORT.

# ---- 1. frontend build ------------------------------------------------------
FROM node:20-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# Same-origin API: leave VITE_API_URL empty.
RUN npm run build

# ---- 2. python runtime + pipeline -----------------------------------------
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY pipeline/ pipeline/
COPY backend/ backend/
COPY reports/ reports/
COPY scripts/ scripts/
COPY frontend/public/ frontend/public/
# Download raw data (~85 MB), build the database and model (~5 minutes), render the report.
RUN python -m pipeline.build_all --download && python -m reports.build_report && rm -rf data/raw/*
COPY --from=web /web/dist frontend/dist
RUN useradd --create-home app && chown -R app /app
USER app
EXPOSE 8000
CMD ["sh", "-c", "uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
