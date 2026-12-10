FROM node:22-alpine
WORKDIR /app
COPY server.mjs ./
ENV DATA_DIR=/data PORT=8790 HOST=0.0.0.0
VOLUME ["/data"]
EXPOSE 8790
USER node
CMD ["node", "server.mjs"]
