FROM node:22-alpine
WORKDIR /app

COPY mcp-app/package*.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm install --omit=dev

COPY mcp-app ./

EXPOSE 3004
CMD ["npm", "run", "start"]
