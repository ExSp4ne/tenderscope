# Stage 1: сборка фронтенда
FROM node:20-slim AS frontend-builder
WORKDIR /src/frontend
ENV NODE_OPTIONS="--dns-result-order=ipv4first"
COPY frontend/package*.json ./
RUN npm install --no-audit --no-fund --maxsockets=4 --loglevel=info
COPY frontend/ ./
RUN npm run build

# Stage 2: сборка Go-бэкенда
FROM golang:1.26-bookworm AS backend-builder
WORKDIR /src/backend
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 GOOS=linux go build -o /out/tenderscope .

# Stage 3: финальный образ (Go + Python + статика React)
FROM python:3.11-slim
WORKDIR /app

COPY analyzer_bridge/requirements.txt /app/analyzer_bridge/requirements.txt
RUN pip install --no-cache-dir -r /app/analyzer_bridge/requirements.txt

COPY analyzer_bridge/ /app/analyzer_bridge/
COPY ml/ /app/ml/
COPY backend/certs/ /app/backend/certs/
COPY --from=backend-builder /out/tenderscope /app/backend/tenderscope
COPY --from=frontend-builder /src/frontend/dist /app/frontend/dist

RUN mkdir -p /data/tmp /data/uploads

WORKDIR /app/backend
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python3 -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/api/health', timeout=3)" || exit 1
CMD ["/app/backend/tenderscope"]
