# 兼容矩阵

记录当前验证过的运行环境与降级路径。升级宿主或依赖后请在此更新，并在发布演练中记录实际宿主版本（ROADMAP P0）。验证状态以真实桌面运行为准，构建通过不代表桌面验收。

## 宿主

| 环境 | 状态 | 说明 |
|---|---|---|
| DSH 桌面 0.3.0-rc.2（Windows x64） | 隔离实测（2026-12-15） | 桌面与运行时清单均为 rc.2，Node 24.22.3。回环模拟模型通过真实会话打开右栏、新建 20 页、批改第 5～12 页、定位第 12 页，验证选区定位、移除、框选、SVG 插入、节点文字修改和 PPTX 下载。另用独立配置运行本机默认模型 `opencode-go/deepseek-v4.1-flash`，通过建稿、引用 PNG、识别仅存在于像素中的随机五位数、自动修改标题和撤销。未测试账户登录与麦克风。 |
| DSH 桌面 0.3.0-rc.1（Windows） | 已验证（0.3.0 发布时） | 会话面板活动、右栏改稿、原生研读、凭据服务均在此版本验收 |
| DSH Web（本机 Chrome / Edge） | 已验证基础流程 | 文件选择依赖宿主支持；测量脚本用 1440 × 900 窗口 |
| 0.3 之前的旧宿主 | 兼容降级 | 无会话面板时右栏仍可确认改稿；不消费样式 meta 的渲染器由 launcher 回退注入 link（`--coach-styles-loaded` 探测）；旧版报告仅存课件名与页数，单独标明未经逐条核查 |
| 更早 DSH 版本 | 部分兼容 | `host/*.mjs` 仅保留旧报告回听；旧 ASR、文字追问/研读路由已移除，未做回归 |

运行 `pnpm run check:desktop` 进行隔离桌面检查。rc.1 和 rc.2 均支持通过 `window.dshWelcome.skip()` 进入工作区。已进入主窗口时跳过欢迎页等待。不要以模型选择器的文字判断就绪，首次加载工作区还需等输入框变为可编辑。验收时检查可见主画布和当前页码，避免误选隐藏的缩略图。

浏览器 bundle 目标 chrome120（宿主 Node 侧 node22），使用 `@scope`、容器查询与 `:has`；AudioWorklet、IndexedDB、`crypto.subtle` 为必需能力。

## 开发与 CI

| 项 | 要求 |
|---|---|
| Node.js | 24（CONTRIBUTING 与 Actions 一致） |
| pnpm | 开发环境由 `packageManager` 固定为 12.29.0。日常桌面配置沿用 DSH 自带版本（rc.2 为 11.28.5） |
| TypeScript | 5.9，仅 `--noEmit` 检查，产物由 esbuild 0.25 生成 |
| CI | ubuntu-latest；Windows 专属路径（PowerShell、PowerPoint）不在 CI 覆盖，需本地桌面验证 |

## 外部依赖与降级

| 依赖 | 用途 | 缺失时 |
|---|---|---|
| 本机 PowerPoint（Windows） | 原稿逐页 PNG 渲染、PPT/PPTX 文本导入 | 内置预览与文本提取；复杂旋转、渐变、图表、SmartArt 可能有差异 |
| 千问 realtime（`qwen-audio-3.0-realtime-plus` + `gummy-realtime-v1`） | 实时转写 | 无法录音转写；制作与导出不受影响 |
| DSH 默认模型（需工具调用） | 追问、研读、独立核查 | 提示改选模型，不自动换服务商 |
| 选区截图 | 需要 DSH 附件服务和当前模型明确声明图片输入能力 | 不支持、截图过大或保存失败时仅传结构化选区；不会切换渠道 |
| `QIANWEN_API_KEY` / `DASHSCOPE_API_KEY` 或 DSH 凭据服务 | 语音凭据；文字模型使用 DSH 默认渠道 | 设置页可粘贴验证；密钥只在宿主，不回传 |

选区最多 8 个，序列化后合计不超过 400 万字符。静态 SVG 编辑限 1.5 MB、最多 5000 个节点，每页最多 32 张独立插图。禁止脚本、外链与嵌图。

域名限制：语音请求只发往千问/百炼域名（`maas.qianwenaiapi.com`、`token-plan.maas.qianwenaiapi.com`、`token-plan.cn-beijing.maas.aliyuncs.com`）。文字模型经 DSH 默认渠道，不直连千问。`sk-sp-` 前缀密钥走 token-plan 域名。

## 数据格式版本

| 存储 | 版本标识 | 兼容策略 |
|---|---|---|
| IndexedDB | 库名 `presentation-coach-v1`，库版本 1 | 项目使用 `{format:2}` 信封，草稿与版本按 SHA-256 共享独立图片记录。兼容裸记录与 v1，仅读取不回写；保存为 v2 后旧插件无法直接打开，降级前请备份。试讲记录仍为 v1。 |
| 试讲快照 | `Snapshot.version: 2` | 重开时复验材料与规则 SHA-256，失败仍可回听 |
| 规则覆盖 | `rules.json` `version: 1` | 只影响之后的发生，历史事件关联当时快照 |
| 旧版磁盘报告 | `<DSH_HOME>/talk-lab/` | 保留可读，从「记录」打开；不迁移不重写 |

项目格式版本与未保存日志已建立；快照沿用 `version:2` 复验，录音以 `interrupted` 标记异常中断。真实窗口崩溃与迁移中断演练仍属 ROADMAP P0「异常退出恢复」。

## 材料边界

- 会话直接新建和批改依赖已启用插件的 DSH 会话窗口及原生工具调用。目录模式另需 DSH 的 `workingDirectory`、`fs` 服务，仅读取会话工作区内的课程文件和引用素材，原图合计最多 64 MiB。手动导入不依赖这两个服务。
- 课件每页提取前 5000 字符，最多 100 页；单次研读请求 ≤16 MiB；上传渲染 ≤160 MiB。
- 文献每场一份，PDF / Markdown / 文本；扫描件无文字层时需提供文本。
- 双向目录依赖安全上下文中的 `showDirectoryPicker` 和读写授权，源稿上限 200 万字节。仅支持插件生成的单文件源稿及其 `assets/` 直属素材；不支持分离的 `script.md`。不支持选择目录时可使用 ZIP 交换。Git 仅识别可读的 `.git/HEAD`，不执行 Git 命令。
- Markdown 关联每份 ≤2 MiB，只读取文字和素材引用。导入课程目录时从所选根目录及其直接课程子目录的 `assets/`、`practice/` 读取引用的 PNG、JPEG 和静态 SVG。跨课引用需选择共同上级目录，拒绝越出根目录。单张 ≤12 MiB，去重后的内嵌图片数据合计最多 3500 万字符。
- 课程使用 `course` 版式，项目 JSON 保存素材，Markdown 导出只带引用。旧插件不识别新课程版式。矩形表格最多 20 行、10 列，仍须通过版面检查。视频、动画、超链接和自定义 CSS 效果不保证保留。
