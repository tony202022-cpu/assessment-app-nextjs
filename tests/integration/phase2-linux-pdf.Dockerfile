FROM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530
RUN apt-get update && apt-get install -y --no-install-recommends \
    libnss3 libatk1.0-0 libatk-bridge2.0-0 libx11-6 libxcomposite1 \
    libxdamage1 libxext6 libxfixes3 libxrandr2 libgbm1 libasound2 libdrm2 \
    libpango-1.0-0 libcups2 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /work
CMD ["node", "tests/integration/phase2-linux-arabic-pdf.mjs"]
