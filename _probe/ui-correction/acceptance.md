# 验收汇总表 · DSH Agent 门户 UI 纠偏（acceptance）

- 工作树：`D:\DoubaoRepo\wt-portal-ui`，分支 `feat/dsh-presets-plugins`，**未 push**。
- 基线：`072f905d7`；既有提交链（新→旧）：`2a88794e9`（色板落地 + 包产物 worktree 内重建）、`2fdd925d1`（偏好持久化）、`ffad37c72`（Logo）、`e0bb95da6`（工作区下载）、`4f9417683`（三态）、`1fd48e6ab`（插件/预设/内置下线）。
- 本轮（真联调终验 A~F）代码修补与本文件更新**分开提交**；`dist/`、`.tmp/` 及 `_probe/` 下证据 JSON / 日志 / 启动器均 gitignored，不进提交；本验收表（`acceptance.md`）作为唯一强制跟踪的探针交付物单独提交。
- 运行实例（验完状态）：
  - **预览门户 3081（pid 4484，保留运行，留给 Owner 登录）**：`http://127.0.0.1:3081`，`NODE_ENV=production`，工作目录 worktree 根，启动口径 `node api/server/index.js`，上游指向本机复核实例 3101；日志 `_probe/ui-correction/preview-3081.out.log` / `.err.log`，启动器 `start-3081-preview.ps1`。账号：`admin@local.dev` / `smoke@local.dev`（密码见服务端凭据，不随本汇总下发）。
  - **本机复核平台 3101（pid 29712，本轮支撑证据）**：`http://127.0.0.1:3101`，日志 `platform-3101.out.log` / `.err.log`，启动器 `start-platform-3101.ps1`。
  - **受保护，未重启/未结束**：3080（pid 8188）、3100（pid 37548）、27017（mongod）。
- 未触碰：`packages/desktop`、`scripts/desktop`、`delivery/`、192.168.11.x；未 `npm/bun install`，未改 lockfile。
- 证据目录：本文件同目录（`_probe/ui-correction/`，gitignored，不进提交）。本机 GUI 自动化不可用，除接口原始响应 / sha256 / 产物 grep / 代码断言外，页面视觉呈现由 Owner 亲看。

> 本轮终验口径：早期探针留下的"上游未实现 / 404"结论已作废。平台侧接口在 3100/3101 已在线，下列 A~E 均以 3101（本机复核实例）直连 + 3081 门户代理两条链路的原始请求/响应为准。3100 因受保护不重启，其两个环境级缺陷（nonce 状态目录 EPERM、审计内存缓冲未开）无法在不动进程前提下修复，相关 bind/审计证据在 3101 复核，见第 5 节。

## 1. 分批验收结论总览

| # | 需求批次 | 结论 | 一句话依据 |
|---|---|---|---|
| 1 | 内置项关闭（提示词/记忆/书签/多会话/agents/parameters/presets 界面与权限） | **通过**（服务端与权限位实证；视觉未截图） | roles 权限位全 false + 两角色服务端 403 + startupConfig 界面开关 false |
| 2 | 预设：清单 / `dsh-preset-*` 别名 / 出站 `conversation_id` 注入 / 预设贯通真链路 | **部分通过**（B 清单与别名 **通过**；C 贯通 **部分通过**） | 门户 `/api/dsh/presets` 200、模型分组含 `dsh-preset-general`；平台直连一轮带预设对话命中审计 `preset.apply`（source=model），对照轮无新增；门户 `/api/ask` 全量 SSE 回放本轮未重跑 |
| 3 | 全局插件页 + 会话内插件面板（清单 / 全局启停 / 鉴权 / 会话 bind 真链路） | **部分通过**（A 全局 **通过**；D 会话 bind **部分通过**） | 清单 200 含 agent-memory；admin 启停转发 + 审计两行命中；smoke 启停 403；会话 bind patchGeneration 1→4 递增、审计两行命中；跨层主体对齐（facade 句柄主体 vs JWT 主体）存在残留 |
| 4 | 运行形态三态（local / cloud / chat） | **部分通过** | 三端点注册、Mongo 持久化、往返回读、非法值 400、三态探活、chat 态 UI 收口均实证；chat 直连完整 ask SSE 未端到端回放；`runtime.mode.switch` 审计归并因 ingestToken 未对齐落库 401 |
| 5 | 工作区产物下载（清单/单文件/整包 ZIP） | **部分通过** | 代理 + 归属校验 + 单文件/ZIP 三方 sha256 一致 + 越权 403 实证；真实引擎自动归档链路未通，MinIO 未 live 验证 |
| 6 | 配色：两套品牌色板落地 + 偏好路由真实往返 + 文字类元素对比度 token 复核 | **通过**（含残留风险标注） | 五角色 token 两套进运行产物；偏好 PUT→GET→重登 GET 一致、非法值 400；本轮定位并修正 1 处 plain-surface 交互文字误用主绿（McpPage 会话 ID 按钮） |
| 7 | Logo / 产品名「DSH Agent」全局统一 | **通过**（含遗留项） | 9 资产 SHA256 一致、7 个品牌位 + 标题/favicon/PWA 接入；上游署名/许可保留未改 |

> 结论口径：**通过** = 代码/产物/接口实证满足验收点；**部分通过** = 主链路已实证闭环，受本机环境配置、跨层主体对齐或未重跑的回放链路限制留有明确残留（缺口在第 5 节逐条注明当前真实原因）。

---

## 2. 分批验收明细（验收点 → 证据 → 残留缺口）

### 2.1 内置项关闭

| 验收点 | 结论 | 证据文件 / 原始片段 | 残留缺口与原因 |
|---|---|---|---|
| `interface.prompts / bookmarks / multiConvo / presets / parameters / agents` 关闭 | 通过 | `evidence-config-admin.json`、`evidence-config-smoke.json`：`interface.prompts=false`、`bookmarks=false`、`multiConvo=false`、`presets=false`、`parameters=false`、`agents=false`；`modelSelect=true`、`endpointsMenu` 保留。配置源 `librechat.yaml`。 | 界面开关只控制 startupConfig；侧栏条目由权限位决定，已叠加第 2 条双保险。 |
| 提示词/记忆/书签/多会话权限位对 ADMIN/USER 全 false | 通过 | `evidence-role-ADMIN.json`、`evidence-role-USER.json`、`evidence-roles-after.json`：USER 与 ADMIN 的 `PROMPTS` 四位、`MEMORIES` 五位、`BOOKMARKS.USE`、`MULTI_CONVO.USE` 均 `false`。落库脚本 `config/lockdown-builtin-permissions.js`（支持 `--dry-run`）。 | 角色权限走进程内缓存；代码回滚不会自动还原 DB，恢复口径见 `portal-side.md` 第 6 节。 |
| 服务端二次守卫：两角色访问提示词/记忆接口 403 | 通过 | `evidence-legacy-admin.json`、`evidence-legacy-smoke.json`：`GET /api/prompts`、`GET /api/memories` 均 `403 {"message":"Forbidden: Insufficient permissions"}`。 | — |
| 侧栏入口按角色收敛（USER 见对话历史+插件，不见 DSH 管理/提示词/记忆；ADMIN 多 DSH 管理） | 通过（代码与权限实证；最终呈现 Owner 亲看） | `client/src/hooks/Nav/useUnifiedSidebarLinks.ts`；守卫回归 `evidence-guards.json`：USER `POST /api/dsh/plugins/agent-memory/state` → `403 FORBIDDEN`；ADMIN `GET /api/dsh-admin/runtime/status` → `200`。 | 本机无 GUI 自动化，未出侧栏截图。 |

### 2.2 预设（B 清单/别名 + C 贯通真链路）

| 验收点 | 结论 | 证据文件 / 原始片段 | 残留缺口与原因 |
|---|---|---|---|
| B. 平台预设清单在线，门户 `/api/dsh/presets` 200 | 通过 | `evidence-platform-presets.json`（3101 直连 `/v1/presets`）：`{"presets":[{"presetId":"general","name":"通用助手","description":"通用问答与写作","model":"dsh-default","modelId":"dsh-preset-general","tools":["*"],"fourlibScope":["platform","assistant","user","project"],"enabled":true}]}`；门户 `evidence-portal-presets-admin.json` 同口径透传，200。 | — |
| B. 模型清单可见预设别名 `dsh-preset-general` | 通过 | `evidence-platform-models.json`（3101 `/v1/models`）：`dsh-default`、`dsh-code`、`dsh-preset-general`；门户 `evidence-portal-models-admin.json` 抽出 `evidence-portal-models-dsh.json`：分组「DSH 本地」=`[dsh-default, dsh-code, dsh-preset-general]`，「DSH 云主机」=`[dsh-default, dsh-code]`，「直连模型」=`[doubao-seed-evolving]`。 | — |
| B. 出站请求体注入 `conversation_id`（供平台会话映射） | 通过（worktree api dist 已重建，注入符号在包内） | 源码 `packages/api/src/endpoints/custom/initialize.ts` 220–231 行：仅当 `requestBody.conversationId` 为非空字符串时注入 `addParams.conversation_id`；worktree `packages/api/dist/index.cjs` 含新增符号 `scopedEndpointConfig`（4 命中），主树 dist 0 命中。 | 本轮 C 轮次经平台直连携带 `conversation_id=probe-cid-c-001` 落会话；门户 `/api/ask` 全量出站 body 未抓包复核（见 C 残留）。 |
| C. 预设贯通真链路：带预设模型对话 → 审计 `preset.apply`，sessionId 与平台一致 | 通过（平台直连链路实证） | `evidence-c-chat-preset.sse.txt`：`POST /v1/chat/completions` body `model=dsh-preset-general, conversation_id=probe-cid-c-001` → 201 SSE，回显 `model:"dsh-preset-general"`，`[DONE]`。`evidence-c-audit-preset-apply.json`：审计 1 条 `action=preset.apply`，`sessionId=s-024fn53d`，payload `{presetId:"general", model:"dsh-default", source:"model", fourlibScope:[platform,assistant,user,project], tools:["*"]}`。 | 该轮次走 3101 门面直连；经门户 `/api/ask` 全量 SSE 回放本轮未重跑（bridge 桩 + 3199 直连未起），门户别名透传已由 B 模型清单证据支撑。 |
| C. 对照轮：不带预设模型对话 → 无新增 `preset.apply` | 通过 | `evidence-c-chat-control.sse.txt`：`model=dsh-default, conversation_id=probe-cid-c-002` → 201 SSE，回显 `dsh-default`；`evidence-c-audit-preset-apply.json` 复查 `preset.apply` 总数仍为 1（对照轮无新增记录）。 | — |

### 2.3 全局插件页 + 会话内插件面板（A 全局 + D 会话 bind）

#### A. 全局插件清单 / 启停 / 鉴权

| 验收点 | 结论 | 证据文件 / 原始片段 | 残留缺口与原因 |
|---|---|---|---|
| A. 门户 `GET /api/dsh/plugins` 200，含 `agent-memory` | 通过 | `evidence-platform-plugins.json`（3101 直连 `/v1/plugins`）：`agent-memory`（version 0.1.2，capabilities `memory.write/recall/reflection`，`globallyEnabled:true`，`authorization:admin`，`sessionToggle:true`）+ `mcp-hub`；门户 `evidence-portal-plugins-admin.json`、`evidence-portal-plugins-smoke.json` 同口径 200。 | — |
| A. admin 调 `POST /api/dsh/plugins/agent-memory/state` true→false→true，全局标志翻转 | 通过 | 门户转发 `evidence-portal-state-false.json`（`globallyEnabled:false`）→ `evidence-portal-state-true.json`（`globallyEnabled:true`）；平台注册表随之翻转。 | — |
| A. 同一路由 smoke（USER）调用必须 403 | 通过 | `evidence-a-smoke-state-403.json`：`POST /api/dsh/plugins/agent-memory/state` body `{enabled:true}` → `403 {"message":"Forbidden","code":"FORBIDDEN"}`（管理守卫前置拦截，未触达平台）。 | — |
| A. 平台 `/admin/plugins/:id/state` 审计行命中 | 通过 | `evidence-portal-audit-admin-state.json`：4 条 `admin.plugin.state`——直连复核 mem-5(false)/mem-8(true)（00:28:31）；门户转发 mem-48(false)/mem-50(true)（00:32:26），`actor=platform-admin`，payload `{pluginId:"agent-memory", globallyEnabled:…, overlay:"memory-restart-revert"}`。 | 全局开关落内存注册表，进程重启后回退默认（`overlay:"memory-restart-revert"` 已在审计标注）；持久化落库属平台后续事项。 |

#### D. 会话内启停 bind 真链路

| 验收点 | 结论 | 证据文件 / 原始片段 | 残留缺口与原因 |
|---|---|---|---|
| D. 会话定位：`/api/dsh/conversations/:cid/session` 取 sid | 通过 | `evidence-portal-conversation-session.json`：`{"sessionId":"s-flkvxvq1","plugins":[]}`（活动句柄按 cid 全局可解析）。 | 句柄关闭后 conversationIndex 摘除，反查返回 null（会话句柄生命周期内有效）。 |
| D. 会话 bind 快照 → 关/开 → 再 GET 复核，`patchGeneration` 递增 | 通过（门户代理往返） | 快照 `evidence-portal-d-step1-snapshot.json`：gen 2，`principal=key:18ac3e7343f0`，`plugins:[]`；enable `step2-enable.json` → gen 3，`plugins:[{pluginId:"agent-memory", tokenId:"dt-76d84f91973646ba", allowedTools:[memory.recall,memory.write,reflection]}]`；`step3-after-enable.json` GET 复核一致；disable `step4-disable.json` → gen 4，`plugins:[]`；`step5-after-disable.json` GET 复核一致。3101 直连同链路 `evidence-direct-d-step1…5`（gen 1 enable / gen 2 disable，tokenId `dt-fd2eb8647d497d9c`）。 | — |
| D. bind 变更审计命中，sessionId 与句柄一致 | 通过 | `evidence-portal-d-audit.json`：4 条 `session.plugin-toggle`——mem-38 enable(gen1, actor `key:18ac3e7343f0`)、mem-41 disable(gen2, 同主体)；mem-58 enable(gen3, actor `6b02f02cd6ca65630f348d25`)、mem-61 disable(gen4, 同 JWT 主体)，`sessionId=s-flkvxvq1` 与句柄一致。 | — |
| D. 跨层主体对齐：`/v1/sessions/mine` 按主体过滤、bind 记录主体一致性 | **部分通过** | 直连开句柄经门面 Bearer 派生主体 `key:18ac3e7343f0`（sha256(apiKey) 前 12 位）；门户 bind/台账端点以 JWT 用户 id 为主体。门户 POST bind 后记录 principal 被覆写为 JWT id（gen3/4 `6b02f02cd6ca65630f348d25`）；`/api/dsh/sessions/mine` 按 JWT 主体过滤该门面句柄返回 `[]`。 | 残留：暖池/长驻句柄应由调度器或门户以 JWT 主体建立，使句柄主体、bind 记录、`sessions/mine` 三者一致；当前探针句柄由门面 key 派生，主体口径不同。需在正式调度链路（暖池×8 + 会话 Pod）上再核对 mine 列表与记录主体。 |

### 2.4 运行形态三态（local / cloud / chat）

| 验收点 | 结论 | 证据文件 / 原始片段 | 残留缺口与原因 |
|---|---|---|---|
| 三 custom endpoint 注册（DSH 本地 / DSH 云主机 / 直连模型） | 通过 | `evidence-b2-endpoints.json`：三端点均 `type:custom`，`modelDisplayLabel` 分别 DSH 本地 / DSH 云主机 / 对话直连；配置源 `librechat.yaml`。 | — |
| 形态用户级持久化：admin / smoke 往返 PUT→GET 读back 正确；非法值 400 | 通过 | `evidence-e-mode-admin.json`：admin initial local → PUT local(changed:false) → cloud(readback cloud) → chat(readback chat) → local(readback local)；非法 `{mode:"nope"}` → `400 {"error":{"code":"INVALID_MODE","message":"运行形态必须为 local / cloud / chat"}}`。`evidence-e-mode-smoke.json`：smoke local→cloud→chat 读back 正确后还原 local。集合 `dsh_runtime_mode`，两账号隔离。 | — |
| 三态探活（local/cloud 探 `/healthz`，direct 探 `/models`） | 通过 | `evidence-e-status-admin.json` / `evidence-e-status-smoke.json`：`local {up:true, configured:true, latencyMs:2~2054}`；`cloud {up:false, reason:"上游不可达"}`（3198 死端口）；`direct {up:false, reason:"上游不可达"}`（3199 桩本轮未起）。 | cloud 3198 为探针演示死端口；真实云主机地址走环境变量。direct 3199 桩需在端到端回放时启动。 |
| 分段控件位置与形态映射 | 通过（代码断言） | `Chat/Input/RuntimeModeBar.tsx` 固定在 **ChatForm 输入框正上方**（TextareaHeader 与 Tray 之间，`ChatForm.tsx:820`）；`data-provider/dsh.ts:196-214`：`chat → endpoint "直连模型" → DIRECT_BASEURL`，`local → "DSH 本地" → DSH_LOCAL_BASEURL`，`cloud → "DSH 云主机" → DSH_CLOUD_BASEURL`。 | — |
| chat 态能力边界：不起 DSH 会话、隐藏/置灰预设/插件/管理入口 | 通过（代码断言 + 审计计数对照） | `PresetSection.tsx:24-29`：chat 态渲染「对话模式直连模型，不启用 DSH 能力（不含 Agent 预设）」；`useUnifiedSidebarLinks.ts:100-156`：插件全局入口、DSH 管理入口 `disabled:isChatDirect` + `disabledReason`，会话插件面板/文件面板在 chat 态不渲染；chat 端点出站走 `DIRECT_BASEURL`，不经 DSH 代理。`evidence-e-audit-counts.json`：3101 审计 `session.open=3`、`session.release=0`（均为本轮 local/cloud 探针句柄，chat 选择未产生 allocate/release）。 | 未在 chat 态发出真实一轮对话（3199 桩 down）；"无 allocate/release" 以代码路由 + 审计计数对照为证，端到端 SSE 回放待桩启动。 |
| 切换审计 `runtime.mode.switch` live 命中 | **未通过（配置残留，非代码缺陷）** | 门户 `reportModeSwitchAudit` POST `/internal/audit/events`（`runtime.mode.switch`，payload `{from,to}`），失败仅 `console.error` 不阻断；`evidence-e-audit-counts.json`：`runtime.mode.switch=0`。直连探测：`x-audit-token` 分别带 internalToken / adminToken / 空头均 `401 X-Audit-Token 鉴权失败`。 | 原因：3101 `audit.ingestToken` 缺省为空（base.yaml `ingestToken:""`，test.yaml 仅开 `allowNoAuth:true`），控制器在 ingestToken 为空时 fail-closed 一律 401；门户 `auditToken` 回退 internalToken，两侧未对齐。正式部署需在 test/对应层显式注入一致的 `DSH__AUDIT__INGESTTOKEN`（prod 禁止 allowNoAuth）。 |
| 完整 ask SSE 往返（chat 直连）端到端回放 | 未通过（环境受限，非代码缺陷） | 探活证明服务端可带 Bearer key 到达上游；direct 端点本轮 down。 | 完整出站 body / 流式回复沿用既有 custom endpoint 机制，本轮未以 SSE 流回放自证；3199 桩完整 ask 未端到端跑通。 |

### 2.5 工作区产物下载

| 验收点 | 结论 | 证据文件 / 原始片段 | 残留缺口与原因 |
|---|---|---|---|
| 清单接口按会话归属返回产物，剥离存储直链/internal token | 通过 | `evidence-b3-artifacts-after.json`：admin 按 `conversationId=probe-convo-001` 列出 `out/report.md`(71B)、`out/note.txt`(28B)、`out/.secret.md`(34B)；响应无 `ref`/直链。 | 隐藏文件仍出现在清单（仅打包 ZIP 时跳过），见下。 |
| 单文件下载 sha256 三方一致 | 通过 | `evidence-b3-sha256.json`：源文件 = 门户单文件 = ZIP 条目，`report.md` 均 `752400a8…04158b`（71B）；`note.txt` `78afb44e…28d0b`（28B）。 | — |
| 整包 ZIP 解出文件 sha256 一致，隐藏文件不入包 | 通过 | `evidence-b3-sha256.json`：`hiddenSkippedFromZip: out/.secret.md`；解压清单仅 `out/report.md`、`out/note.txt`（`.tmp/zip-extract/`）。 | ZIP 为 STORE 不压缩（method=0）；未实现 deflate/加密/数据描述符。 |
| 越权访问 → 403；未映射会话 → 404 中文 | 通过 | `evidence-b3-forbidden-smoke.json`：smoke 访问 `probe-convo-001` → `403 FORBIDDEN`「无权访问该会话产物（会话不属于当前用户）」；未映射 `?conversationId=nonexistent-cid` → `404 NO_SESSION_MAPPED`「当前会话尚未关联 DSH 会话，暂无产物」。 | — |
| 真实引擎自动归档链路（模型写文件 → afterTurn 自动归档 → 清单可见） | 未通过（上游缺口） | 代码事实：`packages/engine-bridge/src/main.ts` 注入 `NOOP_ARCHIVE_HOOK`，`afterTurn` 不上传；见 `portal-workspace-download.md` 第 5 节。 | 阻塞点：段 1 占位 NOOP 钩子；引擎/调度器本地探针不可达（会话 open 由调度器仿真 ready，未跑真实 turn）。待段 2 接真实归档钩子后门户侧即可消费。 |
| MinIO 后端 live 验证 | 未通过（环境受限） | local/file:// 存储实测通过；minio 与 local 两 store 实现相同 `readArtifact/listArtifacts` 接口，门户 HTTP 层对后端类型透明。 | 本机无 MinIO 实例，仅代码接口对齐，未 live 验证。 |
| 产物时间列 | 部分通过 | 面板类型预留 `createdAt?`；平台 `listArtifacts` 清单未回显 `createdAt`，暂显「—」。 | 待平台清单补字段后接通。 |

### 2.6 配色：两套品牌色板落地 + 偏好持久化往返 + 文字类对比度复核

| 验收点 | 结论 | 证据文件 / 原始片段 | 残留缺口与原因 |
|---|---|---|---|
| 浅色五角色写入 token 并进入运行产物 | 通过 | `evidence-palette-boot.json` / `evidence-theme-probe.json` / `evidence-preview-theme-boot.json`（3081 served）：`surface-primary 255 255 255`、`surface-secondary 243 250 246`、`text-primary 11 107 73`、`accent-primary 18 183 106`、`border-light 220 234 227`（289 properties，`matchesLocked:true`）。 | — |
| 深色五角色写入 token 并进入运行产物 | 通过 | 同上：`surface-primary 30 31 34`、`surface-secondary 36 38 43`、`text-primary 156 194 255`、`accent-primary 76 141 255`、`border-light 51 54 61`（`matchesLocked:true`）。 | 深色 `status-success` 保留基线薄荷绿 `110 231 183`；`surface-canvas`/`surface-code-body` 保留近黑 `23 23 23`；部分灰阶/语义色按规格保留基线。 |
| 3081 探针：served 产物与 worktree 重建一致，两套 token 真在包里 | 通过 | `evidence-theme-probe.json`：served CSS `index.Dd5P0Jjc.css` 与本地 `client/dist` 哈希一致；`/theme-boot.json` 两套模式五角色 `allModesMatchLocked:true`；编译 CSS 含角色 token 引用计数（surface-primary 62、text-primary 94、accent-primary 43、border-light 42、surface-secondary 33）。`evidence-preview-theme-boot.json`：3081 served theme-boot 44334 字节，index.html 引用 `index.Bj6k6TaB.js` / `index.Dd5P0Jjc.css`。 | 编译 CSS 内 `html`/`.dark` 块保留基线 primitive/旧 teal 兜底；运行时由首屏脚本 `root.style.setProperty` 注入 boot 变量（inline 优先级高于样式表），正常路径以新色板为准；若 boot JSON 加载失败才回落兜底。 |
| 偏好路由真实登录往返：admin / smoke 各 PUT→GET→重登 GET 一致；非法模式 400 | 通过 | `evidence-preferences-roundtrip.json`：admin PUT `{themeMode:'dark'}` → 200 `{themeMode:'dark', updatedAt:…}`；GET 回读一致；重登后 GET 仍 `dark`；非法 `'neon-purple'` → `400 INVALID_THEME_MODE`。smoke 同口径 `light` 一致、非法 400。四断言 `put_ok/get_after_put_ok/persist_after_relogin_ok/invalid_rejected_400` 全 `true`。 | 公开页（登录/注册/分享）无 JWT，其主题切换只进 localStorage；登录后由 `PreferencesThemeSync` 接管回写。 |
| F. 文字类元素对比度复核：正文/链接走 text token，主绿仅留图标/进度/高亮/填充 | 通过（本轮修 1 处；残留语义状态色与基线链接见下） | `evidence-f-contrast.json`：实测比值——浅底正文 `#0B6B49`/白 6.53 ✓；深底正文 `#9CC2FF`/`#1E1F22` 9.08 ✓；深底主蓝 `#4C8DFF` 5.15 ✓；浅底主绿 `#12B76A` 2.62 ✗（不作文字）；白字压主绿 2.62 ✗（实心控件标签）。自研 DSH 组件文字类 token 分组扫描：`text-text-primary` 16、`text-text-secondary` 56、`text-text-destructive` 6、`text-status-success` 4、`text-status-error` 3、`text-status-warning` 1、`text-white` 2、`text-accent-primary` 1（本轮已清零）。 | 残留：① 状态徽标/状态文字 `text-status-success`（#12B76A）白底 2.62:1，xs 小字未达 4.5:1，属语义状态色，建议后续迁 `status-success-strong`（#02855e，on green-50 4.41:1）；② 上游 Auth 登录/注册/找回页链接沿用基线 `text-accent-primary`，属既有基线模式，不在本轮 DSH 改造范围。 |
| 全局统一：无页面写死旧色 | 通过（自研面零写死；上游美术/测试夹具除外） | 自研文件（DshAdmin/DshPlugins/DshSessionPlugins/DshWorkspaceFiles/RuntimeModeBar/BrandMark/WorkspaceFilesPanel）hex 字面量扫描 `0`；Tailwind 调色板类扫描 `0`。残留 125 处 hex 均为上游 mascot 像素画（body/face/pixels.ts）、测试夹具、代码编辑器默认画布，非品牌 UI 面。 | 见第 3 节覆盖矩阵；基线遗留的 mascot/编辑器画布不在品牌板替换范围。 |

### 2.7 Logo / 产品名「DSH Agent」

| 验收点 | 结论 | 证据文件 / 原始片段 | 残留缺口与原因 |
|---|---|---|---|
| 9 个品牌资产落地且与源 SHA256 一致 | 通过 | `evidence-b5-brand.json`：logo.svg / logo-light.svg / logo-dark.svg / logo-mono.svg / logo-mono-white.svg / logo-512.png / favicon-32.png / favicon-16.png / apple-touch-180.png，`match:true` 全 9。 | 无字标横/纵组合排版；无 favicon.svg/WebP。 |
| 品牌位接入（登录/OAuth/渠道回链/侧栏顶部/dsh-admin/dsh/plugins/About/标题/favicon/PWA） | 通过 | `evidence-b5-brand.json` `slots` 9 组；`BrandMark.tsx` 按根节点 `.light`/`.dark` 显绿标/蓝标；`manifest` `name/short_name=DSH Agent`、icons 四条 `brand/...`、`theme_color #12B76A`。 | 深/浅变体显隐待真实浏览器复核（本机无 GUI）。 |
| 法务边界：上游署名/许可/仓库地址/帮助链接保留 | 通过 | `portal-logo.md` 第 6 节：LICENSE、package.json repository/homepage、`HELP_AND_FAQ_URL`、About 上行 `LibreChat version`、MCP 握手客户端名、i18n 上游名、旧 `public/assets/` 图标均原样保留，未删未改未指向假地址。 | — |
| 基线单测标题断言同步 | 未通过（环境受限） | `documentTitle.test.ts`、`AuthLayout.spec.tsx` 等仍断言 `'LibreChat'`。 | jest 定向套件在本 worktree 基线即因 Junction 解析失败无法运行；正式合入前需同步断言为 `DSH Agent`。 |
| 服务端缺省产品名 | 部分通过 | `.env.example` `APP_TITLE=DSH Agent`；`config.js`/AuthService 等回落字面量仍 `'LibreChat'`（法务保守口径未改）。 | 未配置 `APP_TITLE` 时服务端回落仍显示 `LibreChat`。 |

---

## 3. 配色全局覆盖矩阵（区域 → token → 两套主题最终色值）

> 色值取自 3081 served `theme-boot.json`（`evidence-preview-theme-boot.json` / `evidence-palette-boot.json` / `evidence-theme-probe.json`），格式 `R G B`（= `rgb(R G B)`）。token 为组件实际消费的语义角色；未列在此表的状态语义色（destructive/warning）、灰阶 hover 与禁用态保留基线。

### 3.1 区域 → token → 最终色值

| 区域 | 用到的 token | 浅色最终值 | 深色最终值 | 组件 / 本轮改动文件 |
|---|---|---|---|---|
| 聊天区 · 消息气泡/画布 | `surface-chat`、`surface-canvas`、`text-primary`、`text-secondary`、`surface-code-body` | chat `255 255 255`；canvas `243 250 246`；正文 `11 107 73`；次文 `66 66 66`；代码体 `255 255 255` | chat `36 38 43`；canvas `23 23 23`；正文 `156 194 255`；次文 `205 205 205`；代码体 `23 23 23` | `Chat/Presentation`、`Chat/Messages/*`、`Landing.tsx`（基线组件，消费令牌类） |
| 输入框 · 发送按钮 | `field-fill`、`surface-primary`、`border-control`、`accent-primary`/`surface-submit`、`text-primary` | 输入底 `255 255 255`；边框 `220 234 227`；提交/主色 `18 183 106`；正文 `11 107 73` | 输入底 `30 31 34`；边框 `51 54 61`；提交/主色 `76 141 255`；正文 `156 194 255` | `Chat/Input/*`；`RuntimeModeBar.tsx` |
| 侧栏 · 背景 / hover / 选中 | `surface-sidebar`、`surface-nav-hover`、`surface-nav-selected`、`border-light`、`text-primary` | 侧栏底 `243 250 246`；hover/选中 `227 227 227`；边框 `220 234 227` | 侧栏底 `30 31 34`；hover/选中 `47 47 47`；边框 `51 54 61` | `UnifiedSidebar/ExpandedPanel.tsx`、`SidePanel/Nav`、`useUnifiedSidebarLinks.ts` |
| `/dsh-admin` 四页（Runtime/Audit/Fourlib/Mcp）· 卡片/表格/徽标 | `surface-primary`、`surface-secondary`、`border-control`、`border-light`、`text-primary`、`text-secondary`、`status-success/error/warning`(+subtle/border) | 卡面 `243 250 246`；页面底 `255 255 255`；边框 `220 234 227`；成功 `18 183 106`；错误 `185 28 28`；告警 `180 83 9` | 卡面 `36 38 43`；页面底 `30 31 34`；边框 `51 54 61`；成功 `110 231 183`；错误 `252 165 165`；告警 `252 211 77` | `DshAdmin/shared.tsx`（Badge 四色令牌）、`AuditPage.tsx`、`RuntimePage.tsx`、`McpPage.tsx`、`FourlibPage.tsx` |
| `/dsh/plugins` 全局页 | `surface-primary`、`surface-secondary`、`border-control/light`、`text-primary/secondary`、`status-success/error` | 同 admin 卡面/边框/正文口径 | 同 admin 深色口径 | `DshPlugins/PluginsPage.tsx` |
| 登录 / 注册 / 2FA / OAuth | `surface-primary`、`surface-secondary`、`text-primary`、`accent-primary` | 页面底 `255 255 255`；面板 `243 250 246`；正文 `11 107 73`；主色 `18 183 106` | 页面底 `30 31 34`；面板 `36 38 43`；正文 `156 194 255`；主色 `76 141 255` | `Auth/*`、`OAuth/Shell.tsx`（基线组件 + `BrandMark`；链接色为基线既有 accent 模式，见 2.6 残留②） |
| 空态 / 加载态 | `surface-primary`、`text-secondary`、`shimmer-base` | 底 `255 255 255`；次文 `66 66 66`；微光 `11 107 73` | 底 `30 31 34`；次文 `205 205 205`；微光 `255 255 255` | 各 `*EmptyState`、`Skeleton`、`StateBlock`（`shared.tsx` 64-91） |
| 代码块 / 行内代码 | `surface-code`、`surface-code-body`、`surface-code-inline`、`border-light` | 代码面板 `243 250 246`；代码体 `255 255 255`；行内 `227 227 227`；边框 `220 234 227`（浅底下边框可辨） | 代码面板 `36 38 43`；代码体 `23 23 23`；行内 `66 66 66`；边框 `51 54 61`（深底下边框可见） | `Artifacts/ArtifactCodeEditor`、消息 Markdown 代码块 |
| 表格 · 表头 / 行 hover（无显式斑马条纹） | `bg-surface-primary`（表头）、`hover:bg-surface-secondary`、`border-light`、`text-primary/secondary` | 表头 `255 255 255`；行 hover `243 250 246`；分隔线 `220 234 227` | 表头 `36 38 43`；行 hover `36 38 43`；分隔线 `51 54 61` | `DshAdmin/shared.tsx` DataTable（97/107 行）；侧栏表 |
| 按钮 · hover / disabled | `accent-primary`(+`/90`)、`hover:bg-surface-secondary`、`surface-hover`、`disabled:opacity-50` | 主按钮底 `18 183 106`；次按钮 hover `243 250 246`；通用 hover `227 227 227`；禁用走 `opacity-50` | 主按钮底 `76 141 255`；次按钮 hover `36 38 43`；通用 hover `57 57 57`；禁用走 `opacity-50` | 通用 `Button`、admin 页按钮（`AuditPage.tsx`、`DshAdminPage.tsx` 实心填充控件） |
| 运行形态分段控件 | `surface-secondary`（容器）、`status-success`/`status-error`/`surface-tertiary`（状态点）、`text-status-error`（告警条）、`text-text-secondary` | 容器 `243 250 246`；可达点 `18 183 106`；不可达点 `185 28 28`；未配置灰 `surface-tertiary`；告警 `185 28 28` | 容器 `36 38 43`；可达点 `110 231 183`；不可达点 `252 165 165`；未配置灰；告警 `252 165 165` | `Chat/Input/RuntimeModeBar.tsx` |
| 品牌 mark（明暗变体切换） | 根节点 `.light` / `.dark` 类切换 `<img>` 显隐；资产自带品牌色 | `logo-light.svg`：绿主导 `#12B76A` + `#0B6B49` | `logo-dark.svg`：蓝主导 `#4C8DFF` + `#33363D` | `Nav/BrandMark.tsx`、`style.css` `.brand-mark-*` 块 |

### 3.2 为消除写死色 / 误用主绿而改动的源码文件

| 文件 | 改动 |
|---|---|
| `packages/data-provider/src/themes/default.ts` | 浅色五角色 30 处 token 三元组按锁定表覆盖（上一轮提交 `2a88794e9`） |
| `packages/data-provider/src/themes/dark.ts` | 深色五角色 38 处 token 三元组按锁定表覆盖（上一轮提交 `2a88794e9`） |
| `client/src/components/DshAdmin/shared.tsx` | Badge 四色：green/red/amber → `status-success/error/warning` 的 subtle/border/strong 令牌类；gray 保留 `surface-tertiary` |
| `client/src/components/DshAdmin/AuditPage.tsx` | 成功/失败文字 `text-emerald-600`/`text-rose-600` → `text-status-success`/`text-status-error` |
| `client/src/components/DshAdmin/RuntimePage.tsx`、`McpPage.tsx` | 删除/停用按钮 hover `rose-500/10` → `hover:bg-status-error-subtle`（McpPage 两处） |
| `client/src/components/DshPlugins/PluginsPage.tsx` | 启用/停用按钮 → `status-success` / `status-error-subtle` 令牌 |
| `client/src/components/SidePanel/DshSessionPlugins/SessionPluginsPanel.tsx` | 启用态 `emerald` 类 → `text-status-success hover:bg-status-success-subtle` |
| `client/src/components/Chat/Input/RuntimeModeBar.tsx` | 探活点 `green-500`/`red-500` → `bg-status-success`/`bg-status-error`；告警 `text-red-500` → `text-status-error` |
| **`client/src/components/DshAdmin/McpPage.tsx`（本轮 F）** | 会话 ID 披露按钮（plain-surface 交互文字）`text-accent-primary` → `text-text-primary`：白底/面板上误用主绿 2.62:1 不达标，改正文 ink token（浅 `#0B6B49` 6.53:1 / 深 `#9CC2FF` 9.08:1）。 |

---

## 4. 本轮新增验证证据（真联调 A~F）

| 证据文件 | 内容 | 关键结论 |
|---|---|---|
| `evidence-platform-models.json` / `evidence-platform-presets.json` / `evidence-platform-plugins.json` | 3101 门面 `/v1/models` `/v1/presets` `/v1/plugins` 原始 JSON | 三模型含 `dsh-preset-general`；预设 general 四库全开；插件 agent-memory + mcp-hub。 |
| `evidence-portal-presets-admin.json` / `evidence-portal-models-admin.json` / `evidence-portal-models-dsh.json` | 门户 `/api/dsh/presets`、`/api/models` 原始响应 | 预设清单透传 200；「DSH 本地」分组含 `dsh-preset-general` 别名。 |
| `evidence-portal-plugins-admin.json` / `evidence-portal-plugins-smoke.json` | 门户插件清单（admin / smoke） | 两角色读清单均 200，agent-memory 字段齐全。 |
| `evidence-a-smoke-state-403.json` | smoke 调 `POST /api/dsh/plugins/agent-memory/state` 原始响应 | `403 {"message":"Forbidden","code":"FORBIDDEN"}`。 |
| `evidence-portal-state-false.json` / `evidence-portal-state-true.json` | 门户 admin 转发全局启停 | false→true，`globallyEnabled` 翻转。 |
| `evidence-portal-audit-admin-state.json` | 平台 `/admin/audit/events?action=admin.plugin.state` | 4 行：mem-5/8 直连复核、mem-48/50 门户转发，`actor=platform-admin`。 |
| `evidence-c-chat-preset.sse.txt` / `evidence-c-audit-preset-apply.json` / `evidence-c-chat-control.sse.txt` | 带预设轮 SSE + 审计 + 不带预设对照轮 SSE | 预设轮回显 `dsh-preset-general`，审计 1 条 `preset.apply`（source=model，sid `s-024fn53d`）；对照轮 `dsh-default`，无新增 `preset.apply`。 |
| `evidence-portal-conversation-session.json` / `evidence-portal-d-step1…5` / `evidence-portal-d-audit.json` | 门户代理会话 bind 往返快照/enable/disable/复核/审计 | sid `s-flkvxvq1`；gen2 空 → gen3 `[agent-memory]` → gen4 空；审计 mem-58(gen3)/mem-61(gen4)，actor JWT id。 |
| `evidence-direct-d-*`（open-handle/sid/step1…5/audit） | 3101 直连同链路对照 | gen1 enable / gen2 disable，tokenId `dt-fd2eb8647d497d9c`；审计 mem-38/41，actor `key:18ac3e7343f0`。 |
| `evidence-e-mode-admin.json` / `evidence-e-mode-smoke.json` / `evidence-e-status-admin.json` / `evidence-e-status-smoke.json` | 三态往返回读 + 非法 400 + 探活 | admin local→cloud→chat→local 读back 正确；非法 `nope` 400 `INVALID_MODE`；smoke 同口径；local up、cloud/direct down。 |
| `evidence-e-audit-counts.json` | 3101 各审计动作计数 | `session.open=3`、`session.release=0`、`preset.apply=1`、`session.plugin-toggle=4`、`admin.plugin.state=4`、`runtime.mode.switch=0`。 |
| `evidence-f-contrast.json` | 文字类元素对比度比值 + 改前/改后清单 | 正文两角色达标；主绿 2.62 不作文字；McpPage 一处交互文字改 text token；残留 success xs 与基线链接注明。 |
| `evidence-dist-before.json` / `evidence-dist-after.json` / `evidence-dist-after-round2.json` | 主树三 dist 构建前后指纹 | md5set 前后一致：dp `58A6FB9A…`、api `A39B1EC5…`、client `C1EFD4BB…`；newest mtime 停留 2026-11-22 21:33。**主树 dist 未被写**。 |
| `evidence-preview-theme-boot.json` | 3081 served `/theme-boot.json` | 两套模式五角色进运行产物；index.html 引用重建后 bundle。 |
| `evidence-preview-startup-config.json` | 3081 匿名 `/api/config` + 登录后 `interface` 主题/能力字段 | 服务域 `127.0.0.1:3081`、邮箱登录开、注册关；登录后 interface 开关见 `evidence-config-admin/smoke.json`。 |
| `evidence-dist-after-round3.json` | 主树三 dist 终轮指纹比对 | dp/api/client md5set 与 `evidence-dist-before.json` 全 `match=True`，主树未被写。 |

### 4.1 包产物在 worktree 内重建的隔离口径（防写主树）

1. 摘接前 `Get-Item -Force` 复核 `packages/data-provider/dist`、`packages/api/dist`、`packages/client/dist` 均为 Junction；`[System.IO.Directory]::Delete($path,$false)` 只删链接不动目标。
2. 主树对应 dist 整目录复制到 worktree 同位作基线，复制后两侧 md5set 一致。
3. 包内走既有 build 脚本与 worktree 已有 node_modules（未 install、未动 lockfile）；产物只落 worktree。
4. 根 `node_modules` 及两条自链接（`librechat-data-provider`、`@librechat/api`）构建/探针期间切指 worktree 包目录（`switch-pkg-links.ps1 -Mode on`）；验完 `-Mode off` 还原主树目标。还原后 `require.resolve` 指回主树 dist，主树指纹前后一致。
5. 服务端 `api/server` 改动（路由/代理/ZIP）运行时直读，不受 dist 重建影响。

### 4.2 偏好往返原始响应摘录（脱敏：不含密码；JWT 不随本汇总下发）

```
admin  PUT /api/dsh/preferences  { "themeMode": "dark" }
  → 200 { "themeMode": "dark", "updatedAt": "2026-11-25T00:02:24.633Z" }
admin  GET /api/dsh/preferences            → 200 { "themeMode": "dark", ... }
admin  重登后 GET /api/dsh/preferences      → 200 { "themeMode": "dark", ... }
admin  PUT { "themeMode": "neon-purple" }  → 400 { "error": { "code": "INVALID_THEME_MODE",
        "message": "主题模式必须为 light / dark / system / high-contrast-light / high-contrast-dark" } }

smoke  PUT { "themeMode": "light" } → 200 { "themeMode": "light", ... }
smoke  GET / 重登 GET 均回读 "light"；非法值同样 400 INVALID_THEME_MODE。
```

---

## 5. 残留缺口汇总（跨批次，按当前真实原因，未写成"已支持"）

1. **跨层主体对齐（D 残留）**：门面 Bearer 派生句柄主体 `key:<sha256(apiKey)前12位>`，门户台账/bind 以 JWT 用户 id 为主体；探针句柄经门面建立，故 `/v1/sessions/mine` 按 JWT 主体过滤返回 `[]`，bind POST 后记录 principal 被覆写为 JWT id。需在正式调度链路（暖池×8 + 会话 Pod，由调度器/门户以 JWT 主体开句柄）上复核 mine 列表、句柄主体、bind 记录三者一致。
2. **`runtime.mode.switch` 审计归并 401（E 残留，配置项）**：平台 ingestToken 缺省为空时控制器 fail-closed，`allowNoAuth` 只放宽查询不放宽 ingest；门户 auditToken 回退 internalToken，两侧未对齐。正式部署须在对应配置层显式注入一致的 `DSH__AUDIT__INGESTTOKEN`（prod 禁止 allowNoAuth）。
3. **chat 直连完整 ask SSE 未端到端回放（E 残留，环境项）**：3199 直连桩本轮未起（direct down）；chat 态"不起 DSH 会话"以代码路由 + 审计计数对照（无新增 session.open/release）为证。待桩启动后补一轮全量 SSE 回放。
4. **C 门户 `/api/ask` 全量 SSE 回放未重跑（C 残留）**：预设贯通证据基于 3101 门面直连真链路 + 门户模型别名透传；门户出站 body 携带 `conversation_id` 与预设模型 id 的端到端抓包待真实 turn 复核。
5. **3100 本体两个环境级缺陷（受保护不重启，未在该实例修复）**：① stateRoot 默认 `/root/.dsh` 落在子进程写沙箱外，nonce 落盘 EPERM，bind enable 500；② test 层 `audit.memory.enabled` 未显式开，审计 record 被静默丢弃。正式部署须把 stateRoot 落可写目录、对应配置层显式 `audit.memory.enabled=true`。本轮 bind/审计证据在 3101（stateRoot 可写 + 内存缓冲开启）复核。
6. **真实引擎自动归档链路未通**：bridge `afterTurn` 仍是 NOOP 钩子；引擎/调度器本地探针不可达。MinIO 后端未 live 验证（本机仅 local file://）。
7. **工作区面板降级项**：产物时间列暂显「—」（清单未回显 `createdAt`）；隐藏文件仍在清单可见（仅 ZIP 打包跳过）；ZIP 为 STORE 不压缩；无 deflate/加密/数据描述符。
8. **配色残留**：① 状态 success 绿 xs 文字白底 2.62:1 未达 4.5:1（语义状态色，建议迁 strong 变体）；② 上游 Auth 链接 `text-accent-primary` 为基线既有模式，未纳入本轮改动；③ 编译 CSS 保留基线 primitive/旧 teal 兜底（运行时被 inline boot 变量覆盖）；④ 高对比两套（`high-contrast-light/dark`）不在品牌绿/蓝板范围，保留基线；⑤ 未做全量对比度量化测量、未出截图。
9. **测试与断言**：jest 定向套件在 worktree Junction 下基线即 `Cannot find module 'librechat-data-provider'`（jest-resolve 不跟随 Junction），硬门禁以 vite build 通过为准；基线单测仍断言旧标题 `LibreChat`，正式合入前需同步；本轮未为新组件补单测。
10. **Logo 遗留**：无字标组合排版；无 favicon.svg/WebP；`APP_TITLE` 未配置时服务端回落字面量仍 `LibreChat`；深/浅品牌变体浏览器显隐待 Owner 亲看。
11. **环境限制**：本机 GUI 自动化不可用，所有"页面呈现"类验收以接口原始响应、集合文档、产物哈希/grep、代码覆盖为准；视觉由 Owner 亲看。

## 6. 本轮提交口径

- **代码修补提交**：仅 `client/src/components/DshAdmin/McpPage.tsx`（F 文字 token 修正）；`dist/`、`.tmp/` 及 `_probe/` 下证据 JSON / 日志 / 启动器均 gitignored，不进提交。
- **acceptance.md 更新提交**：本文件经 `git add -f` 强制纳入（`_probe/` 默认忽略，仅本表跟踪），独立于代码修补提交；证据原始响应仍留在同目录未跟踪文件中备查。
- 不 push；remote `origin`（上游镜像）未触碰，`gitee` 未推送。
- 回滚：worktree 内 `git checkout HEAD~1 -- <path>` 或整体 `git reset --hard <上一提交>`；DB 内 `dsh_runtime_mode` / `dsh_user_preferences` / roles 权限位需按各回执口径单独还原。
- 预览实例 3081 保留运行；3101 复核实例随证据保留，正式验收前可按 `start-platform-3101.ps1` 重启。
