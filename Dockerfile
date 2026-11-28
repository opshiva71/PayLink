# PayLink: one container serving the built frontend and the API (same origin, no CORS needed).
# Build:  docker build -t paylink \
#           --build-arg VITE_PAYLINK_TESTNET_ADDRESS=0x... --build-arg VITE_PAYLINK_TESTNET_DEPLOY_BLOCK=123 .
# Run:    docker run -p 3001:3001 -e DATABASE_URL=postgres://... -e VITE_PAYLINK_TESTNET_ADDRESS=0x... \
#           -e VITE_PAYLINK_TESTNET_DEPLOY_BLOCK=123 paylink
FROM oven/bun:1.3 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
# Public, non-secret values that are compiled into the frontend bundle.
ARG VITE_PAYLINK_NETWORK
ARG VITE_PAYLINK_TESTNET_ADDRESS
ARG VITE_PAYLINK_TESTNET_DEPLOY_BLOCK
ARG VITE_PAYLINK_MAINNET_ADDRESS
ARG VITE_PAYLINK_MAINNET_DEPLOY_BLOCK
ARG VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED
ARG VITE_API_BASE
ENV VITE_PAYLINK_NETWORK=$VITE_PAYLINK_NETWORK \
    VITE_PAYLINK_TESTNET_ADDRESS=$VITE_PAYLINK_TESTNET_ADDRESS \
    VITE_PAYLINK_TESTNET_DEPLOY_BLOCK=$VITE_PAYLINK_TESTNET_DEPLOY_BLOCK \
    VITE_PAYLINK_MAINNET_ADDRESS=$VITE_PAYLINK_MAINNET_ADDRESS \
    VITE_PAYLINK_MAINNET_DEPLOY_BLOCK=$VITE_PAYLINK_MAINNET_DEPLOY_BLOCK \
    VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED=$VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED \
    VITE_API_BASE=$VITE_API_BASE
RUN bun run build

FROM oven/bun:1.3
WORKDIR /app
ENV NODE_ENV=production SERVE_STATIC=true PORT=3001 TRUST_PROXY=true
COPY --from=build /app/package.json /app/bun.lock ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server ./server
COPY --from=build /app/src ./src
COPY --from=build /app/dist ./dist
COPY --from=build /app/tsconfig.json ./tsconfig.json
RUN mkdir -p /app/server/data && chown -R bun:bun /app/server/data
USER bun
EXPOSE 3001
# Liveness only (/health). Use /ready for load-balancer readiness: it also checks the database and RPC.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD bun -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["bun", "run", "server/index.ts"]
