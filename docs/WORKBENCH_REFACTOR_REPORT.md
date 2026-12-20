# Open WebUI 知识工作台重构报告 (A + B + Android APK)

日期：2026-12-20（Asia/Shanghai）  
状态：**本地分支实现与自动化验证已完成；尚未推送远端、未部署生产、未在真机安装验收 APK**

---

## 1. 分支与归档拓扑

两个活跃仓库的旧工作树均已无损归档至备份分支，新重构从最新 `origin/main` 干净拉出：

| 仓库 | 旧工作树备份分支 | 基准 `origin/main` | 重构分支 |
|---|---|---|---|
| `open-webui-backend` | `archive/pre-refactor-20261220` (`05bff3f`) | `ff4cd0d` | `codex/workbench-refactor` |
| `open-webui-frontend` | `archive/pre-refactor-20261220` (`3ade738`) | `f871859` (v0.2.99，含生产 `afe8ef816179`) | `codex/workbench-refactor` |

冻结合并前的根仓库 `.`（`open-webui-client`）未做修改。生产环境 `root@mint:/opt/open-webui` 全程只读，未修改、未重启、未删除数据。

---

## 2. 阶段 1 (A)：后端逻辑收口与 `/api/v1/workbench` 聚合层

严格保持 `/opt/open-webui-mcp`（57 个工具）调用的全部现有 API 路由不变，不新增 Python pip 依赖（通过 `runtimeRequirementsSha256` 校验）：

- **纯逻辑模块** `open-webui-backend/backend/open_webui/utils/workbench.py`（零 FastAPI/SQLAlchemy 依赖，直接由 `--layer checks` 单测覆盖）：
  - `build_settings_summary(...)`：将分散在 `providers`、`media_assignment`、`rag.*`、`audio.stt.*`、`recordings.*`、`services` 的配置收敛为 4 段单一视图（`models` / `retrieval` / `transcription` / `services`），并自动检测 `provider_assignment` 与旧版配置之间的冲突提示（`warnings`）。
  - `normalize_service_phase(...)`：`unknown` 保持中性状态，不误标为 `error`。
  - `build_overview_payload(...)`：按置顶/更新时间排序并限制首页返回体量。
  - `validate_retrieval_patch(...)` / `validate_transcription_patch(...)`：严格类型与范围校验。
- **聚合路由** `open-webui-backend/backend/open_webui/routers/workbench.py`（在 `backend/open_webui/main.py` 无条件挂载于 `/api/v1/workbench`，兼容 `minimal` 与完整镜像）：
  - `GET /api/v1/workbench/overview`：首页总览（计数、置顶/最近笔记批量附带标签、最近知识库、最近录音与活跃转写计数、服务健康度、能力位）。
  - `GET /api/v1/workbench/notes/{note_id}`：单次请求聚合笔记正文 + 标签 + 知识库关联状态（消除 N+1）。
  - `GET /api/v1/workbench/settings`：4 段单一事实源配置视图（管理员）。
  - `PUT /api/v1/workbench/settings/retrieval`：原子写入 `rag.*` 并调用 `rebuild_embedding_state(request)` 即时生效（管理员）。
  - `PUT /api/v1/workbench/settings/transcription`：原子写入 `audio.stt.*` 与 `recordings.*`（管理员）。
  - `GET /api/v1/workbench/users/summary`：返回 `admin` / `user` / `pending` 分布与用户列表，便于管理 84 个历史 `pending` 测试账号（管理员）。
- **测试**：
  - `tests/test_workbench_logic.py`（`--layer checks` 零依赖单测，含路由无条件挂载检查）。
  - `tests/test_workbench_api.py`（已注册进 `scripts/run_unit_tests.py` 的 `RUNTIME_MODULES`）。

---

## 3. 阶段 2 (B)：全新 React 19 + TypeScript + Vite + Tailwind 工作台 (`apps/web/`)

旧 Svelte 源码在正式切换前完整保留作回退兜底。新前端位于 `open-webui-frontend/apps/web/`，定位为**纯知识 / 笔记 / 录音 / 运维工作台**（不含聊天）：

### 路由与核心视图（100% 保留 MCP 深链接）
1. `/auth` (`AuthPage.tsx`)：简洁高对比度登录/注册页。
2. `/` (`HomePage.tsx`)：统计条、服务健康状态条、快速记录卡片（直接保存 Markdown 笔记）、最近笔记 / 知识库 / 录音三栏总览。
3. 全局 `⌘K / Ctrl+K` 命令面板 (`CommandPalette.tsx`)：跨库防抖检索（笔记 / 知识库 / 文件 / 录音），方向键导航，直接跳转到 MCP 兼容深链接。
4. `/notes`、`/notes/new`、`/notes/:id` (`NotesPage.tsx`)：左列表 + 右编辑器；编辑 / 分栏 / 阅读三态；Markdown 工具栏与图片上传；`localStorage` 本地草稿自动保存与恢复横幅；置顶 / 删除 / 行内标签；可折叠知识库关联与同步抽屉。
5. `/workspace`、`/workspace/knowledge`、`/workspace/knowledge/create`、`/workspace/knowledge/:id` (`KnowledgeListPage.tsx`、`KnowledgeDetailPage.tsx`)：
   - 列表页支持搜索、新建、ZIP 导出、移入回收站。
   - 详情页三栏工作区：左目录树（新建/重命名/删除目录、文件上传/移动/移除）、中文档区（Markdown 原地版本化编辑、PDF 内嵌预览、图片预览、PPT/Office 抽取文本与预览入口）、右检查器（版本历史与 `DiffViewer` 差异对比、附件健康检查与关联笔记、语义 RAG 检索测试）。
6. `/notes/recordings` (`RecordingsPage.tsx`)：支持 `?id=<recording_id>` 深链接；`MediaRecorder` 实时录音 + 音频上传；进行中任务 5 秒自动轮询；`<audio>` 播放、仅删音频释放空间、说话人映射弹窗、取消 / 重试 / 生成摘要 / 跳转关联笔记。
7. `/settings`、`/settings/:tab`（并将 `/admin/*` 重定向至对应 Tab）(`SettingsPage.tsx`)：将原有 19 个杂乱 Tab 收敛为 **4 个清晰分类**：
   - `models`（模型与服务调度）：服务商连接 CRUD / 刷新 / 启停 / 模型测试、全局用途指派、MCP 端点与按需服务调度卡片（主按钮为启动/重启/停止，保存为次按钮，`unknown` 使用中性灰）。
   - `retrieval`（检索与嵌入）：单一统一表单 + 配置源不一致告警横幅，涵盖 Embedding、分块、混合检索、重排、录音转写限制。
   - `resources`（资源与回收站）：空间概览、回收站恢复与清理过期条目。
   - `account`（账号与安全）：个人信息、浅/深/跟随系统主题切换、个人 API Key 增删复制、修改密码、管理员账号管理（可筛选并批准/删除 `pending` 账号）。
8. `/error` 及兜底 (`NotFoundPage.tsx`)。

### 优雅降级
`src/api/workbench.ts` 与 `src/api/settings.ts`、`src/api/auth.ts` 在连接尚未升级 `/api/v1/workbench/*` 的后端（返回 404）时，会自动回退组合现有 API，确保新前端可先独立联调生产后端。

### 设计系统 (`src/styles/tokens.css`, `src/styles/index.css`)
- 彻底去除 2,300 行 `AppearanceEditor` 与多层毛玻璃覆写。
- 统一浅色/深色两套高对比度语义 Token，边框与输入框轮廓清晰可见，按钮主次分明。
- 响应式布局：桌面左侧可折叠导航栏，移动端顶栏 + 固定底部 5-Tab 导航栏（适配 `safe-area-inset-bottom`）。

---

## 4. 阶段 3：Android Tauri APK 构建链兼容

- 审计确认 `BundledFrontendWebViewClient.kt` 与 `BundledFrontendPolicy.kt` **完全框架无关**（`assetRoots` 动态从 `manifest.files.keys` 推导，直接兼容 Vite `/assets/*`）。
- 审计确认 `personalization.js` 会检查 `#chat-container` 与 `#chat-input`，在工作台页面自动执行 `cleanup()` 保持无害空操作。
- 新增 `scripts/bundle-workbench.mjs` 与 `scripts/bundle-workbench.test.mjs`，从 `apps/web/dist/` 生成符合 `schema: 1` 与 `BundledFrontendPolicy.kt` 校验格式的 `dist/frontend-manifest.json`、确定性 `dist/open-webui-frontend.zip`（仅 **152 KB**）与 `dist/SHA256SUMS`。
- `validatePageRoutes` 严格禁止任何页面路由遮蔽后端前缀（`api`、`ws`、`socket.io`、`oauth`、`ollama`、`openai`、`cache`、`static`、`health`、`metrics`、`docs`、`redoc`）。
- 根 `package.json` 新增便利脚本：`workbench:build`、`workbench:test`、`workbench:bundle`。

---

## 5. 自动化验证结果（精确命令与输出）

| 维度 | 命令 | 结果 |
|---|---|---|
| 后端源码与依赖边界 | `python3 scripts/check_source.py` | **通过**（481 Python 文件解析通过，exit 0） |
| 后端零依赖单测 | `python3 scripts/run_unit_tests.py --layer checks -v` | **102 / 102 通过**，0 失败 / 0 错误 / 0 跳过 |
| 前端 TypeScript 严格检查 | `npm --prefix apps/web run typecheck` | **0 错误**（旧 Svelte 基线有 5,300+ 条忽略错误） |
| 前端单元与组件测试 | `npm --prefix apps/web run test -- --run` | **11 / 11 通过** |
| 前端生产构建 | `npm --prefix apps/web run build` | **771ms**（`index.html` 1.16 kB，CSS 26.94 kB，JS 487.60 kB） |
| Bundle 脚本单测 | `node --test scripts/bundle-workbench.test.mjs` | **2 / 2 通过** |
| APK 归档校验器端到端 | `python3 apps/client/scripts/bundled-frontend-archive.py extract/verify ...` | **EXIT 0**（3 files，152,794 bytes） |
| Android 客户端既有单测 | `cd apps/client && node --test scripts/*.test.mjs scripts/*.test.js` | **91 / 91 通过** |
| 无头 Chrome 视觉与对比度 QA | `node apps/web/scripts/qa-workbench.mjs`（桌面浅/深 + 手机 390×844 × 5 路由） | **711 节点，0 对比度问题，0 横向溢出，0 控制台错误** |

> QA 首轮发现深色模式下 `--wb-accent: #3b82f6` 白字对比度为 3.68:1（12 处），已修正为 `#2563eb`（5.17:1），复测清零。

---

## 6. 尚未验证项（诚实边界）

- **CI 容器运行时测试**：`open-webui-backend` 的 `--layer runtime`（含新增 `test_workbench_api`）、SQLite/PostgreSQL 生命周期测试需在 GitHub Actions 后端容器镜像中运行。
- **真实生产后端联调**：本次 QA 基于本地 mock API，尚未在真实登录会话下对接 `http://192.168.31.60:3000` 做全功能人工验收。
- **Android APK 编译与真机验收**：尚未在 GitHub Actions 触发真实 APK 签名构建，也未在 Redmi K70 Pro / HyperOS 3 等真机上安装验证冷启动、下载保存（SAF）与返回键。
- **生产部署与脏数据清理**：未推送分支，未替换生产镜像，未清理 `webui.db` 中 84 个历史 `pending` 测试账号。

---

## 7. 后续上线与切换步骤

1. **推送并提 PR**：分别推送两个仓库的 `codex/workbench-refactor` 到 GitHub 创建 PR，等待后端 `checks` + `resource-lifecycle` 和前端校验通过。
2. **发布前端 Bundle 并锁定**：当决定切换为新 React 工作台时，将 `frontend.yml` 构建步骤切换到 `npm run workbench:build && npm run workbench:bundle`，生成新的 `frontend-<SHA12>` Release，再同步更新 `open-webui-backend/frontend.lock.json` 与 `apps/client/frontend.lock.json`。
3. **构建后端镜像与 Android APK**：通过 GitHub Actions 触发后端 GHCR `minimal` 镜像和 Android 签名 APK（沿用既有 keystore，勿重新生成）。
4. **生产灰度与回滚**：先在 `mint:/opt/open-webui` 备份 `/app/backend/data/webui.db` 与旧 `docker-compose.yml` digest，更新镜像验证 MCP 57 个工具与全部深链接（`/workspace/knowledge/:id`、`/notes/:id`、`/notes/recordings?id=:id`）；若需回滚只需恢复原 digest。
5. **可选清理历史 `pending` 账号**：上线后可在新前端「设置 → 账号与安全」勾选「仅看 pending 账号」逐个审查/清理（先备份 DB）。
