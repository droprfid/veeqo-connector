FROM node:20-slim

WORKDIR /app

# tsx is a runtime dependency so we run the TypeScript sources directly.
COPY package.json ./
RUN npm install --omit=dev

COPY tsconfig.json ./
COPY src ./src

ENV NODE_ENV=production
EXPOSE 3000

CMD ["npx", "tsx", "src/index.ts"]
