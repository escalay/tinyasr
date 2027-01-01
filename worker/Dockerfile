FROM python:3.12-slim-bookworm@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2
LABEL org.opencontainers.image.source="https://github.com/escalay/tinyasr-stack" \
      org.opencontainers.image.title="TinyASR Stack speech worker"
ENV PYTHONDONTWRITEBYTECODE=1 HF_HUB_DISABLE_TELEMETRY=1 HF_HUB_DISABLE_XET=1 OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=1
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 ca-certificates && useradd --create-home --uid 1000 speech
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY *.py ./
RUN python -m unittest
USER speech
EXPOSE 9010
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s CMD ["python","-c","import urllib.request;urllib.request.urlopen('http://127.0.0.1:9010/health',timeout=4)"]
CMD ["uvicorn","server:app","--host","0.0.0.0","--port","9010","--no-access-log"]
