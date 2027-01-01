
FROM python:3.12-slim

ARG TARGETARCH

ENV PYTHONUNBUFFERED=1
ENV PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Install system dependencies and Git
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        git \
        curl \
        ca-certificates \
        gnupg \
        tar \
    && rm -rf /var/lib/apt/lists/*

# Install Gitleaks
RUN set -eux; \
    case "${TARGETARCH:-amd64}" in \
        amd64) GITLEAKS_ARCH="linux_x64" ;; \
        arm64) GITLEAKS_ARCH="linux_arm64" ;; \
        *) echo "Unsupported architecture: ${TARGETARCH}"; exit 1 ;; \
    esac; \
    GITLEAKS_VERSION="8.30.1"; \
    curl -fsSL \
        "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_${GITLEAKS_ARCH}.tar.gz" \
        -o /tmp/gitleaks.tar.gz; \
    tar -xzf /tmp/gitleaks.tar.gz -C /usr/local/bin gitleaks; \
    chmod +x /usr/local/bin/gitleaks; \
    rm /tmp/gitleaks.tar.gz

# Install Trivy from its official Debian repository
RUN set -eux; \
    mkdir -p /usr/share/keyrings; \
    curl -fsSL https://aquasecurity.github.io/trivy-repo/deb/public.key \
        | gpg --dearmor -o /usr/share/keyrings/trivy.gpg; \
    echo "deb [signed-by=/usr/share/keyrings/trivy.gpg] https://aquasecurity.github.io/trivy-repo/deb generic main" \
        > /etc/apt/sources.list.d/trivy.list; \
    apt-get update; \
    apt-get install -y --no-install-recommends trivy; \
    rm -rf /var/lib/apt/lists/*

# Install Python dependencies
COPY backend/requirements.txt ./backend/requirements.txt

RUN pip install --no-cache-dir --timeout=600 --retries=10 \
    -r ./backend/requirements.txt

# Install Semgrep CLI
RUN pip install --no-cache-dir semgrep

# Copy backend application and configuration
COPY backend/ ./backend/
COPY alembic.ini ./alembic.ini

# Copy custom Semgrep rules
COPY infrastructure/semgrep-rules/ ./infrastructure/semgrep-rules/

# Verify scanner and Git installations
RUN git --version \
    && gitleaks version \
    && trivy --version \
    && semgrep --version

EXPOSE 8000

CMD ["python", "-m", "uvicorn", "app.main:app", "--app-dir", "backend", "--host", "0.0.0.0", "--port", "8000"]
