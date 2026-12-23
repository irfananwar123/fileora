# Build from the repository root:
#   docker build -f worker/Dockerfile -t fileora-worker .
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    FILEORA_WORKER_ROOT=/tmp/fileora-worker

RUN apt-get update && apt-get install -y --no-install-recommends \
        ghostscript \
        qpdf \
        libreoffice \
        poppler-utils \
        tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY worker/requirements.txt worker/requirements.txt
COPY worker/requirements-engines.txt worker/requirements-engines.txt
RUN pip install --no-cache-dir -r worker/requirements.txt \
    && pip install --no-cache-dir -r worker/requirements-engines.txt

COPY worker ./worker

EXPOSE 8787
CMD ["uvicorn", "worker.main:app", "--host", "0.0.0.0", "--port", "8787"]
