FROM node:22-alpine
WORKDIR /app
COPY package.json *.js ./
COPY public ./public
ENV DATA_DIR=/data NODE_ENV=production
RUN mkdir /data && chown node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
CMD ["node", "server.js"]
