FROM node:24-alpine AS build
WORKDIR /app/admin-panel-frontend
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY scripts/prepare-studio-asr-assets.mjs scripts/prepare-studio-asr-assets.mjs
ARG VITE_STUDIO_ASR_QUALIFIED=0
RUN if [ "$VITE_STUDIO_ASR_QUALIFIED" = "1" ]; then pnpm prepare:studio-asr; fi
COPY . ./
COPY fixtures/blog-body-conformance.json /app/fixtures/blog-body-conformance.json
RUN VITE_STUDIO_ASR_QUALIFIED="$VITE_STUDIO_ASR_QUALIFIED" pnpm build

FROM nginx:1.29-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/admin-panel-frontend/dist/ /usr/share/nginx/html/admin/
EXPOSE 8080
