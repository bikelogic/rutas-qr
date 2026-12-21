FROM python:3.13-slim

WORKDIR /app
ENV PYTHONPATH=/app/src \
    PYTHONUNBUFFERED=1 \
    PYTHONIOENCODING=utf-8 \
    HF_HUB_OFFLINE=1 \
    OMP_NUM_THREADS=2 \
    BIKELOGIC_TOKENIZER_PATH=/app/models/address_model4 \
    BIKELOGIC_GEOCODING_CACHE_PATH=/tmp/bikelogic/geocoding_cache.json

COPY cloud/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.9.1 \
    && pip install --no-cache-dir -r /app/requirements.txt

COPY src/ /app/src/
COPY cloud/config.py /app/src/config.py
COPY cloud/job.py cloud/storage_state.py /app/cloud/
COPY data/Poligons* /app/data/
RUN mkdir -p /app/models/address_model4 \
    && chown -R 65532:65532 /app/models /app/data
USER 65532:65532
ENTRYPOINT ["python", "/app/cloud/job.py"]
