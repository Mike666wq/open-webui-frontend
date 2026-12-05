# 聊天消息写入的发布兼容矩阵

`features.chat_message_delta` 由后端 `GET /api/config` 显式下发。前端只在它 **严格等于 `true`** 时发送 `message_delta`；其余情况（字段缺失、`false`、类型不对）走原来的整块 / 稀疏快照写入，不改动既有聊天、编辑、评分、复制、分支指针与语音路径。

## 一、能力探测

- 统一入口：`src/lib/utils/chat-message-delta.ts` → `supportsChatMessageDelta(config)`。
- 只读现有 config store（`$config`），用 `unknown` 解析；**不**在 `Config` 类型里新增字段，避免 `BackendConfig.features` 的类型文本变化导致历史诊断指纹整体漂移。
- 判定为真只接受 `config.features.chat_message_delta === true`；`1`、`"true"` 均不算。

## 二、行为矩阵

| 后端能力       | 会话状态                            | 前端写入                                                                                                                                             | 结果                                     |
| -------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| 缺失 / `false` | 未标记                              | 整块 history（`saveChatHandler`、`updateChat`）、稀疏 patch（语音插叙、新消息对）                                                                    | 与发布前完全一致                         |
| 缺失 / `false` | 已标记（仅手动回填后）              | 同上；服务端忽略整块写                                                                                                                               | 既有已知边界，未改变                     |
| `true`         | 未标记                              | 只发 `message_delta`（字段 diff + 真正的新消息 + 指针），同一请求携带 `chat` 级 `models/params/files`                                                | 服务端翻译成历史合并                     |
| `true`         | 已标记                              | 同上的显式 delta                                                                                                                                     | 行级应用，不复活已删除行                 |
| `true`         | 已标记 / 普通，但**本地基线未装载** | **不发**整块回退；`toast.warning` + `console.warn`，明确告知“没有保存”                                                                               | 避免“界面以为保存了、服务端丢弃”的假成功 |
| `true`         | 快照里含**删除**（delta 表达不了）  | 若删除已由 `DELETE /chats/{id}/messages/{id}` 完成 → 标 `removalsAppliedExternally` 后继续 delta；否则不发整块回退，`toast.warning` + `console.warn` | 不把删除退化成会被忽略的整块写           |
| `true`         | 仍在生成（`done:false`）的助手行    | `planHistoryWrite` 既不更新也不插入该行                                                                                                              | 生成中的行仍归服务端                     |

删除：`Messages.svelte` 的 `deleteMessage` 走独立 DELETE，并记入 `externalRemovals`，随后保存仍是 delta。
分支：`currentId` 指针移动随 delta 发送；Save As Copy / 新分支消息以插入载荷（去掉服务端拥有的 `id/childrenIds/user_id/chat_id`）发送。
编辑与评分：字段级 diff（`undefined` → `null`，保证清空字段能真正到达服务端）。
语音：`addVoiceMessage` 的本地插入/改父节点走 `deltaForChangedMessages`；能力缺失时回到原来的稀疏 `history` patch。

## 三、本次可复现证据

- `npm run test:frontend`：66 文件 / **564 项通过**（含 `chat-message-delta.test.ts` 19 项、`chat-message-delta-compat.test.ts` 3 项、导入相关 46 项）。
- `npx svelte-check --tsconfig ./tsconfig.json --output machine` 与 **HEAD 的独立 `git archive` 副本**逐条对比（同一 `node_modules`）：HEAD 5782 条，当前 5710 条，**新增 0 条**；差异只来自把 `history` 读取集中到本地类型别名 `h()` 后消失的旧诊断。
- `npm run check`（仓库基线包装器）仍是既有的 37 条环境诊断，未新增。
- `src/lib/utils/chat-message-delta-compat.test.ts` 另外锁住：
  - 能力缺失分支必须保留原 `history`/`messages` 快照与稀疏 patch 调用；
  - 能力为真的 legacy 分支必须在整块写之前 `return`，并给出明确警告；
  - `updateChatMessageDelta` 请求体只含 `chat` + `message_delta`，不含 `history`/`messages` 快照。

## 四、真实浏览器 + 隔离后端（回答导入链路）

环境：真实 Chromium（headless，CDP 驱动）→ `vite dev`（本工作树）→ 隔离后端 `uvicorn open_webui.main:app`（临时 SQLite，`/tmp` 数据目录，`OFFLINE_MODE=True`，无任何生产凭据）；知识库向量写入本地 Chroma，embedding 由本机合成 OpenAI 兼容服务提供（确定性向量，仅用于索引/检索链路）。后端 `/api/config` 对已登录用户确实返回 `chat_message_delta: true`。

19 项断言全部通过：

- 打开对话框时 `#answer-import-knowledge` 默认值为空（不预选知识库）；
- 选官方来源 ChatGPT 后来源网址自动填 `https://chatgpt.com/`；
- 仅存笔记：笔记总数 +1，`GET /api/v1/notes/{id}` 返回的正文包含粘贴原文，笔记链接指向该 id；目标知识库文件数保持 0；
- 显式选库保存：UI 出现「已同步到」，`GET /api/v1/knowledge/{id}/files` 返回 1 个文件；独立读取 Chroma `embedding_metadata` 能看到该回答原文；`POST /api/v1/retrieval/query/collection` 对已索引集合命中原文（新建集合在本地 Chroma 客户端缓存下需要数分钟才对该实例可见，属环境行为）；
- 插入引用：输入框 `#chat-input` 文本出现粘贴原文与免责声明，仍停留在 `/`，没有自动发送；
- 账号切换：换成第二个账号后重新打开对话框，没有旧笔记状态，知识库下拉不存在（该账号无写权限库）；
- 同步失败：选库后先删除该库再保存，笔记仍然落盘（总数 +1）、界面出现重试按钮并保留笔记链接。

未覆盖的浏览器路径：分支切换/复制需要多分支会话，本次环境未能生成第二个分支（重新生成未产生兄弟节点），浏览器里未验证；语音需要麦克风，headless 环境无法覆盖——这两项的写入路径由单测与源码守卫覆盖，真实语音只验证到“代码路径存在且不会在旧后端误发 delta”。

补充的混合版本浏览器验证（真实 Chromium + 隔离后端 + 可控代理）：

| 场景                                      | 结果                                                                                                                                                                       |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 能力缺失（代理删除 `chat_message_delta`） | 编辑/评分全部走 `chat.history` 快照（4 次请求，delta=0），编辑内容重启后仍在                                                                                               |
| 能力为真（普通会话）                      | 编辑/评分全部走 `message_delta`（4 次请求，snapshot=0），编辑与评分字段落到服务端                                                                                          |
| 已标记契约（**真实后端**，非模拟）        | `GET /api/v1/chats/{id}` 返回 `messages_normalized_at`；携带 `chat.history` 的 POST 返回 **409 `chat_history_not_writable`**，且标题等字段也未写入；`message_delta` 仍 200 |

验证方式：用真实 `scripts/backfill_chat_messages.py --chat <id>` 标记一个会话后直接打真实接口，未使用代理注入。前端对 409 的处理（提示未保存、刷新基线、不重试）由 `chat-save-policy.test.ts` 的行为测试覆盖；浏览器里没有构造“已标记 + 需要整块写”的 UI 操作（删除走独立 DELETE）。

### 同聊天写入顺序与操作字段

- 同一浏览器对同一 `chatId` 的消息写现在经过 `runChatWrite()` 队列：上一条响应落地后，下一条才开算，A→B→A 的第二次编辑能看到第一次回包更新后的基线。
- 编辑、评分、标签、清空都发送**操作明确字段**（`explicitMessagePatch`），不再用「相对基线 diff」决定要不要发；即使基线已经等于目标值，也不会吞掉回退。
- 评分异步生成的标签只写 `annotation.tags`，`saveMessage` 只合并 `annotation`/`feedbackId` 字段，不再整条替换助手消息，因此刚保存的 `rating`/`details`/`feedbackId` 不会被过时副本覆盖，也不会重发过时正文。
- `persistDelta` 内部仍做能力判断：旧后端回退整块/稀疏快照，绝不发送未声明的 `message_delta`。

### 指针与世代模型

- `currentId`：请求里 `undefined` = 不动指针；`null` = 显式清空；字符串 = 移动。响应缺失指针时不回退成 `null`，由 `resolvePointer()` 判定。
- 每次刷新基线/切换会话都会递增单调 `epoch`；一次保存（刷新→重算→请求→回写→报错）整体绑定 `{chatId, epoch}`，A→B→A 因 epoch 变化而失效，旧回执既不写基线也不动本地文本，也不对新会话弹错误提示。
- 服务端对根消息不返回 `parentId`；基线统一 `normalizeServerMessages()` 补 `parentId: null` / `childrenIds: []`，避免每次保存产生幻影 `parentId: null` diff。

## 五、每会话行权威与最小服务器契约

服务器能力（`features.chat_message_delta`）是全局的，行权威（`messages_normalized_at`）是**每个会话**的。两者不能互相推断：能力为真的后端仍可能在服务普通快照会话。

前端在「无法构造 delta」时的处理顺序：

1. 重新 `GET /api/v1/chats/{id}`，用它重置基线后重算；
2. 重算得到 delta → 只发 delta；得到 skip → 什么都不发；
3. 仍无法构造：读该会话的 `messages_normalized_at`
   - `true`（已标记）→ 不发快照，`toast.warning` 明确告知未保存；
   - `false`/缺失（普通或未知）→ 保留原有整块 history 写入（旧行为），不因“服务器支持 delta”而拒绝普通会话；
4. 整块写入若被服务端拒绝，识别 409 / `{detail:{code:'chat_history_not_writable'}}` → 同样提示未保存并刷新基线，**不自动重试**整块写；只有确认过的操作（重算后的 delta）才会重发。

**需要后端提供的最小契约**：

| 端点                      | 要求                                                                                                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/chats/{id}`  | 返回 `messages_normalized_at`（整数时间戳，或 `null`），顶层或 `chat` 内均可                                                                                          |
| `POST /api/v1/chats/{id}` | 对已标记会话携带 `chat.history` 的请求返回 **409**，`{"detail":{"code":"chat_history_not_writable"}}`（后端常量 `MARKED_CHAT_HISTORY_ERROR`）；`message_delta` 仍 200 |

缺第 1 条时前端只能把会话当作未知 → 走旧的整块写入（已标记会话仍会被静默忽略，属已知缺口）；缺第 2 条时无法区分“已标记”与普通保存失败。

`persistDelta` 本身也做能力判断：编辑、评分、复制、语音等直接调用方在旧后端上会退回整块/稀疏快照，不会把 `message_delta` 发给未声明支持的服务器。

## 六、边界

- `base_updated_at` 仍未接线（后端支持，前端未发送）。
- 多端并发编辑同一消息仍是字段级后写覆盖。
- 旧的「已标记 + 旧前端」丢写问题只能靠上线顺序规避，本次未改变。
- 浏览器端到端只覆盖导入与笔记/知识库链路；分支、编辑、评分、语音的验证以单测 + 源码守卫为准，见最终报告。
