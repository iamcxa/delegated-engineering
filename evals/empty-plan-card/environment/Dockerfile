FROM node:22.23.4-bookworm
ENTRYPOINT []
RUN apt-get update && apt-get install -y --no-install-recommends git python3 curl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN arch="$(dpkg --print-architecture)" && curl -fsSL "https://github.com/spacedock-dev/spacedock/releases/download/v0.28.1/spacedock_0.28.1_linux_${arch}.tar.gz" | tar -xz -C /usr/local/bin spacedock
RUN git clone https://github.com/iamcxa/delegated-engineering.git /opt/de && git -C /opt/de checkout a8afcd1b
COPY setup.sh /tmp/setup.sh
RUN bash /tmp/setup.sh /opt/de /app
WORKDIR /app
