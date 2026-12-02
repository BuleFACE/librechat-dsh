# 25 批 2-3：基础镜像切 ACR 自存 base-node（与主仓同步，DaoCloud 退役）。
# 25 批 · portal（LibreChat api + 已构建 client）云构建镜像 · 嵌套仓根上下文适配版
# 与主仓 deploy/docker/portal.Dockerfile 的唯一差异：构建上下文由「主仓根」变为「嵌套仓根」，
#   故 `COPY packages/portal/librechat/ ./` 改为 `COPY . ./`；其余历轮修复逐条保留。
# 上下文洁净依赖嵌套仓既有 .dockerignore（已含 **/node_modules、**/.git 等）；云端 checkout 无本地产物。
FROM crpi-93ikroyfx4jxaoyi.cn-beijing.personal.cr.aliyuncs.com/dsh-agent/base-node:24-bookworm-slim AS build
WORKDIR /repo
# 嵌套仓根即 librechat 源码根：整树 COPY 后 npm ci（workspaces 要求全部 package.json 在场）
COPY . ./
# xlsx 依赖 file:../../../../vendor/sheetjs-ce-0.20.3.tgz → 容器内 /vendor；用仓内 vendor 副本补齐
RUN mkdir -p /vendor && cp vendor/sheetjs-ce-0.20.3.tgz /vendor/sheetjs-ce-0.20.3.tgz
RUN npm ci --no-audit --no-fund
RUN npm run build:packages \
 && npm run build:client \
 && npm prune --omit=dev --no-audit --no-fund

FROM crpi-93ikroyfx4jxaoyi.cn-beijing.personal.cr.aliyuncs.com/dsh-agent/base-node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
# COPY --from 源路径以阶段根解析 → 绝对路径 /repo/...
COPY --from=build --chown=node:node /repo/node_modules ./node_modules
COPY --from=build --chown=node:node /repo/api ./api
COPY --from=build --chown=node:node /repo/client/dist ./client/dist
COPY --from=build --chown=node:node /repo/packages ./packages
COPY --from=build --chown=node:node /repo/config ./config
COPY --from=build --chown=node:node /repo/vendor ./vendor
COPY --from=build --chown=node:node /repo/package.json ./package.json
COPY --from=build --chown=node:node /repo/librechat.yaml ./librechat.yaml
# winston daily-rotate 启动即 mkdir /app/logs；预建可写目录并整体 chown（logs/images）
RUN mkdir -p /app/logs /app/images && chown -R node:node /app
# 24 批裁决：ENV_CLEAN 断言烤进构建期（.env 若入层即构建失败）
RUN test ! -e /app/.env && test ! -e /app/config/.env && echo ENV_CLEAN_BAKED
USER node
EXPOSE 3080
# 运行配置全 env：PORT/HOST/DSH_PLATFORM_BASEURL/DSH_PLATFORM_INTERNAL_TOKEN/DSH_C7_INTERNAL_TOKEN/DSH_PLATFORM_ADMIN_TOKEN/MONGO_URI 等
CMD ["node", "api/server/index.js"]
