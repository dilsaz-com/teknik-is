FROM node:24-alpine
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --chown=node:node package.json ./
RUN mkdir -p /app/data && chown node:node /app/data
COPY --chown=node:node migrations ./migrations
COPY --chown=node:node catalog ./catalog
COPY --chown=node:node src ./src
COPY --chown=node:node public ./public
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node test ./test
USER node
RUN npm run validate && npm test
EXPOSE 8080
CMD ["node", "src/server.js"]
