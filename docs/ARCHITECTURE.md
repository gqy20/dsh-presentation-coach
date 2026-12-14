# 架构与数据流

面向接手开发的工程师，描述当前实现的实际结构。行为约定见 [DESIGN.md](DESIGN.md) 与根目录 `AGENTS.md`，运行环境见 [COMPATIBILITY.md](COMPATIBILITY.md)。源码路径均相对仓库根目录。

## 两半与入口

插件分为宿主（Node）与浏览器（React）两半，靠 DSH 的 webServer 路由通信。

| 入口 | 文件 | 说明 |
|---|---|---|
| 宿主入口 | `index.js` | 免构建 ESM，Loader 直接 import；装配 `host/*.mjs` 与 `workspace-assets/host.cjs` |
| 浏览器入口 | `workspace-assets/client.js` | `scripts/build.mjs` 生成，`window.__ModuleLoader__.load` 注册；源码在 `src/workspace/launcher.ts` |
| 补丁声明 | `cordis.patch.yml` | DSH bundle 装载声明 |
| 共享定义 | `definitions.json` + `AGENTS.md` | 设置页展示与运行执行读同一份，见 `host/definitions.mjs` |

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
    I --> V["host/live.mjs<br/>语音桥·追问·研读·报告"]
    I --> H["workspace-assets/host.cjs<br/>src/workspace/host.ts"]
    H --> A["agent.ts / evidence.ts<br/>原生研读·引文核查"]
    H --> B["studio/agent.ts<br/>ppt_studio 会话改稿"]
  end
  T -->|"/dsh-presentation-coach/*"| V
  T -->|"/dsh-presentation-coach/workspace/*"| H
  R -->|只读临时副本| PP["本机 PowerPoint<br/>export-slides.ps1"]
  V -->|凭据仅在此| Q["千问域名<br/>ASR / 文字模型"]
  H -->|凭据仅在此| Q
  A -->|DSH 默认模型| M["agents 服务<br/>coach_sources 只读工具"]
```

## 浏览器源码分区

- `src/workspace/`：独立演讲工作区。`client.tsx` 为主状态机（打开课件、录音、追问、研读、复盘入口）；`storage.ts` 定义 IndexedDB 访问与 `Report/Line/TraceEvent` 类型；`formats.ts` 负责项目格式信封、未保存日志与损坏判定；`snapshot.ts` 生成材料与规则的 SHA-256 快照；`hooks.ts`、`evidence.ts`、`definitions.ts` 以文本注入方式在构建期内联（见 `build.mjs` 的 define），保证展示与运行同源。
- `src/studio/`：制作工作区。`model.ts` 定义项目/版本/页与节号规则；`library.ts` 负责项目持久化与乐观锁；`layout.ts` 排版与版面检查；`export.ts` 懒加载导出 PPTX；`agent.ts` 是宿主侧会话改稿桥（打包进 host.cjs，不在浏览器运行）；`LinkedSource.tsx`、`source.ts` 处理 Markdown 只读关联。
- `src/client/`：旧版入口（DeckPanel 等），仍被 `src/pptx` 与旧回放使用，未进入当前构建入口。退役计划见 ROADMAP「清理旧入口」，不要在此基础上加新功能。
- `src/pptx/`：PPTX 解包与 XML 解析，供课件导入与旧界面共用。

## 构建产物

`scripts/build.mjs`（esbuild）产出，全部在 `workspace-assets/`，已整体 gitignore：

| 产物 | 来源 | 用途 |
|---|---|---|
| `client.js` | `src/workspace/launcher.ts`（CJS，react 外部化） | 浏览器主 bundle，`wrap.mjs` 包成 Loader factory 并内联样式 |
| `host.cjs` | `src/workspace/host.ts`（node22，ws 外部化） | 0.3 宿主路由：语音、追问、研读、导入、静态资源 |
| `studio.js` | `src/studio/export.ts`（ESM） | 导出 PPTX 的懒加载 bundle，页面内容不经宿主 |
| `pdf.js` / `worker.mjs` | `src/workspace/pdf-engine.ts` / pdfjs-dist | PDF 文本提取 |
| `client.css` | workspace + studio 两份 CSS 拼接 | 随 bundle meta 安装，旧宿主由 launcher 回退 link |
| `capture.js` | `src/workspace/capture.js` 原样复制 | AudioWorklet，16 kHz 单声道 PCM |
| `import-powerpoint.ps1` | `scripts/import-powerpoint.ps1` 复制 | 宿主 PowerPoint 文本导入 |

## 宿主路由

两组前缀并存。旧组由 `host/*.mjs` 注册（回环校验），新组由 `host.cjs` 注册（`auth:'required'` + 所有者身份校验）。同一能力只保留一条实际使用的路径，迁移状态见 ROADMAP「清理旧入口」。

| 前缀 `/dsh-presentation-coach` | 文件 | 职责 |
|---|---|---|
| `/definitions` `/rules` `/refs` | `host/definitions.mjs` | 读定义、写讲者规则覆盖、文献提取文本 |
| `/deck` `/render` `/slide` | `host/render.mjs` | 上传课件、PowerPoint 逐页导出 PNG、取图 |
| `/live/start` `/live/audio` `/live/events` `/live/stop` | `host/live.mjs` | 实时转写会话：PCM 上行、SSE 字幕下行 |
| `/ask` `/study` | `host/live.mjs` | 定稿触发追问；异步研读与轮询 |
| `/report` `/sessions` `/session` `/audio` | `host/live.mjs` | 报告落盘、历史场次、录音回听 |

| 前缀 `/dsh-presentation-coach/workspace` | 来源 `src/workspace/host.ts` | 职责 |
|---|---|---|
| `/start` `/audio` `/finish` `/events` | 同上 | 0.3 语音链路（浏览器轮询 events） |
| `/question` `/research` | 同上 | 追问与研读（原生 agents 或千问直连） |
| `/speech-status` `/speech-verify` `/speech-forget` | 同上 | 凭据验证与遗忘，密钥不回传 |
| `/studio-focus` | 同上 | 会话改稿的页面关联 |
| `/import` | 同上 | PPT/PPTX 文本导入（PowerShell） |
| `/pdf.js` `/studio.js` `/capture.js` `/client.css` 等 | 同上 | 静态分发构建产物 |

## 关键数据流

### 试讲录音 → 字幕 → 追问

录音期间约每 15 秒尝试保存 WAV 与报告，`interrupted` 标记在正常结束时清除。异常中断后可回听最后一次成功保存的录音。

1. 浏览器 `capture.js`（AudioWorklet）采集 16 kHz 单声道 PCM，`transport.ts` 按真实速率 POST 到宿主；同一份 PCM 在浏览器拼 WAV 留档。
2. 宿主打开千问 realtime WebSocket（`qwen-audio-3.0-realtime-plus`，转写 `gummy-realtime-v1`），凭据取自 DSH 凭据服务或 `QIANWEN_API_KEY`/`DASHSCOPE_API_KEY`，只发千问域名，不回传、不落日志。
3. 字幕定稿先写入报告原话，再触发追问（`enable_thinking:false`、≤180 tokens、15 s）。模型只见截至该句已展示页文本与已发生原话（`hooks.ts` 约束上下文）。模型失败只影响该条产出，音轨与字幕不受影响。
4. 研读异步进行：原生路径经 `agent.ts` 建独立 DSH 会话，模型用只读 `coach_sources` 工具 search/read/submit（≤16 次调用、90 s）；千问直连 ≤700 tokens、40 s。每条结论必须携带能在来源逐字定位的引文，再由一次独立核查放行（`evidence.ts`），不通过即丢弃或标待复核。

### 会话改稿

1. 右栏选中项目与页后，`studio-focus` 固定「项目 + 草稿 revision + 片号」；输入框旁 Hint 显示关联，可解绑。
2. 用户经 DSH 原输入框发消息，`src/studio/agent.ts` 在 `agent/pre-step` 校验引用有效性，模型经 `ppt_studio` 工具读取该页文字/讲稿/来源/候选，只能提交候选稿，不能改来源、节号与片号。
3. 右栏默认由讲者确认后写入。开启自动应用后，宿主记录发送时的会话授权，右栏在保存前复查授权、草稿版本和片号，只自动应用一页。两种方式共用修改前版本和撤销流程。换项目或修改原稿会使旧引用失效，跨会话与重复提交被拒绝。

### 存储

浏览器 IndexedDB `presentation-coach-v1`（单 store `local`）。项目以 `{format, data}` 信封存储（`workspace/formats.ts`），旧裸记录读取时升级、不回写；读取失败不改动原记录，更新格式拒绝打开。

| 键 | 内容 |
|---|---|
| `studio:index` / `studio:project:<id>` | 项目列表与项目全量（草稿+版本），`library.ts` 用 revision 乐观锁单事务写入 |
| `studio:pending:<id>` | 未提交草稿日志：编辑即写入、提交成功即清除，崩溃后据此找回；冲突合并以三方比对（基底=最后提交稿）自动采纳单方修改 |
| `reports` / `<报告id>` | 试讲索引与 `Report`（原话、追问、研读、trace、绑定） |
| `<id>:deck` `:audio` `:snapshot` `:notes` `:original` `:reference` | 原课件、录音 WAV、材料规则快照（SHA-256）、讲稿、文献原件 |
| `followup-rule` | 讲者对本场追问规则的补充 |

`localStorage['presentation-coach.engine']` 记录研读引擎选择。宿主磁盘 `<DSH_HOME>/talk-lab/` 保存 `rules.json`（规则覆盖）、`refs/`（文献提取文本）、报告 JSON 与录音，供跨窗口与旧版本回听。重开报告复验快照 SHA-256，失败仍可回听。

## 测试与验证布局

- `tests/*.test.mjs`：`node --test` 运行。治理与 studio 测试用 esbuild 即时编译 TS 源码后在 data URL 中执行；宿主测试直接 import `index.js` 与 `workspace-assets/host.cjs`（因此必须先构建）。
- `tests/workspace.mjs` `desktop.mjs` `outline.mjs`：playwright-core 驱动的真实界面检查，需要运行中的 DSH，不在 CI 默认执行。
- `scripts/check-install.mjs`：对解包后的 tgz 校验必需资源、入口可加载、样式一致与文件白名单（清单见 `scripts/package-files.mjs`）。
- CI（`.github/workflows/release.yml`）：`pnpm run check` + 从根 `CHANGELOG.md` 生成发布说明 + 打包试装 + 哈希；发布前按标签重新生成说明并逐字节比对。
