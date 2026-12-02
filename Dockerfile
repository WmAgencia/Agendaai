FROM node:22-alpine
WORKDIR /app
RUN npm install --omit=dev --no-save pg@8.16.3
COPY --chown=node:node index.html login.html server.mjs ./
USER node
ENV PORT=8080
EXPOSE 8080
CMD ["node","server.mjs"]
