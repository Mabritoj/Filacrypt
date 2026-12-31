# One image per agent, from the same file:
#   docker build -f agents/Dockerfile --build-arg AGENT=filament -t filament .   (from webapp/)
# AgentCore Runtime only runs arm64. The bundle is plain JavaScript, so it can be made on any machine.
FROM --platform=$BUILDPLATFORM public.ecr.aws/docker/library/node:24-slim AS build
WORKDIR /webapp
COPY agents/package.json agents/package-lock.json agents/
RUN npm ci --prefix agents
COPY tsconfig.json ./
COPY layers/common/src layers/common/src
COPY agents agents
RUN npm run build --prefix agents

FROM public.ecr.aws/docker/library/node:24-slim
ARG AGENT
WORKDIR /app
COPY --from=build /webapp/agents/dist/${AGENT}.cjs server.cjs
ENV NODE_ENV=production
USER node
EXPOSE 9000
CMD ["node", "server.cjs"]
