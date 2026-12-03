# B27-I13 推送探针（跨仓门控复核）

目的：核实 I13 合入后，向门户仓 `batch/27` 直接推送一次文档改动，是否会产生多余 Actions run、是否会把镜像推上 ACR。

- 时间：2026-12-03（CST）
- 基线：`batch/27` = 4326161（I13 已合，`push: ${{ github.ref == 'refs/heads/main' }}` 生效）
- 预期：`build.yml` 的 `on.push.branches` 只有 `main` 与 `feat/**`，`batch/27` 不在触发范围 → 新增 run 应为 **0**，ACR `portal` tag 不应新增

## 观察结果

待本轮推送后补记。
