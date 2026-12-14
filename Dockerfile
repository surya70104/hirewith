FROM node:22-alpine
WORKDIR /app
COPY server.js package.json ./
COPY public ./public
ENV HOST=0.0.0.0 PORT=8787 HIRING_DATA=/data
VOLUME /data
EXPOSE 8787
CMD ["node", "server.js"]
