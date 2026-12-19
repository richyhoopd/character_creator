# The app for a server: the built web app and the API in one image. See "Put it online" in README.md.
FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts ./
COPY shared ./shared
COPY web ./web
RUN npm run build

FROM node:26-slim
ENV NODE_ENV=production BEHIND_PROXY=1
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY tsconfig.json hosted-content.json ./
COPY shared ./shared
COPY server ./server
COPY --from=build /app/dist ./dist
USER node
# Node itself, not npm: the signal to stop has to reach the app.
CMD ["node", "--import", "tsx", "server/main.ts", "--hosted"]
