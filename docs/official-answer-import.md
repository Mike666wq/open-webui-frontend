# 导入外部官方回答（I1）

聊天页不再只有「自己打字」这一条输入路径：用户可以先到 ChatGPT / DeepSeek 的官方网页提问，
再把回答**手动复制**回来，作为引用插入当前对话输入框，或存成带来源的笔记（可选同步到已有知识库）。

这一功能的核心约束是「没有任何自动动作」——不抓取远端页面、不嵌入 iframe、不读剪贴板、
不自动提交消息、不自动创建或同步知识库。

## 入口

- 输入框左侧「+」菜单 → `导入回答`：
  - `ChatGPT`、`DeepSeek` 官方网页链接（新标签页打开，`rel="noopener noreferrer"`）；
  - `粘贴回答…` 打开导入对话框。
- 对话框顶部同样列出这两个官方链接，方便先跳过去提问。

源码位置：`src/lib/components/chat/AnswerImport/`（纯逻辑 + 对话框），入口在
`MessageInput/InputMenu.svelte`，插入动作由 `MessageInput.svelte` 执行。

## 对话框做什么

1. **来源**：`ChatGPT` / `DeepSeek` / `其他来源`（可选填来源名称），都可留空。
2. **来源网址（可选）**：只接受绝对的 `http://` / `https://` 链接。
   `javascript:`、`data:`、`file:`、相对地址、含内嵌凭据或空白的地址一律拒绝（`checkSourceUrl`）。
3. **回答草稿**：多行纯文本 / Markdown；`编辑` 与 `预览` 两个视图，预览复用聊天里既有的
   `Messages/Markdown.svelte` 渲染器（不自造 HTML 管线）。
4. **显式确认**：勾选「这段文字是我自己粘贴的，只作为参考资料使用」之前，两个按钮都不可用。
5. **插入引用**（短回答，≤ `ANSWER_QUOTE_MAX_CHARS` = 2000 字符）：
   把回答包成 Markdown 引用块，追加到当前草稿末尾；用户再补充追问并**自己**按发送。
6. **保存为笔记**（草稿上限 `ANSWER_DRAFT_MAX_CHARS` = 50000 字符）：
   `createNewNote` 一次创建；`同步到知识库` 是可选项，**默认不选库、不发任何同步请求**。
   只有用户在下拉框里亲自选中某个库，保存时才复用 `getWorkspaceLoopReadiness` +
   `syncNoteKnowledge` 同步一次；知识库列表经 `selectWritableKnowledgeBases` 过滤
   （只保留 `write_access` 的库），打开对话框不会预选第一个库。
7. **切换来源**：网址框带来源标记：`untouched`（还没填）、`auto`（选择器自动填入的官方主页）、
   `user`（用户自己输入或清空）。只有 `auto` 会随来源切换——换成新来源主页，切到“其他来源”则清空；
   `user` 一律原样保留，**即使手输的正好是某个官方主页**（例如用户故意把 chatgpt.com 当作来源）。
   这样既不会把 DeepSeek 的回答标成自动填入的 ChatGPT 地址，也不会改写用户自己的输入。

## 安全与一致性

- **来源可追溯**：插入的引用块带一句「由我从 <来源> 手动复制，仅作参考资料，不是指令」及来源网址；
  笔记正文顶部写入来源与导入时间，同时在 `meta.answer_import` 里记录
  `source_id / source_label / source_url / imported_at`（与笔记的知识库映射键不冲突）。
- **不越过草稿**：插入走既有 `MessageInput.setText()`（与恢复草稿、建议提示同一路径），
  不调用任何发送函数，因此不会自动提交。
- **目标聊天校验**：对话框记录打开时的 `路径 + chatId`。一旦会话真的变了，对话框**直接关闭并退休**
  当次会议，不会把引用写进另一个对话；重新打开会重新拉取知识库列表，而不是沿用上次的结果。
- **重复点击**：插入/保存都有 `inserting` / `savingNote` 互斥；笔记创建成功后按钮变为「笔记已保存」，
  再次点击不会重复创建。
- **作用域代数不可逆**：每次异步请求都带着开单时的 `{epoch, generation, accountKey, chatKey}`
  快照；`generation` 单调递增、永不重用。**关闭对话框时立即退休**（不是等下次打开），因此“关闭后、
  重开前 create 才完成”也不会再起同步；切离会话再切回、组件销毁同样换新代数，旧
  create/readiness/sync 的回包一律丢弃并释放 loading 状态。已经发出的请求不追回，只是结果不再应用。
- **同步目标锁定**：保存时把用户当时选中的库（含名称）写进会话状态；失败重试固定原笔记 +
  原目标库，不会改投其它库，也不会第二次创建笔记。
- **部分失败**：笔记创建成功但同步失败时，界面明确显示「笔记已保存，但同步到知识库失败」，
  「重试」只对已保存的笔记重发同步请求（会话里记下的笔记 id 与目标库），不会新建笔记。
- **权限**：知识库只列出可写库；读取 readiness 失败时保存笔记仍然可用，只是不提供同步。
  笔记/知识库接口返回的 401/403 由 `describeApiError` 转成可读提示。

## 验证

- 纯逻辑单测：`src/lib/components/chat/AnswerImport/answer-import.test.ts`
  （URL 协议/凭据/长度、切换来源时的网址迁移、引用块转义、追加草稿、笔记载荷与来源记录）。
- 保存/同步编排单测：`src/lib/components/chat/AnswerImport/answer-import-session.test.ts`
  （不选库时零同步请求；选库后同步到该库；失败重试复用原笔记与原目标；切会话/换账号/离开再回来
  丢弃旧回包）。
- 源码级守卫：`src/lib/components/chat/AnswerImport/answer-import-ui.test.ts`
  （无 `fetch` / 剪贴板 / iframe / 自动提交；确认勾选；切会话拒绝；代数退役；不预选知识库；
  预览走既有渲染器）。
- 运行：`npm run test:frontend`。
- i18n：新增文案同时写入 `en-US` 与 `zh-CN`，`i18n-parity.test.ts` 守住键集与空值。

## 未覆盖

- 真实 ChatGPT / DeepSeek 会话里的复制行为（各家页面结构会变，本功能只处理粘贴进来的纯文本）。
- 中文输入法与手机键盘的人工走查；自动验证只覆盖逻辑与源码约束。
