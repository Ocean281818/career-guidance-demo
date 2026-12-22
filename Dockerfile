FROM node:22-alpine AS web-builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# CloudCone checks out sources with umask 077. Vite preserves public file modes.
# Only the compiled, publicly served site needs to be readable by nginx.
RUN npm run build && chmod -R a+rX /app/dist

FROM python:3.12-slim AS api
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
    && mkdir -p /app/data /app/uploads \
    && chown 10001:10001 /app/data /app/uploads
COPY --chown=10001:10001 backend/app ./app
USER 10001:10001
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]

FROM nginx:stable-alpine AS web
COPY --from=web-builder /app/dist /usr/share/nginx/html
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
