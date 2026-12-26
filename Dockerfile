FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci
COPY web web
RUN npm run build
# Leave only what the server needs at run time.
RUN rm -rf node_modules && npm ci --omit=dev -w server

FROM node:22-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 DATA_DIR=/data
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY server/package.json server/
COPY server/src server/src
COPY catalog/catalog.json catalog/
COPY --from=build /app/web/dist web/dist
# The ejabberd image runs as 9000 too, so both can write ejabberd.yml.
RUN mkdir /data && chown 9000:9000 /data
USER 9000:9000
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
CMD ["node", "server/src/index.ts"]
