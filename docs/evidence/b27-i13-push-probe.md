# B27-I13 推送探针（跨仓门控复核）

目的：核实 I13 合入后，向门户仓 `batch/27` 直接推送一次文档改动，是否会产生多余 Actions run、是否会把镜像推上 ACR。

- 时间：2026-12-03（CST）
- 基线：`batch/27` = 4326161（I13 已合，`push: ${{ github.ref == 'refs/heads/main' }}` 生效）
- 预期：`build.yml` 的 `on.push.branches` 只有 `main` 与 `feat/**`，`batch/27` 不在触发范围 → 新增 run 应为 **0**，ACR `portal` tag 不应新增

## 观察结果（2026-12-03，push 22d4835 之后观测 3 分钟）

- Actions：`GET /repos/BuleFACE/librechat-dsh/actions/runs?per_page=5` → 探针推送后 **新增 run = 0**（最近一条仍是 `47039874979 / push / feat/b27-i13-nopush-probe`，05:04:19Z）。
  结论：`batch/27` 不在 `on.push.branches` 内，文档推送不触发任何 workflow；比"只起一个 build run"更严。
- ACR：VM 上 `docker login` 后 `docker manifest inspect`
  - `dsh-agent/portal:v4` → rc=0（存在）
  - `dsh-agent/portal:v5` → rc=1（不存在）
  结论：tag 数量仍为 4（v1–v4），本次推送没有产出新 tag。

## 口径

`batch/27` 属于集成分支，既不发布也不构建；发布路径只有 `main` 一条。这就是 I13 要的门控效果。
