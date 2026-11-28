# Debian-based, not Alpine: the library that tells voices apart ships for glibc systems.
FROM node:24-slim
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
# The two small open models that tell voices apart (about 35 MB). If they cannot be
# fetched the build still succeeds, and the app runs without voiceprints.
RUN node scripts/fetch-models.mjs
ENV PORT=8080
EXPOSE 8080
CMD ["node", "server.js"]
