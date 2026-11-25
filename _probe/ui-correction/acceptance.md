# 验收汇总表 · DSH Agent 门户 UI 纠偏（acceptance · 终态轮 round5）

- 工作树：`D:\DoubaoRepo\wt-portal-ui`，分支 `feat/dsh-presets-plugins`，**未 push**。
- 基线：`072f905d7`；既有提交链（新→旧）：`f6daa03a9`（round3 acceptance）、`1bcc27f02`（dsh.js 工作区上游错误映射 + 平台中文 message 透传）、`6ff962624`、`273d6da64`、`2a88794e9`、`2fdd925d1`、`ffad37c72`、`e0bb95da6`、`4f9417683`、`1fd48e6ab`、`072f905d7`。
- 本轮（round5）专项：判定「门户出站 messages 用户 content 为空」是探针 bug 还是产品缺陷；按修正后的真实后端重跑 A~F 终态证据；平台侧已重启 3100（`archive.stateRoot` 可写目录修复后），复验会话内启用 mint。本轮**无门户源码改动**，代码修补与本文件更新口径见第 5 节。
- `dist/`、`.tmp/` 及 `_probe/` 下证据 JSON / 日志 / 启动器 / 桩脚本均 gitignored，不进提交；本验收表（`acceptance.md`）作为唯一强制跟踪的探针交付物单独提交。

## 0. 运行实例（终态口径，验完状态）

| 实例 | 端口 | 进程 | 说明 |
|---|---|---|---|
| **预览门户（留 Owner 登录）** | **3081** | 包装器 pwsh **38484** → node listener **30568**（`node api/server/index.js`，cwd worktree 根，`NODE_ENV=production`） | `http://127.0.0.1:3081`；上游指向最终实例 3100；pid 记录 `preview-3081.pid.txt`；日志 `preview-3081.out.log` / `.err.log`；启动器 `start-3081-preview.ps1`（detacher）+ `run-3081-preview.ps1`（常驻包装器，含全部 env）。 |
| **对话态回环桩（3199）** | **3199** | node **16188** | 最小 OpenAI 兼容桩，仅证明「对话」态直连链路，**不是真上游**；日志 `stub-3199.out.log` / `.err.log` / `stub-3199-requests.log` / `stub-3199-body.log`；脚本 `stub-direct-3199.mjs` + `start-stub-3199.ps1`。**预览环境为回环桩，正式部署注入真实上游 baseURL 与 key（`DIRECT_BASEURL` / `DIRECT_APIKEY`）。** |
| 最终平台实例（平台侧重启后新 pid） | 3100 | node **37344**（`node packages\platform-core\dist\main.js`，cwd `D:\DoubaoRepo\wt-ui`，DSH_ENV=test，adapter=dsh-bridge，审计内存环形缓冲） | 所有门户代理 / 审计归并 / 直连对照均打此实例；旧 pid 32824 已随平台侧重启退出。 |
| 既有门户（受保护，未动） | 3080 | pid **8188** | 未重启、未结束。 |
| mongod（受保护，未动） | 27017 | pid **28284**（`mongodb://127.0.0.1:27017/LibreChat`） | 3081 与 3080 同一 mongod。 |
| 旧本机复核实例 3101 | — | 已收尾停止（原 pid 29712），端口释放 | 终态证据全部改打 3100；3101 不留孤儿进程。 |

- 预览账号：`admin@local.dev` / `smoke@local.dev`（密码与全部服务端凭据只在进程环境，不随本汇总下发、不写跟踪文件）。
- 未触碰：`packages/desktop`、`scripts/desktop`、`delivery/`、192.168.11.x；未 `npm/bun install`，未改 lockfile。
- 证据目录：本文件同目录（`_probe/ui-correction/`，gitignored，不进提交）。本机 GUI 自动化不可用，除接口原始响应 / sha256 / 产物 grep / 代码断言外，页面视觉呈现由 Owner 亲看。

> 口径更正：round3 留下的「门户出站 user content 为空系门户客户端组装缺陷」结论**已作废**。round5 定性为空内容为**探针调用姿势错误**（详见 2.3 / 2.8）；平台侧 `archive.stateRoot` 修复后，会话内启用 mint 路径复验通过。下列 A~F 以 3100 直连 + 3081 门户代理两条链路的原始请求/响应为准；残留均按当前真实原因改写（第 4 节）。

## 1. 分批验收结论总览

| # | 验收项 | 结论 | 一句话依据 |
|---|---|---|---|
| A | 全局插件：清单 / admin 启停翻转 / USER 403 / 平台审计 | **通过** | round5 smoke 清单 200 含 agent-memory + mcp-hub；admin `globallyEnabled` false→true 持久翻转；smoke 启停 403；3100 审计 `admin.plugin.state` mem-142(False) / mem-144(True) 命中。 |
| B | 预设：清单 200 / 模型别名 `dsh-preset-general` 可见 | **通过** | 门户 `/api/dsh/presets` 200（general，model dsh-default，modelId `dsh-preset-general`）；门户 `/api/models`「DSH 本地」分组与 3100 `/v1/models` 均含 `dsh-preset-general`。 |
| C | 预设贯通真链路（文本进 → `preset.apply` 审计 → turn 落库 → 对照轮无新增） | **部分通过** | 空 content 已定性为探针 bug（顶层 `text` 漏传）；修正探针后门户两轮 `preset.apply` 命中（mem-98 / mem-114，actor=user:smoke，source=model），对照轮无新增；DSH 本地一轮 turn success 且助手消息落库；残留：探针过早断开 SSE，预设轮助手回复未落库，引擎 mock 回复非确定性。 |
| D | 会话内启停 bind：mine 主体对齐 → sid 映射 → 快照 → 启用 mint → patchGeneration → 审计 | **通过** | `sessions/mine` 返回 smoke 句柄；快照 404 空绑定 → 启用 POST 200，`plugins=[agent-memory]`，`patchGeneration` 0→1，派生 token `dt-905445cd29d376c4`；审计 `session.plugin-toggle` mem-81 命中；3100 err 日志无 EPERM。 |
| E | 运行形态三态：切换 / 回读 / 探活 / 切换审计 / 对话态无分配 / UI 收口 / 工作区下载 | **部分通过** | 三态 PUT→GET 逐次回读正确；探活 local/direct up、cloud 演示端口 down；`runtime.mode.switch` 审计 mem-148 / mem-149 命中；对话态打 3199 桩、一轮用户+助手落库；工作区清单/单文件/zip/sha256/越权沿用 round3 fixture 证据；残留：重启后内存句柄回收，工作区 live 复验需真实引擎落盘产物；cloud 为演示死端口；afterTurn 仍 NOOP。 |
| F | startupConfig 品牌与开关：appTitle / prompts / 品牌明暗资产 | **通过**（浏览器显隐未亲看） | 登录态 `/api/config` 原文 `appTitle="DSH Agent"`、`interface.prompts=false`；presets/bookmarks/multiConvo/agents/parameters 均 false，modelSelect=true；9 个品牌资产 SHA256 一致，light/dark 主题令牌 `matchesLocked:true`（沿用前轮）。 |
| — | 内置项关闭（提示词/记忆/书签/多会话/agents/parameters/presets 界面与权限） | **通过**（沿用前轮证据） | roles 权限位全 false + 两角色服务端 403 + startupConfig 界面开关 false。 |
| — | 配色两套色板 + 偏好持久化往返 + 文字类对比度复核 | **通过**（含残留风险标注，沿用前轮） | 五角色 token 两套进运行产物；偏好 PUT→GET→重登 GET 一致；McpPage 一处交互文字已改正文 ink token。 |
| — | 真实引擎自动归档 / MinIO live | **未通过**（上游/环境项，沿用前轮） | bridge `afterTurn` 仍 NOOP 钩子；本机仅 local file://，无 MinIO 实例。 |

> 结论口径：**通过** = 代码/产物/接口实证满足验收点；**部分通过** = 主链路已实证闭环，受探针 SSE 早断、引擎 mock 非确定性或平台启动/环境限制留有明确残留（第 4 节逐条注明当前真实原因）。

---

## 2. 验收明细（验收点 → 证据 → 残留缺口）

### 2.1 A. 全局插件（清单 / 启停 / 鉴权 / 审计）

| 验收点 | 结论 | 证据文件 / 原始片段 | 残留缺口与原因 |
|---|---|---|---|
| A. 门户 `GET /api/dsh/plugins`（USER=smoke）200，含 `agent-memory` | 通过 | `round5-a-plugins-smoke.json`：`agent-memory`（version 0.1.2，capabilities `memory.write/recall/reflection`，`globallyEnabled:true`，`authorization:admin`，`sessionToggle:true`）+ `mcp-hub`（kind=mcp，sessionToggle:true）。 | — |
| A. admin 调 `POST /api/dsh/plugins/agent-memory/state` 全局标志翻转 | 通过 | `round5-a-state-false.json`：`globallyEnabled:false` → `round5-a-state-true.json`：`globallyEnabled:true`，平台注册表随之持久翻转。门户路由字段为 `globallyEnabled`（非 `enabled`）。 | 全局开关落内存注册表，进程重启后回退默认；持久化落库属平台后续事项。审计 payload 带 `overlay:"memory-restart-revert"` 标记。 |
| A. 同一路由 smoke（USER）调用必须 403 | 通过 | `round5-a-smoke-state-403.json`：`403 {"message":"Forbidden","code":"FORBIDDEN"}`（管理守卫前置拦截，未触达平台）。 | — |
| A. 平台 `/admin/plugins/:id/state` 审计行命中 | 通过 | `round5-a-audit-admin-state.json`：mem-142（False）、mem-144（True），`actor=platform-admin`，scope=platform，payload `pluginId=agent-memory`。 | — |

### 2.2 B. 预设清单与模型别名

| 验收点 | 结论 | 证据文件 / 原始片段 | 残留缺口与原因 |
|---|---|---|---|
| B. 平台预设清单在线，门户 `/api/dsh/presets` 200 | 通过 | `round5-b-presets.json`：`{"presets":[{"presetId":"general","name":"通用助手","description":"通用问答与写作","model":"dsh-default","modelId":"dsh-preset-general","tools":["*"],"fourlibScope":["platform","assistant","user","project"],"enabled":true}]}`。 | — |
| B. 模型清单一处可见 `dsh-preset-general` | 通过 | `round5-b-models.json`（门户 `/api/models` 分组原文）：「DSH 本地」=`[dsh-default, dsh-code, dsh-preset-general]`，「DSH 云主机」=`[dsh-default, dsh-code]`，「直连模型」=`[doubao-seed-evolving]`；3100 `/v1/models` 直连同口径含别名。 | — |

### 2.3 C. 预设贯通真链路（部分通过）

| 验收点 | 结论 | 证据文件 / 原始片段 | 残留缺口与原因 |
|---|---|---|---|
| C. 门户轮带预设模型对话 → 审计 `preset.apply`，sessionId 与平台一致 | 通过（审计命中，门户主体） | `round5-c2-audit-preset.apply.json`：mem-114 `actor=user:6b02f01969cf4db481450eca`，`sessionId=s-862n8ose`，payload `{presetId:"general", model:"dsh-default", source:"model", fourlibScope:[platform,assistant,user,project], tools:["*"]}`；mem-98 同主体 `s-8p8as40h`；直连对照 mem-60 `actor=key:d75b4eda1bdd` `s-fph5ck10`。 | — |
| C. 文本进：用户消息非空落库，平台不再报 `MISSING_INPUT` | 通过（探针口径修正后） | `round5-c2-preset-request-body.json`：顶层 `text` 与 `messages[].text/content` 同时携带；Mongo 直查预设轮/对照轮用户消息 `text` 均为完整中文原句；重启后 `session.turn` / `session.open` 审计无 `MISSING_INPUT` 错误码。 | 探针首轮漏传顶层 `text`（定性见 2.8）；门户组装读取路径正确，**非产品缺陷**。 |
| C. 该轮 turn 在平台侧成功落地且助手消息落库 | 部分通过 | `round5-d-mine.json` / `round5-assistant-persistence.json`：DSH 本地一轮 mem-85 `session.turn` success（sid `s-sfbqt9ih`），Mongo 直查用户消息 `02:10:40.248Z`、助手消息 `02:10:46.474Z` 均落库，`error=false`，回复正文在 `content[0].text`。 | ① 探针 HTTP 在收到 SSE 起始信封后即断开，预设轮 turn 被平台记 `CLIENT_ABORTED`（mem-90 / mem-105），预设轮助手消息未落库；真实浏览器长连 SSE 不受此限。② 引擎 mock 回复非确定性：部分轮次助手内容为 `The model provider returned an empty response`（对照轮同样出现，非预设特有），属引擎/桥接返回层，待真实上游接入复核。 |
| C. 对照：不带预设模型对话无新增 `preset.apply` | 通过 | `round5-c2-audit-preset.apply.json` total=3：mem-114 / mem-98 为门户预设轮，mem-60 为直连预设轮；对照轮 cid `23caccde-4827-492b-a392-4ed4a860271c`（model `dsh-default`）无对应 `preset.apply` 行。 | — |

### 2.4 D. 会话内启停 bind 真链路（通过）

| 验收点 | 结论 | 证据文件 / 原始片段 | 残留缺口与原因 |
|---|---|---|---|
| D. 主体对齐：`/api/dsh/sessions/mine` 返回当前用户句柄 | 通过 | `round5-d-mine.json`：`sessions[0]={sessionId:"s-hefkjhjo", principal:"user:6b02f01969cf4db481450eca", status:"ready", patchGeneration:0, plugins:[]}`，`sessions[1]=s-sfbqt9ih` 同主体。平台 `sessions/mine` 裸 id 与 `user:<id>` 前缀互认、跨主体不串号（commit `753de12`）。 | — |
| D. 快照 GET（新句柄空绑定基线） | 通过 | `round5-d-step1-snapshot.json`：`404 SESSION_NOT_FOUND`「会话不存在或未绑定: s-hefkjhjo」。 | — |
| D. 启用 mint（bind 新插件派生 token） | 通过 | `round5-d-step2-enable.json`：HTTP 200，`patchGeneration=1`，`plugins=[{pluginId:"agent-memory", server:"agent-memory", tokenRef:"mcp:hub:agent-memory", tokenId:"dt-905445cd29d376c4", allowedTools:[memory.recall, memory.write, reflection], lazy:true, timeout:5000}]`；`round5-d-step3-after-enable.json` 复核 gen1 一致。请求体契约 `plugins:[{pluginId, enabled:boolean}]`（对象数组）。 | 前轮 EPERM 已随平台侧 `archive.stateRoot` 修复重启消除：本轮 3100 err 日志无 `EPERM` / `fragment-nonces` 记录，nonce 落盘成功并派生 token。 |
| D. bind 变更审计命中，sessionId 与句柄一致 | 通过 | `round5-d-audit.json`：mem-81 `actor=6b02f01969cf4db481450eca`，`sessionId=s-hefkjhjo`，status=success，payload `{changes:[{pluginId:"agent-memory",enabled:true}], patchGeneration:1, plugins:["agent-memory"]}`。 | 解绑（disable）路径沿用 round3 证据 mem-149 gen2 清空；本轮未重复解绑。 |

### 2.5 E. 运行形态三态 + 对话态链路 + 工作区下载

#### 2.5.1 三态切换 / 回读 / 探活 / 审计

| 验收点 | 结论 | 证据文件 / 原始片段 | 残留缺口与原因 |
|---|---|---|---|
| 三 custom endpoint 注册（DSH 本地 / DSH 云主机 / 直连模型） | 通过（沿用前轮） | `evidence-b2-endpoints.json`；配置源 `librechat.yaml`。 | — |
| 形态用户级持久化：PUT→GET 逐次回读正确；非法值 400 | 通过 | `round5-e-mode-cloud.json`：`local→cloud changed=true`；`round5-e-mode-local.json`：`cloud→local changed=true`；`round5-e-mode-readback.json`：GET `mode=local`。集合 `dsh_runtime_mode`，两账号隔离；非法 `{mode:"nope"}` 前轮 `400 INVALID_MODE`。 | — |
| 三态探活 | 通过 | `round5-e-status.json`：`local {up:true, latencyMs:2}`（3100）；`cloud {up:false, reason:"上游不可达"}`（3198 演示死端口）；`direct {up:true, latencyMs:2}`（3199 桩）。 | cloud 3198 为探针演示死端口；真实云主机地址走环境变量。 |
| 分段控件位置与形态映射 | 通过（代码断言，沿用前轮） | `Chat/Input/RuntimeModeBar.tsx` 固定在 ChatForm 输入框正上方；`data-provider/dsh.ts`：`chat → 直连模型 → DIRECT_BASEURL`，`local → DSH 本地 → DSH_LOCAL_BASEURL`，`cloud → DSH 云主机 → DSH_CLOUD_BASEURL`。 | — |
| 切换审计 `runtime.mode.switch` live 命中 | 通过 | `round5-e-audit-mode-switch.json`：mem-148 `local→cloud`、mem-149 `cloud→local`，`actor=smoke@local.dev`，scope=user，payload `{from,to}`。审计归并走 `x-audit-token=dsh-ingest-local-7f3a1`，3100 内存缓冲已开。 | 审计为内存环形缓冲，重启即失；生产须启用 audit.pg 持久化。 |
| 对话态不起 DSH 会话（无 allocate/release） | 通过（审计计数对照，沿用前轮口径） | 对话端点出站走 `DIRECT_BASEURL`（3199 桩），不经 DSH 代理；对话轮前后 `session.open` 审计无对话端点新增。 | — |
| 对话态一轮出回复（桩链路） | 通过（本轮复核） | `round4-s1-direct-messages.json`：cid `0268b7c7-38b3-4a82-b526-c5ee96387146`，messages=2；用户消息 `text="请回复：链路自检（直连桩）"`；助手桩回复 content「[预览回环桩] 收到：请回复：链路自检（直连桩）。本环境为本地回环桩，不调用真实大模型；正式部署注入真实上游 baseURL 与 key 后此处返回真实回复。」`error=false`。桩 `stub-3199-body.log` 01:58:35.737 收到非空 user content。 | 桩仅证明链路，不是真上游；正式部署注入真实上游 key。 |
| 对话态能力边界：隐藏/置灰预设、插件、管理入口 | 通过（源码断言，沿用前轮） | `PresetSection.tsx:24-29` chat 态渲染占位说明；`useUnifiedSidebarLinks.ts` 插件全局入口 / DSH 管理入口 `disabled:isChatDirect` + disabledReason；会话插件面板 / 文件面板 chat 态不渲染；`SessionPluginsPanel.tsx:132-140` chat 态返回占位。 | 本机无 GUI 自动化，置灰/隐藏的视觉呈现由 Owner 亲看。 |

#### 2.5.2 工作区产物下载（代理对 3100 正常）

| 验收点 | 结论 | 证据文件 / 原始片段 | 残留缺口与原因 |
|---|---|---|---|
| 清单按会话归属返回产物，剥离存储直链/internal token | 通过（round3 fixture 证据沿用） | `round3-e-workspace-list.json`：1 条 `out/round3-artifact.txt`（77B，checksum `cdd81212…052e78`），响应无 `ref`/直链。 | 3100 重启后句柄为内存态回收：`round5-e-workspace-old-session.json` 旧 sid `s-o1pjm58m` 回查 mine 为空 → `403 FORBIDDEN`「无权访问该会话产物（会话不属于当前用户）」，归属校验行为正确；本轮无新落盘产物可供 live 复跑清单/下载。 |
| 单文件下载 sha256 三方一致 | 通过（round3 fixture 证据沿用） | `round3-e-workspace-file.bin`（77B）本地 sha256 `cdd81212ca178dd04da033e81e77880736d5082c345f964ce2e20f5bee052e78`，与清单 checksum、平台归档侧车 meta 一致。 | 同上：新产物待真实引擎归档链路打通后复验。 |
| 整包 ZIP 解出条目一致 | 通过（round3 fixture 证据沿用） | `round3-e-workspace.zip`（221B），条目 `out/round3-artifact.txt` 77B。 | ZIP 为 STORE 不压缩（method=0）；无 deflate/加密/数据描述符。 |
| 越权访问 → 403；未映射会话 → 404 中文 | 通过 | `evidence-b3-forbidden-smoke.json`：smoke 访问他人会话 → `403 FORBIDDEN`；`round3-e-workspace-forbidden.json`：未映射 cid → `404 NO_SESSION_MAPPED`；本轮 `round5-e-workspace-old-session.json`：重启后旧句柄 → `403` 归属拦截。 | — |
| 真实引擎自动归档链路（模型写文件 → afterTurn 自动归档 → 清单可见） | 未通过（上游缺口，沿用前轮） | bridge `afterTurn` 仍注入 NOOP 钩子，不上传；当前清单产物为本地测试 fixture，非引擎真实落盘。 | 待段 2 接真实归档钩子后门户侧即可消费。 |
| MinIO 后端 live 验证 | 未通过（环境受限） | local/file:// 实测通过；minio 与 local 两 store 实现相同 `readArtifact/listArtifacts` 接口，门户 HTTP 层对后端类型透明。 | 本机无 MinIO 实例，仅代码接口对齐。 |
| 产物时间列 / 隐藏文件 / ZIP 压缩 | 部分通过（沿用前轮） | 面板类型预留 `createdAt?`，平台清单未回显，暂显「—」；隐藏文件仍在清单可见（仅打包跳过）；ZIP STORE。 | 待平台清单补字段、打包层后续增强。 |

### 2.6 F. startupConfig 品牌与开关 / 品牌资产

| 验收点 | 结论 | 证据文件 / 原始片段 | 残留缺口与原因 |
|---|---|---|---|
| 登录态 `GET /api/config`：`appTitle="DSH Agent"`、`interface.prompts===false` | 通过 | `round5-f-config.json`：`appTitle="DSH Agent"`；`interface.prompts=false`、`presets=false`、`bookmarks=false`、`multiConvo=false`、`agents=false`、`parameters=false`、`modelSelect=true`。匿名口径沿用 `round3-startup-config-anon.json`：appTitle 同名，无 `interface` 块。 | — |
| 9 个品牌资产落地且与源 SHA256 一致（含 light/dark/mono 变体） | 通过（沿用前轮） | `evidence-b5-brand.json`：logo / logo-light / logo-dark / logo-mono / logo-mono-white / logo-512 / favicon-32 / favicon-16 / apple-touch-180，`match:true` 全 9。 | 无字标横/纵组合排版；无 favicon.svg/WebP。 |
| 明暗主题令牌锁定（两套五角色进运行产物） | 通过（沿用前轮） | `evidence-theme-probe.json`：light/dark 均 `matchesLocked:true`（289 properties）；`evidence-palette-boot.json` / `evidence-preview-theme-boot.json` 3081 served 一致。 | 编译 CSS 保留基线 primitive/旧 teal 兜底；运行时由首屏脚本 inline 注入 boot 变量覆盖。 |
| 品牌 mark 明暗变体浏览器显隐 | 部分通过（环境受限） | `BrandMark.tsx` 按根节点 `.light`/`.dark` 切显绿标/蓝标；资产自带品牌色。 | 本机无 GUI 自动化，深/浅变体显隐未亲看，由 Owner 在 3081 登录后核对。 |

### 2.7 配色：两套色板 + 偏好往返 + 文字类对比度复核（沿用前轮终态）

| 验收点 | 结论 | 证据文件 / 原始片段 | 残留缺口与原因 |
|---|---|---|---|
| 浅/深五角色写入 token 并进入运行产物 | 通过 | `evidence-palette-boot.json` / `evidence-theme-probe.json`：浅 底 `#FFFFFF` / 面板 `#F3FAF6` / 正文 `#0B6B49` / 主色 `#12B76A` / 边框 `#DCEAE3`；深 底 `#1E1F22` / 面板 `#24262B` / 正文 `#9CC2FF` / 主色 `#4C8DFF` / 边框 `#33363D`，`matchesLocked:true`。 | — |
| 偏好路由真实登录往返：PUT→GET→重登 GET 一致；非法模式 400 | 通过 | `evidence-preferences-roundtrip.json`：admin dark / smoke light 往返一致，非法 `neon-purple` → `400 INVALID_THEME_MODE`。 | 公开页无 JWT，主题切换只进 localStorage；登录后由 `PreferencesThemeSync` 接管。 |
| 文字类对比度复核：正文/链接走 text token，主绿仅留图标/进度/高亮/填充 | 通过（前轮修 1 处；残留见下） | `evidence-f-contrast.json`：浅底正文 `#0B6B49`/白 6.53 ✓；深底正文 `#9CC2FF`/`#1E1F22` 9.08 ✓；深底主蓝 `#4C8DFF` 5.15 ✓；浅底主绿 `#12B76A` 2.62 ✗（不作文字）；白字压主绿 2.62 ✗（实心控件标签）。前轮 McpPage 会话 ID 按钮交互文字 `text-accent-primary` → `text-text-primary`（提交 `273d6da64`）。 | 残留：① 状态 success 绿 xs 文字白底 2.62:1 未达 4.5:1（语义状态色，建议迁 strong 变体）；② 上游 Auth 链接沿用基线 `text-accent-primary`，属既有基线模式，不在本轮 DSH 改造范围。 |
| 全局无页面写死旧色 | 通过（自研面零写死；上游美术/测试夹具除外） | 自研 DSH 组件 hex 字面量 / Tailwind 调色板类扫描 `0`；残留 hex 均为上游 mascot 像素画、测试夹具、代码编辑器默认画布。 | — |

### 2.8 专项：出站 content 是否非空（探针 bug 定性）

| 步骤 | 结论 | 证据 / 代码位置 |
|---|---|---|
| 旧探针报文 | 空 content 属实但源头在探针 | 旧 `stub-3199-body.log` 01:50:01.690Z：`[{"role":"user","content":""}]`；旧探针只发 `messages:[{role,content}]`，**未发顶层 `text` 字段**。 |
| 服务端读取契约 | 服务端只认顶层 `text` | `api/server/controllers/agents/request.js` `getPreliminaryUserMessage`（约 256 行起）解构顶层 `text/quotes/files/...`；客户端链路 `BaseClient.js` `sendMessage(req.body.text, ...)`，`resolveStartUserMessage`（约 575–580 行）用 `message` 建 userMessage，`text` 进入 `userMessage.text`。顶层 `text` 缺失 → `text=''` → 出站 user content 空 → 门面 `composeInput` 取不到非空 input，报 `MISSING_INPUT`。 |
| 修正探针重跑 | 非空 content 到达桩与平台 | round4 S1（直连桩）：请求体 `round4-s1-direct-request-body.json` 带顶层 `text`；桩 body log 01:58:35.737Z `content:"请回复：链路自检（直连桩）"`；`round4-s1-direct-messages.json` 用户/助手两条落库。平台审计不再出现 `MISSING_INPUT`。 |
| 附带探针口径更正：模型字段 | 模型须走 `model_parameters.model` | 早期门户轮只发顶层 `model`，客户端 `modelOptions.model` 未取到，回落端点默认 `dsh-default`，别名未带到门面，故无 `preset.apply`；`round5-c2-preset-request-body.json` 双写 `model_parameters.model=dsh-preset-general` 后，mem-98 / mem-114 `preset.apply` 命中。真实浏览器标准 compact-convo 形状携带 `model_parameters`；此为探针字段遗漏，**门户源码无需改动**。 |
| 助手消息落库时序 | DB 直查两条均在，非探针读太快 | `round5-assistant-persistence.json`：cid `18cec034-8b3d-4057-a4bf-4e64a1efb8f2`，用户 `02:10:40.248Z` → 助手 `02:10:46.474Z`（约 6.2s），`error=false`，正文在 `content[0].text`。 |

---

## 3. 本轮新增验证证据清单（round5，3100 pid 37344 + 3081 干净实例）

| 证据文件 | 内容 | 关键结论 |
|---|---|---|
| `round5-a-plugins-smoke.json` | 门户 `/api/dsh/plugins`（smoke 登录态） | 200，agent-memory + mcp-hub，字段齐全。 |
| `round5-a-state-false.json` / `round5-a-state-true.json` | admin 转发全局启停 | `globallyEnabled` false→true 持久翻转。 |
| `round5-a-smoke-state-403.json` | smoke 调启停 | 403 FORBIDDEN。 |
| `round5-a-audit-admin-state.json` | `admin.plugin.state` 审计 | mem-142 False / mem-144 True，actor=platform-admin。 |
| `round5-b-presets.json` | 门户 `/api/dsh/presets` | general 预设 200，modelId `dsh-preset-general`。 |
| `round5-b-models.json` | 门户 `/api/models` 分组清单 | 「DSH 本地」含 `dsh-preset-general`。 |
| `round5-c-request-body.json` / `round5-c-cid.txt` / `round5-c-messages.json` / `round5-c-audit-preset.apply.json` | 预设轮（model_parameters 双写）首轮 | mem-98 preset.apply，sid `s-8p8as40h`，actor=user:smoke。 |
| `round5-c2-preset-request-body.json` / `-cid.txt` / `-messages.json` / `round5-c2-audit-preset.apply.json` | 预设轮终态复验 | mem-114 preset.apply，sid `s-862n8ose`；对照轮无新增。 |
| `round5-c2-control-*` | 对照轮 `dsh-default` | 用户消息落库；无 `preset.apply` 新增。 |
| `round5-d-mine.json` / `-sid.txt` / `-cid.txt` | mine 句柄 + 开启轮 cid | s-hefkjhjo / s-sfbqt9ih，principal=smoke 裸 id。 |
| `round5-d-step1-snapshot.json` | 启用前快照 | 404 SESSION_NOT_FOUND 空绑定基线。 |
| `round5-d-step2-enable.json` / `round5-d-step3-after-enable.json` | 启用 mint + 复核 | 200，gen 0→1，plugins=[agent-memory]，tokenId `dt-905445cd29d376c4`。 |
| `round5-d-audit.json` | `session.plugin-toggle` 审计 | mem-81 gen1 enable，actor=smoke id，sid 一致。 |
| `round5-assistant-persistence.json` | Mongo 直查助手落库时序 | 用户/助手两条均在，间隔约 6.2s，error=false。 |
| `round5-e-mode-cloud.json` / `round5-e-mode-local.json` / `round5-e-mode-readback.json` | 三态 PUT→GET 往返 | local→cloud→local 逐次回读正确。 |
| `round5-e-status.json` | 三态探活 | local up（3100）、cloud down（演示端口）、direct up（3199 桩）。 |
| `round5-e-audit-mode-switch.json` | `runtime.mode.switch` 审计 | mem-148 local→cloud、mem-149 cloud→local，actor=smoke@local.dev。 |
| `round5-e-workspace-old-session.json` | 重启后旧句柄工作区回查 | 403 归属拦截（mine 为空），校验行为正确。 |
| `round5-f-config.json` | 登录态 `/api/config` | appTitle=DSH Agent；prompts/presets/bookmarks/multiConvo/agents/parameters=false。 |
| `round4-s1-direct-*` / `round4-s2-*` / `round4-s3-*` | 探针口径修正后三轮 ask | 顶层 `text` 携带；直连桩非空 content 落库；本地 DSH 轮用户文本到达平台，不再 MISSING_INPUT。 |
| `round3-*` / `evidence-*` | 前轮 A~F / 品牌 / 主题 / 对比度 / 工作区 fixture 证据 | 沿用，未重跑；见 2.1–2.7。 |

### 3.1 包产物在 worktree 内重建的隔离口径（防写主树，沿用前轮）

1. 摘接前复核 `packages/data-provider/dist`、`packages/api/dist`、`packages/client/dist` 均为 Junction；只删链接不动目标。
2. 主树对应 dist 整目录复制到 worktree 同位作基线，复制后两侧 md5set 一致。
3. 包内走既有 build 脚本与 worktree 已有 node_modules（未 install、未动 lockfile）；产物只落 worktree。
4. 根 `node_modules` 及两条自链接构建/探针期间切指 worktree 包目录；验完还原主树目标，主树指纹前后一致（`evidence-dist-after-round3.json`：dp `58A6FB9A…`、api `A39B1EC5…`、client `C1EFD4BB…` 全 match）。
5. 服务端 `api/server` 改动（路由/代理/ZIP）运行时直读，不受 dist 重建影响。

---

## 4. 残留缺口汇总（按当前真实原因，未写成"已支持"）

1. **探针 SSE 早断 + 引擎 mock 回复非确定性（C 残留）**：探针 HTTP 在收到 SSE 起始信封后即断开，预设轮 turn 被记 `CLIENT_ABORTED`，助手消息未落库；引擎 mock 在部分轮次回 `empty response`（对照轮同样出现，非预设特有）。文本进、预设解析、审计命中已实证；完整「预设轮助手回复落库」需在真实浏览器长连 SSE 或接入真实上游后复核。
2. **真实引擎自动归档链路未通 + MinIO 未 live**：bridge `afterTurn` 仍是 NOOP 钩子；引擎/调度器本地探针不可达；当前工作区清单产物为本地测试 fixture。MinIO 仅代码接口对齐，本机无实例。3100 重启后内存句柄回收，工作区 live 清单/下载待新落盘产物复验。
3. **cloud 形态演示上游 down**：3198 为探针死端口；真实云主机地址走环境变量，正式部署注入。
4. **工作区面板降级项**：产物时间列暂显「—」（清单未回显 `createdAt`）；隐藏文件仍在清单可见（仅 ZIP 打包跳过）；ZIP 为 STORE 不压缩；无 deflate/加密/数据描述符。
5. **配色残留**：① 状态 success 绿 xs 文字白底 2.62:1 未达 4.5:1（语义状态色）；② 上游 Auth 链接 `text-accent-primary` 为基线既有模式；③ 编译 CSS 保留基线 primitive/旧 teal 兜底（运行时被 inline boot 变量覆盖）；④ 高对比两套保留基线；⑤ 未做全量对比度量化测量、未出截图。
6. **测试与断言**：jest 定向套件在 worktree Junction 下基线即无法解析（jest-resolve 不跟随 Junction），硬门禁以 vite build 通过为准；基线单测仍断言旧标题 `LibreChat`，正式合入前需同步；本轮未为新组件补单测。
7. **Logo / 品牌遗留**：无字标组合排版；无 favicon.svg/WebP；`APP_TITLE` 未配置时服务端回落字面量仍 `LibreChat`；深/浅品牌变体浏览器显隐待 Owner 亲看。
8. **审计持久化**：3100 审计为内存环形缓冲（`audit.pg` 未启用），重启即失；生产/非 local 环境必须启用 audit.pg。全局插件开关同样落内存注册表，重启回退默认。
9. **环境限制**：本机 GUI 自动化不可用，所有"页面呈现"类验收以接口原始响应、集合文档、产物哈希/grep、代码覆盖为准；视觉由 Owner 亲看。

## 5. 提交口径

- **代码修补提交**：本轮未新增门户源码改动（空 content / 模型别名均定性为探针字段遗漏，门户组装读取路径正确）；工作树跟踪文件无修改。既有 `api/server/routes/dsh.js` 改动已在 `1bcc27f02` 提交。
- **acceptance.md 更新提交（独立）**：本文件经 `git add -f` 强制纳入（`_probe/` 默认忽略，仅本表跟踪）；证据原始响应留在同目录未跟踪文件备查。
- 不 push；remote `origin`（上游镜像）未触碰，`gitee` 未推送；未 install、未动 lockfile；未碰 `packages/desktop`、`scripts/desktop`、`delivery/`、192.168.11.x。
- 回滚：worktree 内 `git checkout HEAD~1 -- <path>` 或整体 `git reset --hard <上一提交>`；DB 内 `dsh_runtime_mode` / `dsh_user_preferences` / roles 权限位需按各回执口径单独还原。
- 预览实例 3081 与桩 3199 保留运行；3101 已收尾停止；3080 / 3100 / 27017 本轮未主动重启或结束（3100 重启为平台侧并行操作）。
