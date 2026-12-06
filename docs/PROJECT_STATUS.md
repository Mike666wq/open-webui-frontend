# 当前项目状态

更新：2026-12-06（Asia/Shanghai）。运行事实以 Actions、Release 和锁文件为准。

## 官方基线 0.13.5 迁移（2026-12-06）

网页与后端基线已从官方 0.12.2（`6a18585`）升级到 **0.13.5**（`926f826`）。

- 聊天保存改用上游的服务端 diff（客户端提交完整 history）；fork 自研的客户端增量协议、写队列与后端归一化/读缓存/迁移均已删除。
- 保留一个 UI 守卫：`chat-save-guard.ts` 按会话世代与序号丢弃迟到的保存回包，不改变请求协议。
- 官方回答导入重新接到 0.13.5 的输入菜单与笔记编辑器；Mist Glass 外观层、providers/recordings/resources 等 fork 模块保留。
- 发布物：前端 `frontend-d245525037c8`（ZIP `6f55cbc9…`）、APK `v0.2.76`（versionCode 200213，与原密钥同一签名）、后端镜像随 `chore: consume verified frontend` 更新。
- 验收：65 vitest 文件 / 547 用例、svelte-check 0 new、真实 Chromium 移动冒烟三视口通过、三路保存套件 + 两个竞态、导入 E2E 20/20；后端分层 77 + resource lifecycle（含 Postgres）CI 通过。
- 已知差异：2,500 条消息的首正文约 258 ms，比 v0.2.75 的 214 ms 慢约 44 ms；短/中会话更快（2 条 82 vs 134 ms，500 条 132 vs 160 ms）。真机与 HyperOS 验收仍未完成。

目前收敛为两个开发仓库：

| 仓库                                                         | 职责                                                                 |
| ------------------------------------------------------------ | -------------------------------------------------------------------- |
| [frontend](https://github.com/Mike666wq/open-webui-frontend) | 网页源码、`apps/client/` Tauri/Rust/Android 源码、前端产物和签名 APK |
| [backend](https://github.com/Mike666wq/open-webui-backend)   | 后端、接口测试、消费已发布前端、构建和验证多架构镜像                 |

旧 client 仓库保留历史与 v0.2.32 及更早的 Releases；自动前端同步已退役，迁移后不再向那里提交新客户端功能。
导入客户端源码基线：`621b666b674da5118ae2b1e28e19efce0eef6ba4`（v0.2.32）。网页官方兼容基线已升级到 Open WebUI 0.13.5（2026-12-06）。

网页变化：检查和生产构建 → 发布不可变前端 ZIP → 同一流水线打包 Android；后端同步后并行构建镜像。
客户端原生变化：仅客户端检查和 APK；后端变化：后端检查和镜像；文档/开发容器变化不发布产品。
后端选择 main 历史中最新已成功发布的前端产品，不把当前 main 文档提交当作尚未发布的网页版本，也不把 APK Release 当作前端 ZIP。
签名必须使用原密钥，禁止为了迁移重新生成。新 APK versionCode 使用 `200000 + frontend workflow run_number`，高于旧版 100026。

迁移代码存在不等于新流水线验收通过；请检查 frontend Actions 的 Android 签名、原生测试和 APK 完整性门禁及对应 Release。
真机覆盖安装、HyperOS、SAF provider、多设备和真实模型交互仍需人工验收。Codespaces 暂停使用，不是自动构建的依赖。
生产环境不会随这次代码迁移自动部署。

实时入口：

- [前端和 APK 流水线](https://github.com/Mike666wq/open-webui-frontend/actions/workflows/frontend.yml)
- [前端和 APK Releases](https://github.com/Mike666wq/open-webui-frontend/releases)
- [客户端前端锁](https://github.com/Mike666wq/open-webui-frontend/blob/main/apps/client/frontend.lock.json)
- [后端流水线](https://github.com/Mike666wq/open-webui-backend/actions/workflows/backend.yml)
- [后端前端锁](https://github.com/Mike666wq/open-webui-backend/blob/main/frontend.lock.json)

## 供应商按服务接入与 MiniMax 原生媒体（P-002，2026-10-28）

供应商接入从「一个连接一种协议」细化为「按服务接入」：每个连接按聊天 / 语音转写 / 语音合成 / 生图四种用途分别声明支持情况、鉴权限制、发现策略（远程列表 / 官方预设 / 手工）、参数与限制；服务是否可用由「模板支持 × 认证方式 × 适配器 × 模型声明」共同决定，OAuth 订阅连接明确不支持媒体服务。服务配置存在连接的 `config.services` JSON 里，不新增数据库表；省略 `services` 的旧连接按旧行为原样读取。

- **无列表流程**：MiniMax 转写 / 合成 / 生图无需先获取远程模型列表即可添加与保存；`asr-1.0` 等预设模型明确选定后进入白名单并保持「未测试」状态，不报「模型列表失败」。添加向导改为「选供应商 → 选择服务 → 凭据与地址 → 获取列表 / 官方预设 / 手工填写 → 确认用途并保存 → 可选显式测试」。
- **地址两模式**：`base_url`（含版本前缀的 API 根，适配器只追加一次登记路径）与 `endpoint_url`（完整地址原样使用一次）。用户给出的 `https://api.minimax.cn/v1/speech_to_text` 作为完整地址时恰好调用一次，不再叠加 `/models` 或 `/audio/transcriptions`。
- **分用途配置与测试**：模型选择器按用途过滤（`GET /models?purpose=`），语音模型不进聊天列表；转写测试可上传音频样本、合成测试可选音色（`voices/fetch` 查询 system 音色）、图片测试可设支持尺寸；点击测试前展示实际服务、模型与可能计费。媒体未配置时提供进入服务商设置的入口。
- **生图操作分层**：服务声明新增 `operations`（`openai-image` 为 `['edit','generate']`，`minimax-image` 仅 `['generate']`），按连接实际生效的适配器计算；图片设置在所选连接不支持编辑时显示提示，最终拒绝由后端在出站前执行——生图可用不等于编辑可用。

契约与矩阵见 [接口契约](PROVIDER_CONTRACT.md) 与 [服务矩阵](PROVIDER_SERVICE_MATRIX.md)。

自动化（本地 Node 预检）：vitest 28 文件 126 项通过（含新增的 `ProviderModelSelect.test.ts` 与 operations 用例）。**尚未完成**：本分支的 GitHub Actions run、`npm run build` 与手机浏览器冒烟（进行中）、svelte-check 与历史基线的错误数对比、真实 MiniMax 账号验收、Android 真机、PR 合并与正式发布。

## 本次迁移验收记录

- 原签名迁移：[run 39759453405，第 3 次](https://github.com/Mike666wq/open-webui-client/actions/runs/39759453405/attempts/3) 成功；一次性入口已删除。
- frontend 独立原生路径：[run 39760517628](https://github.com/Mike666wq/open-webui-frontend/actions/runs/39760517628) 成功，发布 v0.2.33/versionCode 200031。
- 网页构建后复用同次产物打包：[run 39761599593](https://github.com/Mike666wq/open-webui-frontend/actions/runs/39761599593)，实时结果以该入口为准。
- 后端消费同一新版网页：[run 39762613694](https://github.com/Mike666wq/open-webui-backend/actions/runs/39762613694)，实时结果以该入口为准。
- 对齐的网页验收来源为 b1b7f63debb2032bd10cf86cbf9abf5db1ae0d6d；这是本次迁移的记录，不是永久的“最新版本”常量。
- 临时迁移 Secret 可删除；专用 Token 可撤销，原签名配置继续保留。生产未自动部署，真机覆盖安装仍需人工验收。

## 录音文档与布局修复（2026-10-24）

笔记页录音文档功能与后端持久化任务已实现；复用服务端 ASR 配置，模型由管理员后续选择。原文、整理稿及知识库快照分开保存，原音频保持私有。前端修复消息与输入框中心不一致。详见 [功能说明](recording-documents.md)。

自动化使用模拟 ASR，不能视为真实模型准确率验收；发布结果以当前 Actions、Release 和前端锁为准。

## 供应商与模型管理（2026-10-26）

外部连接改为供应商列表加详情布局，详情分为连接设置、模型、调用记录；内置硅基流动、OpenAI、DeepSeek、百炼、New API 与 ChatGPT 入口。服务端保存目录并按 15 分钟有效期合并刷新，模型启停同时作用于管理页与聊天选择器，旧版 OpenAI 连接通过预览与确认迁移，调用记录按用途汇总真实用量。详见 [功能说明](provider-management.md)。

本轮补齐「标题、标签、后续建议、搜索查询分别选择辅助模型」：默认模型对全部辅助任务生效，单独指定只覆盖该用途，留空沿用默认；默认与单独指定都为空时该用途不自动生成，也不回退到聊天模型。配置契约见 [功能说明](provider-management.md) 的辅助模型一节，前后端分别由 `src/lib/utils/auxiliary-models.ts` 与后端 `AUXILIARY_MODEL_PURPOSES` 实现。

自动化覆盖目录失败保留、过期目录、并发刷新、权限撤销、禁用模型、人工配置保留、迁移回滚与幂等、旧聊天引用，以及辅助模型的按用途选择与不回退。CI 使用模拟供应商，不访问真实付费模型；真实厂商调用仍需用户在模型详情显式触发，不能视为已验收。

## 供应商体系改版（2026-10-27）

按厂商接入协议重做「供应商与模型管理」。厂商列表降级为候选池，用户勾选的模型才进入白名单，只有白名单里的模型出现在聊天选择器；厂商级启用开关取代逐模型关闭；旧 OpenAI / Ollama 服务端卡片下线并全部并入新供应商页，浏览器直连保留为独立高级来源、不迁移。新增 Anthropic、Gemini、Azure OpenAI、Bedrock 与本地推理模板但标记为未实装，添加时明确拒绝，不按 OpenAI 协议误调。

前端新增「模板网格 → 凭据 → 连通性检查 → 勾选模型 → 保存」向导、白名单模型面板与厂商级开关；用途标签由硬编码中文改为 i18n 键。本轮同时把出站请求的错误归因收敛为五类（连接、厂商网络、鉴权、限流、上游），后端给出可展示的中文提示，前端按分类展示。契约见 [接口契约](PROVIDER_CONTRACT.md)，功能说明见 [功能说明](provider-management.md)。

合并顺序：前端 PR #30 先合，后端 PR #18 再合（`GET /providers` 返回结构由裸数组变为 `{object,data,groups}`，前端已兼容两种形状）。

自动化覆盖模板目录渲染、白名单增删改查、厂商级开关、用途草稿、协议能力与 i18n 键完整性（`provider-i18n.test.ts` 守卫每个 `$i18n.t()` 键在 zh-CN 与 en-US 中都存在）。CI 的手机浏览器冒烟脚本同时覆盖新增供应商、拉取模型、勾选入白名单、厂商开关与 OAuth 登录取消流程。CI 使用合成凭据与模拟厂商，不访问真实付费模型。浏览器端真实交互（添加供应商 → 拉取模型 → 勾选 → 保存 → 聊天选择器出现）与真实厂商凭据下的连通性检查**尚未人工验收**；迁移到生产环境后的真实数据搬迁**尚未验收**。

## 服务商接入故障恢复（P-001 r2，2026-10-27）

模型选择器不再把长错误整段堆在模型列表上方：改为按连接显示短摘要（阶段 + 原因，例如「获取模型列表时地址被本地安全策略拦截」）与可达的「查看连接」操作，长说明与部署细节留在连接详情。连接详情提供建议动作按钮（重新登录 / 更换 API Key / 检查权限 / 稍后重试），管理员可见 DNS 与代理的运维说明，普通用户只看到权限适当的提示。

前端错误模块新增 `stage` / `reason` / `suggested_action` 的读取与回退：后端没发新字段时按 category 回退，旧错误对象照常显示；动作会按连接的认证方式纠正（OAuth 连接不会被要求「换 Key」，API Key 连接不会被要求「重新登录」）。API 层的失败会保留后端返回的分类，而不是只剩一句话。

连接设置页区分三类来源：服务器托管的服务商连接、旧 OpenAI 连接（管理员在迁移预览里明确确认后迁移）、浏览器直连（个人设置另一处，不参与迁移）。

契约见 [接口契约](PROVIDER_CONTRACT.md)，恢复步骤见 [恢复手册](PROVIDER_RECOVERY.md)。

自动化覆盖错误分类回退、建议动作与认证方式的对应、恢复入口的转交、模型选择器的告警渲染（不堆长错误、保留搜索框与模型操作）以及手机浏览器冒烟里的 390×844 / 489×550 / 桌面与浅深主题下的告警可达性。真实厂商凭据下的连通性检查与真机验收**尚未人工验收**。

### 本轮发布记录（2026-10-27）

| 产物 | 标识 | 校验 |
|---|---|---|
| 前端发布 | `frontend-ba1105d168cb` | 目标 commit `ba1105d168cbe87b58fb9149c45f84d5d1c97fde`（PR #31 squash 合并） |
| `open-webui-frontend.zip` | 103,071,206 B | SHA256 `6116d8a6e49b270e99a21c14cd262c709bd5c0de56c694d23d8224ab23fa0cc6` |
| `frontend-manifest.json` | 1,140,050 B | SHA256 `e56096b710db5e163f50912444c03a33628cdc980ed5434947622fa814573bb0` |
| Android APK | `v0.2.52` / `Open-WebUI-Client-0.2.52-android-arm64-vc200106.apk` | 118,229,516 B，SHA256 `3bd19f9db48c04d0d179f4406ff10bbd5a76db349f09e5ba94d4fddf5241cfaf`，versionCode `200106` = `200000 + frontend workflow run_number`，沿用旧签名身份 |

来源 run：[`40531896396`](https://github.com/Mike666wq/open-webui-frontend/actions/runs/40531896396)（main 发布流水线）。客户端前端锁 `apps/client/frontend.lock.json` 与后端 `frontend.lock.json` 都锁定同一个 `sourceCommit=ba1105d168cb`，两个 SHA-256 与上表逐字一致。

发布过程中 main 流水线 attempt 1 曾因 `checks` job 撞 25 分钟硬上限失败（`Prepare Chinese fonts` 步骤被取消，代码步骤全部通过，`release` 与 `android` 因此跳过），attempt 2 重跑通过。修复见 PR #32（把上限放宽到 45 分钟），**尚未合并**。

线上 CI 证明的是自动化检查通过，**不等于**真机验收、真实厂商凭据下的连通性检查，也不等于生产已部署。

## P-003 执行中（2026-10-28）

连接移除确认和读回、模型测试流、MiniMax 同步 TTS 载荷与语音使用入口在此分支实现，
自动检查和实际部署/人工验收分开记录。用户明确保留私人连接所有者管理、共享连接由管理员管理；
并允许为录音模型预选最小修改 `src/lib/components/notes/Recordings.svelte`。

只读核验：现网容器镜像为 `sha256:c163a9d1dffc2ba6b1dbc21057345914f4e0f336f17561e425c58860d3c7d723`，
后端 revision `d12972d2867291c039205d0eea2aa9750fcfa83b`，内嵌前端 `b3cdeb088a2f12c7d10417c307787366de89dd79`；
这是 P-002 运行版本，不包含本分支。没有删除真实连接，用户报告的删除故障尚未复现。
P-003 的 CI、真实厂商推理、人工浏览器和 Android 设备验收均不能由本地模拟替代。

## P-008 UI 专项（2026-11-11）

S1–S6 已在分支 `codex/p008-ui` 落地并本地提交，未推送。范围：中文语言包补齐 368 处、
全站对比度收敛（含浅色侧栏 1.79:1 一类）、移动端触控 32px、设置侧栏作用域与分组、
列表与空态、字号下限。

审计脚本 `scripts/ui-audit.mjs`（`npm run ui:audit`）入库，逐条说明见 `docs/ui-audit.md`。

**发布状态**：未发布。生产构建在本机因内存不足无法完成，界面改用 dev server 验证；
详见 `docs/ACCEPTANCE.md` 的 P-008 段落——自动化已过，人工与生产复验未做。
