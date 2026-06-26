# QueueStorm Investigator — slim, no-GPU, no model downloads. Image ~150MB.
FROM node:20-alpine

WORKDIR /app

# Install production deps only (express). Layer-cached on package*.json changes.
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev || npm install --omit=dev

# App source.
COPY src ./src

# The service reads PORT from the environment (Render/host injects it); default 8000.
ENV NODE_ENV=production
ENV PORT=8000
EXPOSE 8000

# Bind 0.0.0.0 is handled in server.js.
CMD ["node", "src/server.js"]
