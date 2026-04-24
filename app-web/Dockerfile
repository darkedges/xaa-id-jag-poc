FROM node:22-alpine
WORKDIR /app

COPY app-web/package*.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci

COPY app-web ./
RUN --mount=type=cache,target=/root/.npm \
    npm run build

EXPOSE 3000
CMD ["npm", "run", "start"]
