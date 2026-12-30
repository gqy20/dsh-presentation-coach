# 架构与数据流

面向接手开发的工程师，描述当前实现的实际结构。行为约定见 [DESIGN.md](DESIGN.md) 与根目录 `AGENTS.md`，运行环境见 [COMPATIBILITY.md](COMPATIBILITY.md)。源码路径均相对仓库根目录。

## 制作引擎与适配层

- `src/studio/compiler.ts` 是无 React、DSH 和 Worker 注册副作用的编译入口，复用模型、素材加载、排版检查与 PPTX 导出。`worker.ts` 注册消息并重导出编译接口。`scripts/ppt-coach.mjs` 在 Node 中加载同一份构建产物，文件读取与 sharp 解码仅在 CLI 侧执行。SVG 文字受本机字体与栅格器影响，检查不代表 PowerPoint 实际观感。
- `theme.json` 在构建时提供调色板、课程字体和边距、常规字号回退档位、学术图文间距；改变排版默认值时同步递增 version。页面显式样式优先。
- `Studio.tsx` 组合编辑器和交互。`useProjectDraft` 管理保存、恢复和冲突，`useFolderSync` 管理目录监听与切换，`useStudioAgent` 校验会话候选，`useStudioExport` 管理导出缓存、权限复查及交付。试讲反馈映射位于 `rehearsal.ts`，不进入编译器。

### 数据简报与图表

- `agent.ts` 从当前用户消息判断是否需要简报接口说明。未关联的新建请求可直接使用 `ppt_studio.create`，`brief.ts` 将简报编译成常规项目页面。创建回执包含讲稿时长、已选图表和风险摘要，无需再查询项目列表。新稿后续改动沿用对话关联与版本校验。
- `brief.ts` 使用 `model.ts` 的讲稿估时规则，先预留每页所需时间，再分配剩余秒数。超出总时长时返回压缩建议。模拟数据措辞检查使用规则匹配，不执行统计检验。自动修复限于新建简报保存前的候选，`design-pass.ts` 重新排版并检查结果。
- `chart-story.ts` 负责意图选图、列校验和统计计算，`chart-drawing.ts` 生成预览及标注几何，`chart-native.ts` 写入原生图表、缓存和工作簿。跨页差值在创建时生成独立表格。反向导入外部 PPTX 使用独立的解析器，支持范围见[兼容矩阵](COMPATIBILITY.md)。
- `story-motion.ts` 为图表和图解编排入场。预览与导出复用标注角色，试讲只向现场判断提供已经显示的文字。标题初始可见，需延后揭晓的结论应放在标注中。

### 模板、字号与排版诊断

- `prompts/templates.yaml` 定义随包发布的模板，构建时写入 `definitions.json`。`src/studio/templates.ts` 应用模板并管理本机个人模板。答辩项目保存 `design.scale` 快照，字段和范围由 `type-scale.ts` 定义。
- `measure.ts` 缓存 Canvas 测量结果，字体加载完成后清空缓存。无画布时使用字符估算。`table-text.ts` 换行时保留原文中的样式片段。
- `layout.ts` 在应用元素调整后调用 `quality.ts`，将结构化检查结果附在页面布局上。`styles` 在宿主和右栏分别校验授权，按需汇总页数和问题。`preview` 另提供单页图片尺寸与有效分辨率。已有阻断导出的错误和非阻断建议分别处理。
- [排版检查说明](LAYOUT.md)列出参数、检查命令和覆盖边界。私有案例及 PowerPoint 生成物只留在本机。

## 两半与入口

插件分为宿主（Node）与浏览器（React）两半，靠 DSH 的 webServer 路由通信。

| 入口 | 文件 | 说明 |
|---|---|---|
| 宿主入口 | `index.js` | 免构建 ESM，Loader 直接 import；装配 `host/*.mjs` 与 `workspace-assets/host.cjs` |
| 浏览器入口 | `workspace-assets/client.js` | `scripts/build.mjs` 生成，`window.__ModuleLoader__.load` 注册；源码在 `src/workspace/launcher.ts` |
| 补丁声明 | `cordis.patch.yml` | DSH bundle 装载声明 |
| 共享定义 | `prompts/*.yaml` → `definitions.json` + `AGENTS.md` | YAML 仅作编写层；构建生成定义，设置页与运行读同一份，见 `host/definitions.mjs` |

宿主注入 `webServer, credentials, agents, tools, agentDefaultModel`；浏览器注入 `slots, sidebarRightTabs, sidebarRight, sessions, conversation`，另用 `sidebar.panellist` 与 `main` 槽位挂载独立工作区。

```mermaid
flowchart LR
  subgraph Browser["浏览器（DSH 渲染进程）"]
    L["launcher.ts<br/>槽位注册"] --> W["workspace/<br/>独立工作区：首页·演讲·复盘·设置"]
    L --> S["studio/<br/>制作：大纲·预览·会话改稿"]
    W --> T["transport.ts<br/>fetch / PCM / SSE"]
    S --> X["studio.js 懒加载<br/>pptxgenjs 导出"]
    W --> P["pdf.js + worker.mjs<br/>PDF 解析（pdfjs）"]
    W --> C["capture.js<br/>AudioWorklet 16kHz PCM"]
  end
  subgraph Host["宿主（Node）"]
    I["index.js"] --> D["host/definitions.mjs<br/>定义·规则·文献"]
    I --> R["host/render.mjs<br/>PowerPoint 渲染"]
    I --> V["host/reports.mjs<br/>旧报告·录音回听"]
    I --> F["host/feedback.mjs<br/>运行时反馈收件箱"]
    I --> G["host/log.mjs<br/>JSONL 宿主日志"]
    I --> H["workspace-assets/host.cjs<br/>src/workspace/host.ts"]
    H --> A["agent.ts / evidence.ts<br/>原生研读·引文核查"]
    H --> B["studio/agent.ts<br/>ppt_studio 会话改稿"]
  end
  T -->|"/dsh-presentation-coach/*"| V
  T -->|"/dsh-presentation-coach/workspace/*"| H
  R -->|只读临时副本| PP["本机 PowerPoint<br/>export-slides.ps1"]
  V -->|只读磁盘| O["talk-lab<br/>规则·报告·反馈·日志"]
  F -->|追加写入| O
  G -->|脱敏后追加| O
  H -->|凭据仅在此| Q["千问域名<br/>ASR"]
  A -->|DSH 默认模型| M["agents 服务<br/>coach_sources 只读工具"]
```

## 浏览器源码分区

- `src/workspace/`：独立演讲工作区。`client.tsx` 为主状态机（打开课件、录音、追问、研读、复盘入口）；`storage.ts` 定义 IndexedDB 访问与 `Report/Line/TraceEvent` 类型；`formats.ts` 负责项目格式信封、未保存日志与损坏判定；`snapshot.ts` 生成材料、规则与提示词版本的 SHA-256 快照；`hooks.ts`、`evidence.ts` 以文本注入方式在构建期内联（见 `build.mjs` 的 define），`definitions.ts` 读取生成后的提示词并拼装最终指令，保证展示与运行同源。
- `src/studio/`：制作工作区。`model.ts` 定义项目/版本/页与节号规则；`library.ts` 负责项目持久化与乐观锁；`layout.ts` 排版与版面检查；`Preview.tsx` 复用页面布局缓存，并只预计算当前页相邻页，不提前创建 SVG 或媒体节点；`export.ts` 懒加载导出 PPTX；`agent.ts` 是宿主侧会话改稿桥（打包进 host.cjs，不在浏览器运行）；`LinkedSource.tsx`、`source.ts` 处理 Markdown 只读关联。
- `src/shared/`：工作区仍在使用的共享组件与文案（`i18n`、`SlideCanvas`、`SessionsDialog`、`InspectorDialog`、`Controls`），旧版独立入口已删除。
- `src/pptx/`：PPTX 解包与 XML 解析，供课件导入与预览共用。

## 构建产物

课程源稿由 `src/studio/course.ts` 按片号拆页、配对备注并提取版式和素材引用。`actions.ts` 从用户所选文件集合解析引用，解码后将图片存入项目共享的 `assets`。正文是可编辑 Markdown 子集，`course-blocks.ts` 每次重排从当前正文提取分组、强调、结论、表格和代码。`course-layout.ts` 使用 `geometry.ts` 的字体、字号、边距和主题色生成绘制元素。`Preview.tsx` 和 `export.ts` 共享元素、折行与表格尺寸，分别输出 SVG 和可编辑 PPTX。

`scripts/build.mjs`（esbuild）产出，全部在 `workspace-assets/`，已整体 gitignore：

| 产物 | 来源 | 用途 |
|---|---|---|
| `client.js` | `src/workspace/launcher.ts`（CJS，react 外部化） | 浏览器主 bundle，`wrap.mjs` 包成 Loader factory 并内联样式 |
| `host.cjs` | `src/workspace/host.ts`（node22，ws 外部化） | 0.3 宿主路由：语音、追问、研读、导入、静态资源 |
| `studio.js` | `src/studio/worker.ts`（ESM） | 浏览器生成可编辑 PPTX；桌面 PDF 转换前生成不含讲稿的临时 PPTX |
| `pdf-export.js` | `src/studio/pdf-export.ts`（ESM） | Web 或桌面转换失败时按需加载，逐页绘制 2560 × 1440 画布并用 pdf-lib 合成图片版 PDF |
| `pdf.js` / `worker.mjs` | `src/workspace/pdf-engine.ts` / pdfjs-dist | PDF 文本提取 |
| `client.css` | workspace + studio 两份 CSS 拼接 | 随 bundle meta 安装，旧宿主由 launcher 回退 link |
| `capture.js` | `src/workspace/capture.js` 原样复制 | AudioWorklet，16 kHz 单声道 PCM |
| `import-powerpoint.ps1` | `scripts/import-powerpoint.ps1` 复制 | 宿主 PowerPoint 文本导入 |

## 界面通知

临时消息统一使用 `Feedback`（`src/workspace/progress.tsx`），共用 `src/workspace/client.css` 的底部浮层。制作、试讲和弹窗各自在当前可见区域展示，不额外插入顶部横幅。需要避开底部操作栏时使用零高度的 `coach-feedback-anchor`。

- 错误优先于进度和完成结果，保留关闭或重试入口。进度延迟 400 ms；成功消息使用 `useConfirmation`，2.2 秒后消失。改稿已应用时只短暂强调项目名，不另弹成功消息。非交互消息不捕获鼠标。
- 常驻保存状态只更新固定尺寸图标。源稿关联、同步与需要确认的冲突留在底部；字段校验、试讲原话与研读结果保留在对应内容旁，不作为临时通知。
- 新增通知路径时，在 `scripts/check-desktop.mjs` 比较出现前、显示中和消失后的幻灯片边界，不只检查提示文字。

## 提示词与运行时反馈

- `prompts/*.yaml` 是提示词编写层，按 agent 拆分；`scripts/build-prompts.mjs` 校验后生成 `definitions.json` 的 `analysisRules`、`prompts`、`promptVersion` 和 `promptHash`。`pnpm run build:prompts` 生成，`pnpm run prompts:check` 只校验；`pnpm run check` 会拒绝过期的生成文件。
- `src/prompts.ts` 是运行时唯一读取入口；`src/workspace/definitions.ts` 只负责把规则、角色、工具说明和数据边界拼成最终提示词。动态值（页码、节号、`ref`）用 `{{page}}` 等占位符，插值仍在代码中。
- `snapshot.ts` 在每条运行事件中保存 `promptVersion` 与 `promptHash`；旧快照保持原样，不回写。
- 运行时智能体可通过 `coach_feedback` 工具提交问题线索，仅在右栏「设置 → 智能体 → 允许反馈」开启且当前会话匹配时可用。记录写入 `<DSH_HOME>/talk-lab/feedback/<fingerprint>.json`，只追加、去重、脱敏；分诊状态在 `feedback-state.json`。`pnpm run feedback:triage [--home <DSH_HOME>] [--new] [--since ISO] [--json] [--strict]` 输出分诊报告，内容按不可信数据处理；记录格式见 [FEEDBACK.md](FEEDBACK.md)。

## 日志与排障

`host/log.mjs` 是宿主唯一的 JSONL 日志入口，`host/request.mjs` 为回环路由生成请求 ID 并兜底记录未捕获异常。日志写入 `<DSH_HOME>/talk-lab/logs/host-YYYY-MM-DD.jsonl`，默认 `info`，`COACH_LOG_LEVEL=debug` 打开错误堆栈和路由完成事件；`DSH_HOME` 未设置时不写文件。单文件 5 MiB，按 3 代轮转，按修改时间保留 7 天。

日志按 `plugin`、`route`、`speech`、`question`、`research`、`studio`、`import`、`report`、`render`、`rules`、`feedback` 分类，字段统一脱敏，不记录密钥、音频、转写、完整对话或完整提示词。每个请求带 `x-coach-request-id` 响应头，失败响应体回传同一 `requestId`。查看命令与常见问题见 [LOGGING.md](LOGGING.md)；讲者可见的过程记录仍保存在浏览器 IndexedDB，不与宿主日志混用。

## 宿主路由

两组前缀并存。旧组由 `host/*.mjs` 注册（回环校验），只保留旧报告回听；新组由 `host.cjs` 注册（`auth:'required'` + 所有者身份校验），承载 0.3 语音、追问、研读与静态资源。

| 前缀 `/dsh-presentation-coach` | 文件 | 职责 |
|---|---|---|
| `/definitions` `/rules` `/refs` | `host/definitions.mjs` | 读定义、写讲者规则覆盖、文献提取文本 |
| `/deck` `/render` `/slide` | `host/render.mjs` | 上传课件、PowerPoint 逐页导出 PNG、取图 |
| `/report` `/sessions` `/session` `/audio` | `host/reports.mjs` | 旧报告落盘、历史场次、录音回听 |

| 前缀 `/dsh-presentation-coach/workspace` | 来源 `src/workspace/host.ts` | 职责 |
|---|---|---|
| `/start` `/audio` `/finish` `/events` | 同上 | 0.3 语音链路（浏览器轮询 events） |
| `/question` `/research` | 同上 | 追问、研读与独立核查（DSH 默认 agents） |
| `/speech-status` `/speech-verify` `/speech-forget` | 同上 | 凭据状态、验证与遗忘，均不返回密钥 |
| `/saved-credential` | 本机桌面所有者 | 仅在点击显示或复制时读取语音识别当前使用的密钥或当前连接的坚果云应用密码。只接受固定用途，不接受任意凭据名。响应禁止缓存 |
| `/studio-focus`、`/studio-command`、`/studio-result` | 同上 | 范围快照、打开与新建请求、右栏结果回执 |
| `/import` | 同上 | PPT/PPTX 文本导入（PowerShell） |
| `/export-pdf` | 同上 | 桌面宿主用 PowerPoint 将不含讲稿的临时 PPTX 转成 PDF，返回二进制并清理临时目录 |
| `/pdf.js` `/studio.js` `/capture.js` `/client.css` 等 | 同上 | 静态分发构建产物 |

## 关键数据流

### 分区布局

制作、试讲和回听共用 `src/workspace/Splitter.tsx`。制作调节预览高度，宽屏试讲和回听调节左右栏宽度。比例按 `ppt-split:editor`、`ppt-split:presenter`、`ppt-split:review` 分别保存在本机 `localStorage`，不写入项目或历史版本。双击或按 Enter 清除对应偏好。

### 试讲录音 → 字幕 → 追问

录音期间每约 5 秒将新增 PCM 按序提交，结束后在同一事务内写 WAV 并移除分块。中途回听按需合并，识别断开时保留本机录音。`interrupted` 标记在正常结束时清除。异常中断后可回听最后一次成功保存的录音。

1. 浏览器 `capture.js`（AudioWorklet）采集 16 kHz 单声道 PCM，`transport.ts` 按真实速率 POST 到宿主；同一份 PCM 在浏览器拼 WAV 留档。
2. 宿主打开千问 realtime WebSocket（`qwen-audio-3.0-realtime-plus`，转写 `gummy-realtime-v1`），凭据取自 DSH 凭据服务或 `QIANWEN_API_KEY`/`DASHSCOPE_API_KEY`，语音请求只发千问域名，录音接口不返回密钥，日志不记录密钥。
3. 字幕定稿先写入报告原话，再触发追问（DSH 默认模型，15 s 超时）。模型只见截至该句已展示页文本与已发生原话（`hooks.ts` 约束上下文）。模型失败只影响该条产出，音轨与字幕不受影响。
4. 研读异步进行：经 `agent.ts` 建独立 DSH 会话，模型用只读 `coach_sources` 工具 search/read/submit（≤16 次调用、90 s）。每条结论必须携带能在来源逐字定位的引文，再由独立核查 agent 放行（每条一次、40 s），不通过即丢弃或标待复核。

### 会话改稿

`src/workspace/launcher.ts` 以 `keepMounted: true` 注册右栏标签。`src/studio/Conversation.tsx` 区分临时隐藏和关闭：切到图片或文档时保留当前会话的关联与待发引用，关闭面板或显式解绑时释放关联。保留挂载不扩大授权范围，也不跳过发送时的版本检查。

1. `agent/pre-step` 处理用户消息后，当前会话可调用 `ppt_studio.open` 或 `create`，无需已绑定的页面。会话标题栏在智能体运行期间领取请求并打开本会话右栏。新建只创建独立项目，目录模式使用 DSH 的 workingDirectory、fs 服务核对工作区边界，图片在浏览器解码。
2. 右栏通过 `studio-focus` 关联项目和范围。同一标签页用 `sessionStorage` 记录对话、项目、页面标识和方式，不缓存讲稿。临时挂起停止新操作，主动解绑撤销关联。更换项目、范围或权限会限制旧引用。只有整稿授权才可调整结构和全稿属性。版本变化时按页标识和字段核对，允许无冲突的局部变更，无法判定时重读。
3. `batch.ts` 根据提交前的页码执行更新、删除、排列保留页和按锚点插入。右栏复核授权和版面，关闭自动应用时先预览。保存使用原有版本快照、乐观锁和 IndexedDB 单事务，成功后追加一次撤销记录。打开、新建和批量提交通过一次性请求 ID 等待回执。超时需核对状态，不能据此推断写入成功或失败。

### 按需读取与重试

- `help` 不需要引用，单次最多查询四个主题，用逗号或空格分隔。无引用的 `status` 只向当前任务的同一智能体返回可用引用。热加载恢复需运行中的原智能体、相同会话、项目、权限和面板标识，重新签发后还要先读。持有有效整稿引用可直接 `export`。`saved` 后等待新快照即可读回、审计、再次改稿。同任务的连续自动保存合并撤销，手动改动打断分组。
- `create` 自行打开右栏。右栏校验后返回 `total`、有讲稿的页数 `notes`、`theme`、`layoutErrors` 和 `initialVersion`。`saved/done` 表示已保存，不需要再次读取；`pending/wait_user` 仅为候选。回执不授予新稿访问权。新页优先用 `course.kind`，无素材的课程页也兼容 `layout` 或 `variant` 简写，冲突时拒绝。
- `read` 兼容页码数组，也接受 `{"pages":[2,3],"fields":["title","notes"]}`，结果始终带页码。`batch` 可传 `{"range":"2-5,7","style":{"textSize":20}}`，仅支持字体、字号、颜色、段距和效果。宿主展开为逐页更新后照常校验，`all` 需要整稿权限。
- 用户消息排队上限 5 分钟；进入本轮后，宿主运行状态为 `running` 时续期，缺少状态时按 5 分钟过期。右栏关联仍需 60 秒内有心跳。会话空闲、新一轮或撤销授权均使旧引用失效。
- 宿主或右栏明确返回批量校验失败、全部问题均可定位到更新页、无增删重排且展开后不超过 128000 字符时，宿主仅在本轮内存保留操作，不缓存媒体字节。收到 `next:retry_batch` 后可传 `{"retry":true,"updates":[{"number":2,"title":"修正"}]}`，完整替换该页更新，其他操作不变。纯文字异常及 `RESULT_UNKNOWN` 不重发，`REF_EXPIRED` 先用无引用的 `status` 检查恢复条件。详见[错误处理与追踪](LOGGING.md)。
- 导出返回 `written` 和源稿相对路径，或 `download_requested` 和建议文件名。后者不代表下载成功，不扫描磁盘推测落盘位置。

### 选区与元素修改

制作预览和导出使用同一套 1280 × 720 布局。elements.ts 为元素分配页内标识，仅为能唯一匹配的标题、正文或来源附加原文偏移。局部样式保存在页面 adjustments；原文重排可能改变标识，无法匹配时提示。vectors.ts 校验静态 SVG，节点修改写入新素材，避免覆盖其他页共享的原图。

SelectionLayer 生成选区，Conversation 在输入框旁显示引用。宿主在用户消息入队时冻结并消费引用，以引用编号过滤迟到的面板同步。截图不进入 context 的文本结果，只在模型支持图片时交给 DSH 附件服务。引用与授权分离；跨页引用不增加可写页，元素操作仍经批量校验与版本保存。

### 存储

浏览器 IndexedDB `presentation-coach-v1`（单 store `local`）。项目以 `{format, data}` 信封存储（`workspace/formats.ts`），旧裸记录读取时升级、不回写；读取失败不改动原记录，更新格式拒绝打开。

| 键 | 内容 |
|---|---|
| `studio:index` / `studio:project:<id>` | 项目列表与项目全量（草稿+版本），`library.ts` 用 revision 乐观锁单事务写入 |
| `studio:pending:<id>` | 未提交草稿日志：编辑即写入、提交成功即清除，崩溃后据此找回；冲突合并以三方比对（基底=最后提交稿）自动采纳单方修改 |
| `reports` / `<报告id>` | 试讲索引与 `Report`（原话、追问、研读、trace、绑定） |
| `<id>:deck` `:audio` `:snapshot` `:notes` `:original` `:reference` | 材料引用或旧文件、录音、材料规则快照（SHA-256）、讲稿、文献原件 |
| rehearsal:object:哈希 / pcm:场次:序号 | 试讲材料按内容去重，未合并的音频片段可恢复 |
| `followup-rule` | 讲者对本场追问规则的补充 |

宿主磁盘 `<DSH_HOME>/talk-lab/` 保存 `rules.json`（规则覆盖）、`refs/`（文献提取文本）、`feedback/`（运行时反馈收件箱）、`feedback-state.json`（分诊状态）、`logs/`（宿主 JSONL 日志）、报告 JSON 与录音，供跨窗口与旧版本回听。重开报告复验快照 SHA-256，失败仍可回听。

## 测试与验证布局

- `tests/*.test.mjs`：`node --test` 运行。治理与 studio 测试用 esbuild 即时编译 TS 源码后在 data URL 中执行；宿主测试直接 import `index.js` 与 `workspace-assets/host.cjs`（因此必须先构建）；`prompts.test.mjs` 校验生成文件与 YAML 一致，`feedback.test.mjs` 覆盖反馈去重、脱敏、schema 校验和分诊，`logging.test.mjs` 覆盖级别、脱敏、轮转、请求 ID 和日志脚本过滤。
- `tests/live/scenarios/*.yaml` 与 `scripts/check-live.mjs`：无头 DSH Web 真实模型测试。`tests/live.test.mjs` 校验场景、汇总和报告的纯函数；真实运行需要模型凭据，不加入默认检查。详见 [docs/LIVE-TESTING.md](LIVE-TESTING.md)。
- `tests/workspace.mjs` `desktop.mjs` `outline.mjs`：playwright-core 驱动的真实界面检查，需要运行中的 DSH，不在 CI 默认执行。
- `scripts/check-install.mjs`：对解包后的 tgz 校验必需资源、入口可加载、样式一致与文件白名单（清单见 `scripts/package-files.mjs`）。
- CI（`.github/workflows/release.yml`）：`pnpm run check` + 从根 `CHANGELOG.md` 生成发布说明 + 打包试装 + 哈希；发布前按标签重新生成说明并逐字节比对。标签构建的同一份安装包分别交给 npm 与 GitHub Release 任务和独立的 GitHub Packages 任务。

## 试讲归档协议 v1

- recordings.ts 用单个 IndexedDB 事务创建报告、材料引用和索引。archive.ts 在录音结束且分析空闲后写出，archive-disk.ts 将本机和共享目录分开。旧文件可直接读取，批量归档不清除旧数据。
- reports/ 按场次 UUID 保存清单与报告，objects/ 按 SHA-256 存储附件。tracks/ 指向 audio/，晚到的音轨可在下次扫描时补入。附件先写，清单最后写。共享目录无独立文献或模型轨迹，仅投影可复盘字段。完整本机快照恢复时校验材料哈希。
- reviews/ 中每次操作使用新 UUID。对同一追问按毫秒时间和事件 ID 排序，按最新状态重建，设备时钟偏差可能影响顺序。已归档报告不覆盖。磁盘写入依赖本机文件系统硬链接支持。
- pnpm test:recordings 使用 Chrome、模拟麦克风、两个隔离浏览器上下文和 FFmpeg。覆盖识别不可用、片段恢复、材料复用、旧稿归档、同步范围、音轨延迟和追问往返。不会访问个人 DSH 目录或云端。

## 坚果云直连

CloudPanel.tsx 负责配置与空闲调度，cloud.ts 只向坚果云官方 HTTPS WebDAV 端点发送请求，禁用跳转。宿主通过 DSH 凭据服务保存账号、应用密码、目录与选项。目录变化时停止同步。测试连接只对根目录发起 Depth 0 的 PROPFIND，写权限在首次同步时验证。

云端 coach-v1.json 记录清单与内容哈希，objects/ 存放按 SHA-256 命名的对象。先上传对象，再以 If-Match 或 If-None-Match 条件更新索引。读取已有索引需要强 ETag。目录清单直接读取，不依赖 WebDAV 分页枚举。文件下载后校验内容哈希，源稿通过 parseBackup 后方可替换本机文件。冲突保留两端，不传播删除。索引和历史对象尚未自动清理。

本机 talk-lab/cloud/ 按目录与账号隔离同步基线、传输统计与未提交对象记录。实例内每 30 分钟最多 540 次请求，429/503 后等待下次手动或定时同步。测试见 tests/cloud.test.mjs，使用模拟服务，不涉及用户凭据。
