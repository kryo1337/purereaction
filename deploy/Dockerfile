FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY build.mjs index.html reaction.wasm ./
COPY app ./app
COPY fonts ./fonts
COPY public ./public
RUN npm run build && gzip -9 -k dist/index.html

FROM nginx:alpine-slim
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist/ /usr/share/nginx/html/
EXPOSE 8080
