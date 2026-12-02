FROM node:22-alpine
WORKDIR /app
RUN npm install --omit=dev --no-save pg@8.16.3 @aws-sdk/client-s3@3.750.0
COPY --chown=node:node index.html login.html landing.html server.mjs backup.mjs ./
USER node
ENV PORT=8080
EXPOSE 8080
CMD ["node","server.mjs"]
