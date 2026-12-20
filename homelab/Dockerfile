FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=1000:1000 . .
USER 1000:1000
ENV HOSTNAME=0.0.0.0 PORT=3000 NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
CMD ["node","server.js"]
