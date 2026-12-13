FROM node:24-trixie-slim AS dependencies
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY package.json yarn.lock ./
RUN test "$(yarn --version)" = 1.22.22 \
    && yarn install --frozen-lockfile --production=true --non-interactive \
    && yarn cache clean

FROM node:24-trixie-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json LICENSE ./
COPY bin/ ./bin/
COPY src/ ./src/
COPY datasets/generate-synthetic.cjs ./datasets/generate-synthetic.cjs
COPY datasets/synthetic/ ./datasets/synthetic/
RUN chmod -R a+rX /app/src /app/bin /app/datasets
USER node
RUN mkdir -p /home/node/.ssh && chmod 0700 /home/node/.ssh
RUN node -e "require('sqlite3')"
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/').then(r => { if (!r.ok) process.exitCode = 1 }).catch(() => { process.exitCode = 1 })"]
CMD ["node", "bin/www"]
