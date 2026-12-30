
FROM python:3.12-slim

# Install Git and Docker CLI for repository cloning and scanner execution
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        git \
        docker.io \
    && rm -rf /var/lib/apt/lists/*

# Set project working directory
WORKDIR /app

# Install Python dependencies
COPY backend/requirements.txt ./backend/requirements.txt

RUN pip install --no-cache-dir --timeout=600 --retries=10 -r ./backend/requirements.txt

# Copy backend application and Alembic configuration
COPY backend/ ./backend/
COPY alembic.ini ./alembic.ini

# Copy custom Semgrep rules
COPY infrastructure/semgrep-rules/ ./infrastructure/semgrep-rules/

# Expose FastAPI port
EXPOSE 8000

# Start FastAPI
CMD ["python", "-m", "uvicorn", "app.main:app", "--app-dir", "backend", "--host", "0.0.0.0", "--port", "8000"]
