# Build from the repository root:
#   docker build -f worker/Dockerfile -t fileora-worker .
FROM python:3.12-slim

ARG PDFCPU_VERSION=0.11.0
ARG VERAPDF_VERSION=1.28.1
ARG TARGETARCH=amd64

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    FILEORA_WORKER_ROOT=/tmp/fileora-worker \
    PATH="/opt/verapdf:/usr/local/bin:${PATH}"

RUN apt-get update && apt-get install -y --no-install-recommends \
        ghostscript \
        icc-profiles-free \
        qpdf \
        poppler-utils \
        libreoffice-writer \
        libreoffice-calc \
        libreoffice-impress \
        tesseract-ocr \
        tesseract-ocr-eng \
        libzbar0 \
        libgl1 \
        libglib2.0-0 \
        calibre \
        default-jre-headless \
        curl \
        unzip \
        ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# pdfcpu (Go binary) - PDF validation and processing helper
RUN arch="${TARGETARCH:-amd64}" \
    && curl -fsSL "https://github.com/pdfcpu/pdfcpu/releases/download/v${PDFCPU_VERSION}/pdfcpu_${PDFCPU_VERSION}_Linux_${arch}.tar.gz" -o /tmp/pdfcpu.tgz \
    && tar -xzf /tmp/pdfcpu.tgz -C /tmp \
    && cp "/tmp/pdfcpu_${PDFCPU_VERSION}_Linux_${arch}/pdfcpu" /usr/local/bin/pdfcpu \
    && chmod +x /usr/local/bin/pdfcpu \
    && rm -rf /tmp/pdfcpu* \
    || echo "pdfcpu binary download skipped; handler will report it unavailable"

# veraPDF (PDF/UA and PDF/A validation). Installed best-effort: the accessibility
# engine still runs its PyMuPDF structure checks if this download is unavailable.
RUN mkdir -p /tmp/verapdf /opt/verapdf \
    && curl -fsSL "https://software.verapdf.org/releases/verapdf-installer.zip" -o /tmp/verapdf.zip \
    && unzip -q /tmp/verapdf.zip -d /tmp/verapdf \
    && cd /tmp/verapdf \
    && installer_dir="$(find . -maxdepth 1 -type d -name 'verapdf-greenfield-*' | head -n 1)" \
    && if [ -n "$installer_dir" ]; then \
         cd "$installer_dir" \
         && printf '%s\n' '<?xml version="1.0" encoding="UTF-8"?>' '<AutomatedInstallation langpack="eng">' '<com.izforge.izpack.panels.htmlhello.HTMLHelloPanel id="welcome"/>' '<com.izforge.izpack.panels.target.TargetPanel id="install_dir"><installpath>/opt/verapdf</installpath></com.izforge.izpack.panels.target.TargetPanel>' '<com.izforge.izpack.panels.packs.PacksPanel id="sdk_pack_select"><pack index="0" name="veraPDF Greenfield" selected="true"/><pack index="1" name="veraPDF Documentation" selected="false"/><pack index="2" name="veraPDF Sample Plugins" selected="false"/></com.izforge.izpack.panels.packs.PacksPanel>' '<com.izforge.izpack.panels.install.InstallPanel id="install"/>' '<com.izforge.izpack.panels.finish.FinishPanel id="finish"/>' '</AutomatedInstallation>' > auto-install.xml \
         && (java -jar verapdf-izpack-installer.jar auto-install.xml >/tmp/verapdf-install.log 2>&1 || true) \
         && (ln -sf /opt/verapdf/verapdf /usr/local/bin/verapdf || true); \
       fi \
    && rm -rf /tmp/verapdf /tmp/verapdf.zip \
    || echo "veraPDF install skipped; handler will report it unavailable"

WORKDIR /app

COPY worker/requirements.txt worker/requirements.txt
COPY worker/requirements-engines.txt worker/requirements-engines.txt
RUN pip install --no-cache-dir -r worker/requirements.txt \
    && pip install --no-cache-dir -r worker/requirements-engines.txt

# Shared real studio engines (also executed by the Flask job runner).
COPY fileora/studio_engines.py ./worker/studio_engines.py
COPY worker ./worker

EXPOSE 8787
CMD ["uvicorn", "worker.main:app", "--host", "0.0.0.0", "--port", "8787"]
