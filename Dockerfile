FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 ASTRO_TELEMETRY_DISABLED=1 PAYLOAD_TELEMETRY_DISABLED=true
COPY package*.json ./
RUN --mount=type=cache,target=/root/.npm if [ -f package-lock.json ]; then npm ci --no-fund --no-audit; else npm install --no-fund --no-audit; fi

FROM dependencies AS app
COPY . .
# The app serves the static export in out/. Keep the Next.js compiler cache
# out of both the runtime image and the retained build layer.
RUN npm run build && node -e "require('node:fs').rmSync('/app/.next',{recursive:true,force:true})"
ENV NODE_ENV=production
USER node
CMD ["node","server/main.ts"]

FROM node:24-bookworm-slim AS engine
RUN arch=$(dpkg --print-architecture); case "$arch" in amd64) arch=x64;; arm64) arch=arm64;; *) exit 1;; esac && \
  npm install --prefix /opt/engine --no-fund --no-audit --ignore-scripts node-linux-${arch}@24.22.3 && \
  cp /opt/engine/node_modules/node-linux-${arch}/bin/node /opt/node

FROM app AS release
COPY --from=engine /opt/node /usr/local/bin/node
RUN node --version
