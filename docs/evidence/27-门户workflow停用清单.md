# B27-I12 · 门户仓上游 workflow 停用清单

> 关联 issue：BuleFACE/dsh-platform#18（批负责人补充评论 id=7360103269「批负责人补充验收」）
> 操作对象：门户仓 `BuleFACE/librechat-dsh`（private，默认分支 `main`）
> 操作日期：2026-12-03
> 输入基线：主仓 `docs/evidence/27-上游workflow状态.md`（B27-I07 产出，42 个 workflow 名单 / 状态 / 触发条件）
> 操作方式：仅通过 GitHub REST API 切换 workflow 启停状态；**未删除任何 workflow 文件，未修改任何 workflow 文件内容**；自有 `.github/workflows/build.yml`（name `portal-image-build`）一行未动、保持 `active`。

## 一、结论

- 改前：`total_count=42`，42 个全部 `active`。
- 改后：`total_count=42`（**停用不改变 workflow 文件总数**），**`active=1`**（仅剩 `build.yml` / `portal-image-build`），`disabled_manually=41`。
- 保留的唯一启用项：`.github/workflows/build.yml` → name `portal-image-build` → 状态 `active`。
- 口径说明：补充验收第 1 条曾写「期望改后 total ≤5」。本次按 issue 红线「不批量删 41 个 workflow 文件」执行；停用不减少 `total_count`。若要让 `total_count ≤5` 需删除对应 workflow 文件，属不可逆操作，留待批负责人裁决。本次达成的口径是 **enabled(active)=1**。

## 二、验收命令与改前 / 改后全量快照

### 2.1 命令

```powershell
. 'C:\Users\MR\AppData\Local\Doubao\User Data\Profile 3\.doubao\agent_mode\workspace\b27\ghapi.ps1'
# 改前 / 改后各取一次全量清单
Invoke-GH -Path '/repos/BuleFACE/librechat-dsh/actions/workflows?per_page=100'
# 逐条停用（除 build.yml）
Invoke-GH -Path '/repos/BuleFACE/librechat-dsh/actions/workflows/<id>/disable' -Method PUT
```

### 2.2 改前快照（`total_count=42`，`active=42`）

```text
active       | Lint for accessibility issues                 | .github/workflows/a11y.yml
active       | Integration Tests                             | .github/workflows/agents-integration-tests.yml
active       | Backend Unit Tests                            | .github/workflows/backend-review.yml
active       | portal-image-build                            | .github/workflows/build.yml
active       | Cache Integration Tests                       | .github/workflows/cache-integration-tests.yml
active       | Change Quality                                | .github/workflows/change-quality.yml
active       | Channel Gateway                               | .github/workflows/channel-gateway.yml
active       | Publish `@librechat/client` to NPM            | .github/workflows/client.yml
active       | Codegraph E2E Vote Gate                       | .github/workflows/codegraph-e2e-vote-gate.yml
active       | Codegraph E2E Votes                           | .github/workflows/codegraph-e2e-votes.yml
active       | Codegraph Select (observe)                    | .github/workflows/codegraph-select.yml
active       | Publish `librechat-data-provider` to NPM      | .github/workflows/data-provider.yml
active       | Publish `@librechat/data-schemas` to NPM      | .github/workflows/data-schemas.yml
active       | Docker Dev Branch Images Build                | .github/workflows/dev-branch-images.yml
active       | Docker Dev Images Build                       | .github/workflows/dev-images.yml
active       | Docker Dev Staging Images Build               | .github/workflows/dev-staging-images.yml
active       | Reusable Docker Publish                       | .github/workflows/docker-publish.yml
active       | Docker Build Smoke Tests                      | .github/workflows/docker-smoke.yml
active       | Database Contract Quality                     | .github/workflows/favorites-quality.yml
active       | Frontend Unit Tests                           | .github/workflows/frontend-review.yml
active       | Frontend Windows Tests                        | .github/workflows/frontend-windows-nightly.yml
active       | Build Helm Charts on Tag                      | .github/workflows/helmcharts.yml
active       | Langfuse Fanout                               | .github/workflows/langfuse-fanout.yml
active       | Lighthouse CI                                 | .github/workflows/lighthouse.yml
active       | Sync Locize Translations & Create Translation PR | .github/workflows/locize-i18n-sync.yml
active       | Publish Latest Stable Release Images (Manual Dispatch) | .github/workflows/main-image-workflow.yml
active       | Merge Gate Tests                              | .github/workflows/merge-gate-tests.yml
active       | Merge Gate                                    | .github/workflows/merge-gate.yml
active       | Bombadil Property Exploration                 | .github/workflows/playwright-bombadil.yml
active       | Playwright E2E Tests                          | .github/workflows/playwright-mock.yml
active       | Playwright Shard Timings                      | .github/workflows/playwright-timings.yml
active       | Retarget PRs to dev                           | .github/workflows/pr-retarget-dev.yml
active       | Promote Dev to Main                           | .github/workflows/promote-main.yml
active       | Main Promotion Policy Tests                   | .github/workflows/promotion-tests.yml
active       | Quality Decision                              | .github/workflows/quality-decision.yml
active       | Sync README Translations                      | .github/workflows/readme-translate.yml
active       | Repository Safety                             | .github/workflows/repository-safety.yml
active       | Retry Failed Docker Builds                    | .github/workflows/retry-docker-builds.yml
active       | Static Checks                                 | .github/workflows/static-checks.yml
active       | Sync Helm Chart Tags                          | .github/workflows/sync-helm-chart-tags.yml
active       | Docker Images Build on Tag                    | .github/workflows/tag-images.yml
active       | Native Workspace Acceptance                   | .github/workflows/workspace-acceptance.yml
```

### 2.3 改后快照（`total_count=42`，`active=1`，`disabled_manually=41`）

```text
disabled_manually  | Lint for accessibility issues                 | .github/workflows/a11y.yml
disabled_manually  | Integration Tests                             | .github/workflows/agents-integration-tests.yml
disabled_manually  | Backend Unit Tests                            | .github/workflows/backend-review.yml
active             | portal-image-build                            | .github/workflows/build.yml
disabled_manually  | Cache Integration Tests                       | .github/workflows/cache-integration-tests.yml
disabled_manually  | Change Quality                                | .github/workflows/change-quality.yml
disabled_manually  | Channel Gateway                               | .github/workflows/channel-gateway.yml
disabled_manually  | Publish `@librechat/client` to NPM            | .github/workflows/client.yml
disabled_manually  | Codegraph E2E Vote Gate                       | .github/workflows/codegraph-e2e-vote-gate.yml
disabled_manually  | Codegraph E2E Votes                           | .github/workflows/codegraph-e2e-votes.yml
disabled_manually  | Codegraph Select (observe)                    | .github/workflows/codegraph-select.yml
disabled_manually  | Publish `librechat-data-provider` to NPM      | .github/workflows/data-provider.yml
disabled_manually  | Publish `@librechat/data-schemas` to NPM      | .github/workflows/data-schemas.yml
disabled_manually  | Docker Dev Branch Images Build                | .github/workflows/dev-branch-images.yml
disabled_manually  | Docker Dev Images Build                       | .github/workflows/dev-images.yml
disabled_manually  | Docker Dev Staging Images Build               | .github/workflows/dev-staging-images.yml
disabled_manually  | Reusable Docker Publish                       | .github/workflows/docker-publish.yml
disabled_manually  | Docker Build Smoke Tests                      | .github/workflows/docker-smoke.yml
disabled_manually  | Database Contract Quality                     | .github/workflows/favorites-quality.yml
disabled_manually  | Frontend Unit Tests                           | .github/workflows/frontend-review.yml
disabled_manually  | Frontend Windows Tests                        | .github/workflows/frontend-windows-nightly.yml
disabled_manually  | Build Helm Charts on Tag                      | .github/workflows/helmcharts.yml
disabled_manually  | Langfuse Fanout                               | .github/workflows/langfuse-fanout.yml
disabled_manually  | Lighthouse CI                                 | .github/workflows/lighthouse.yml
disabled_manually  | Sync Locize Translations & Create Translation PR | .github/workflows/locize-i18n-sync.yml
disabled_manually  | Publish Latest Stable Release Images (Manual Dispatch) | .github/workflows/main-image-workflow.yml
disabled_manually  | Merge Gate Tests                              | .github/workflows/merge-gate-tests.yml
disabled_manually  | Merge Gate                                    | .github/workflows/merge-gate.yml
disabled_manually  | Bombadil Property Exploration                 | .github/workflows/playwright-bombadil.yml
disabled_manually  | Playwright E2E Tests                          | .github/workflows/playwright-mock.yml
disabled_manually  | Playwright Shard Timings                      | .github/workflows/playwright-timings.yml
disabled_manually  | Retarget PRs to dev                           | .github/workflows/pr-retarget-dev.yml
disabled_manually  | Promote Dev to Main                           | .github/workflows/promote-main.yml
disabled_manually  | Main Promotion Policy Tests                   | .github/workflows/promotion-tests.yml
disabled_manually  | Quality Decision                              | .github/workflows/quality-decision.yml
disabled_manually  | Sync README Translations                      | .github/workflows/readme-translate.yml
disabled_manually  | Repository Safety                             | .github/workflows/repository-safety.yml
disabled_manually  | Retry Failed Docker Builds                    | .github/workflows/retry-docker-builds.yml
disabled_manually  | Static Checks                                 | .github/workflows/static-checks.yml
disabled_manually  | Sync Helm Chart Tags                          | .github/workflows/sync-helm-chart-tags.yml
disabled_manually  | Docker Images Build on Tag                    | .github/workflows/tag-images.yml
disabled_manually  | Native Workspace Acceptance                   | .github/workflows/workspace-acceptance.yml
```

## 三、停用明细（41 条）

理由列统一说明：以下均为上游 LibreChat 带入的 CI / 测试 / 发布 / 定时 / 可复用 workflow；在本 private 仓内无对应运行条件，PR / push / 定时触发后必然失败（PR #1 实测 `Playwright E2E` / `Static Checks` / `Docker Build Smoke Tests` 均 failure），既消耗 2000 分钟/月私有 Actions 额度，又把本仓 PR 拖成 `unstable`。本次**只停用、不删文件**，可逐条恢复。

| # | workflow id | 文件 | name | 改前 | 改后 | 理由 | 回滚方式 |
|---|---|---|---|---|---|---|---|
| 1 | 438480887 | .github/workflows/a11y.yml | Lint for accessibility issues | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480887/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 2 | 438480888 | .github/workflows/agents-integration-tests.yml | Integration Tests | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480888/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 3 | 438480889 | .github/workflows/backend-review.yml | Backend Unit Tests | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480889/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 4 | 438480893 | .github/workflows/cache-integration-tests.yml | Cache Integration Tests | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480893/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 5 | 438480895 | .github/workflows/change-quality.yml | Change Quality | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480895/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 6 | 438480898 | .github/workflows/channel-gateway.yml | Channel Gateway | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480898/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 7 | 438480902 | .github/workflows/client.yml | Publish `@librechat/client` to NPM | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480902/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 8 | 438480903 | .github/workflows/codegraph-e2e-vote-gate.yml | Codegraph E2E Vote Gate | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480903/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 9 | 438480904 | .github/workflows/codegraph-e2e-votes.yml | Codegraph E2E Votes | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480904/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 10 | 438480905 | .github/workflows/codegraph-select.yml | Codegraph Select (observe) | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480905/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 11 | 438480908 | .github/workflows/data-provider.yml | Publish `librechat-data-provider` to NPM | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480908/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 12 | 438480910 | .github/workflows/data-schemas.yml | Publish `@librechat/data-schemas` to NPM | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480910/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 13 | 438480912 | .github/workflows/dev-branch-images.yml | Docker Dev Branch Images Build | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480912/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 14 | 438480914 | .github/workflows/dev-images.yml | Docker Dev Images Build | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480914/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 15 | 438480916 | .github/workflows/dev-staging-images.yml | Docker Dev Staging Images Build | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480916/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 16 | 438480919 | .github/workflows/docker-publish.yml | Reusable Docker Publish | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480919/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 17 | 438480920 | .github/workflows/docker-smoke.yml | Docker Build Smoke Tests | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480920/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 18 | 438480921 | .github/workflows/favorites-quality.yml | Database Contract Quality | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480921/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 19 | 438480922 | .github/workflows/frontend-review.yml | Frontend Unit Tests | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480922/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 20 | 438480923 | .github/workflows/frontend-windows-nightly.yml | Frontend Windows Tests | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480923/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 21 | 438480925 | .github/workflows/helmcharts.yml | Build Helm Charts on Tag | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480925/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 22 | 438480928 | .github/workflows/langfuse-fanout.yml | Langfuse Fanout | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480928/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 23 | 438480929 | .github/workflows/lighthouse.yml | Lighthouse CI | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480929/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 24 | 438480931 | .github/workflows/locize-i18n-sync.yml | Sync Locize Translations & Create Translation PR | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480931/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 25 | 438480932 | .github/workflows/main-image-workflow.yml | Publish Latest Stable Release Images (Manual Dispatch) | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480932/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 26 | 438480935 | .github/workflows/merge-gate-tests.yml | Merge Gate Tests | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480935/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 27 | 438480937 | .github/workflows/merge-gate.yml | Merge Gate | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480937/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 28 | 438480938 | .github/workflows/playwright-bombadil.yml | Bombadil Property Exploration | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480938/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 29 | 438480941 | .github/workflows/playwright-mock.yml | Playwright E2E Tests | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480941/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 30 | 438480944 | .github/workflows/playwright-timings.yml | Playwright Shard Timings | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480944/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 31 | 438480947 | .github/workflows/pr-retarget-dev.yml | Retarget PRs to dev | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480947/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 32 | 438480952 | .github/workflows/promote-main.yml | Promote Dev to Main | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480952/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 33 | 438480955 | .github/workflows/promotion-tests.yml | Main Promotion Policy Tests | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480955/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 34 | 438480956 | .github/workflows/quality-decision.yml | Quality Decision | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480956/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 35 | 438480957 | .github/workflows/readme-translate.yml | Sync README Translations | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480957/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 36 | 438480960 | .github/workflows/repository-safety.yml | Repository Safety | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480960/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 37 | 438480963 | .github/workflows/retry-docker-builds.yml | Retry Failed Docker Builds | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480963/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 38 | 438480965 | .github/workflows/static-checks.yml | Static Checks | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480965/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 39 | 438480966 | .github/workflows/sync-helm-chart-tags.yml | Sync Helm Chart Tags | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480966/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 40 | 438480968 | .github/workflows/tag-images.yml | Docker Images Build on Tag | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480968/enable；或网页 Actions 页选该 workflow → Enable workflow |
| 41 | 438480969 | .github/workflows/workspace-acceptance.yml | Native Workspace Acceptance | active | disabled_manually | 上游带入；本仓无运行条件，触发即失败、烧额度并拖 unstable；本次仅停用 | API PUT /repos/BuleFACE/librechat-dsh/actions/workflows/438480969/enable；或网页 Actions 页选该 workflow → Enable workflow |

### 保留项（未停用，不涉及回滚）

| 文件 | name | 改前 | 改后 | 说明 |
|---|---|---|---|---|
| `.github/workflows/build.yml` | portal-image-build | active | active | 自有 portal 镜像云构建，必须保留；本次一行未动 |

## 四、回滚总述

- **API 逐条恢复**：`PUT /repos/BuleFACE/librechat-dsh/actions/workflows/<workflow_id>/enable`（`workflow_id` 可取上表 id 或文件名）。
- **网页路径**：仓库 → `Actions` → 左侧选中目标 workflow → 右上 `···` / `Enable workflow`。
- **批量回滚**：对照第三节「改前 = active」列逐条 enable；各 workflow 原始触发条件见 I07 文档第三节明细表。

## 五、边界与未碰项

- 未碰：分支保护、Secrets、collaborator、仓库可见性；未推 `main`，未合并任何 PR。
- 未改任何源码与主仓文件；`.github/workflows/` 下文件内容零改动。
- **构建能力验证**：改后推临时 `feat/**` 分支（`feat/b27-i12-build-probe`）触发一次真实 portal 构建，run `46981837686`，`conclusion=success`，新 tag `portal:v4`（`run_number=4`，digest `sha256:3599fa4ae065fb6cb429c8a0be7e11412ba44776c52d3804be0c5c370e8b5067`）；临时分支已删除（本地 + 远端）。

