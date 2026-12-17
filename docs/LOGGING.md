# 日志与排障

「设置 → 日志与诊断」展示本次宿主运行中最近 120 条性能记录和 120 条运行日志。反馈记录从运行日志筛选，点击刷新更新，悬停记录可查看请求 ID（如有）。摘要不含原始消息、文稿、路径和错误堆栈；历史追溯仍使用下方文件和命令。

插件将排障、性能、过程记录和反馈分开保存。

| 记录 | 位置 | 读者 | 用途 |
|---|---|---|---|
| 宿主日志 | `<DSH_HOME>/talk-lab/logs/host-YYYY-MM-DD.jsonl` | 开发者 | 排查语音、模型、导入、导出和路由错误 |
| [性能记录](PERFORMANCE.md) | `<DSH_HOME>/talk-lab/performance/` | 开发者 | 追踪制作与导出耗时，原始数据保留 90 天 |
| 过程记录 | 浏览器 IndexedDB，随报告保存 | 讲者 | 在「过程」标签查看本次触发、取材与核对 |
| 运行时反馈 | `<DSH_HOME>/talk-lab/feedback/` | 开发者 | 收集智能体发现的提示词、工具和规则问题 |

宿主日志只用于排障，不替代讲者可见的过程记录，也不保存音频、转写、完整对话或完整提示词。

## 开启与级别

默认级别为 `info`，写入 `<DSH_HOME>/talk-lab/logs/`。`DSH_HOME` 未设置时使用用户主目录下的 .dsh。

```text
COACH_LOG_LEVEL=debug   # 最详细，含错误堆栈和路由完成事件
COACH_LOG_LEVEL=info    # 默认：成功操作、模型选择、耗时
COACH_LOG_LEVEL=warn    # 只看可恢复问题
COACH_LOG_LEVEL=error   # 只看失败
```

级别只在进程启动时读取。修改后重启 DSH。

## 轮转与保留

- 单个文件上限 5 MiB，按 `host-YYYY-MM-DD.jsonl` → `.1.jsonl` → `.2.jsonl` → `.3.jsonl` 轮转。
- 每天最多保留 3 代轮转文件；进程运行期间每 6 小时检查一次，按文件修改时间删除 7 天前的日志。
- 日志写入失败只输出到宿主 stderr，不影响插件请求。

## 请求 ID

每个宿主请求生成 UUID：

- 响应头 `x-coach-request-id` 始终返回。
- 失败响应的 JSON 体包含同一 `requestId`。
- 日志中的 `requestId` 与之对应；`op` 是路由操作名。

在「设置 → 日志与诊断」刷新并选择「复制诊断」。只复制当前分类的摘要和环境版本，不复制完整日志、原始错误、会话标识、授权引用或课件。悬停可查看关联编号。工具返回的 `traceId` 标识一次操作，可关联右栏回执（debug）、批改、保存与导出性能记录；它不是授权引用或确认回执。普通 HTTP 错误通常用请求 ID 作为追踪号。

```sh
pnpm run logs:show -- --trace <traceId>
pnpm run logs:show -- --request <requestId>
pnpm run logs:show -- --session <12位会话哈希> --code REVISION_CONFLICT
pnpm run logs:show -- --category studio --last 2000 --summary
```

未传 `--home` 时依次使用 `DSH_HOME`、用户目录的 `.dsh`。离线按追踪号或请求号查询时合并宿主和性能文件；实时跟随只读宿主日志。汇总按插件版本统计筛选窗口内的工具完成、失败与拒绝，默认窗口最近 100 条日志，非全量调用数。旧版或高日志级别可能缺少成功事件，不宜直接比较失败率。

## 改稿失败后如何处理

工具失败返回 `code`、`message`、`traceId`、`next`、`retryable`。`retryable` 表示允许修正后提交，不是原样自动重发。

| next | 处理 |
|---|---|
| `read` | 先按授权读取状态或页面 |
| `correct` | 修正格式或字段；有 `allowed` 时按范围或枚举修改 |
| `retry_batch` | 仅按回执替换原批次问题页的完整更新，仍重新校验整批 |
| `new_turn` | 引用过期、授权范围或版本变化；重新发送，断联先检查右栏 |
| `check_status` | 结果未知或已提交；先核对右栏与版本，不重复写入 |
| `stop` | 已解绑、存储不足或目录冲突等；先由用户处理 |

`BATCH_VALIDATION_FAILED` 的 `count` 为本阶段发现的问题数，`issues` 最多列 8 项，含页码、错误码和可用的字段、限制。不同阶段分开校验，不能视为整稿所有问题。`REF_REVOKED`、`REF_SUPERSEDED`、`SCOPE_CHANGED`、`REVISION_CONFLICT` 和 `PANEL_OFFLINE` 只对同一会话保留最近的失效原因（最多 128 条、10 分钟），未知引用回退到 `REF_EXPIRED`。

## 分类

| category | 内容 |
|---|---|
| `plugin` | 插件启动、停止 |
| `route` | 请求完成、拒绝、未知操作、未捕获异常 |
| `speech` | 实时识别启动、就绪、结束、失败、会话过期、凭据验证 |
| `question` | 现场追问完成、模型、耗时、是否生成问题 |
| `research` | 研读与独立核查完成、模型、工具活动、核查数量 |
| `studio` | 会话范围关联、`ppt_studio` 读取、候选提交、创建和批量操作回执、拒绝原因。回执表示右栏已响应，可能仍待确认。 |
| `import` | PPT/PPTX 文本导入 |
| `report` | 旧报告保存、列表、读取和录音回听 |
| `render` | PowerPoint 导出启动、成功、失败 |
| `rules` | 规则覆盖与文献提取文本写入 |
| `feedback` | 运行时反馈写入、去重、拒绝和限流 |

常用字段：

| 字段 | 说明 |
|---|---|
| `at` | ISO 时间 |
| `level` / `category` / `message` | 基本字段 |
| `requestId` / `op` | 请求关联 |
| `durationMs` | 耗时 |
| `sessionId` / `session` | 会话 ID 的 SHA-256 前 12 位，不保存原值 |
| `model` / `reviewer` | DSH 默认模型选择 |
| `error` | 错误名、消息；`debug` 级别附带堆栈 |

## 脱敏边界

写入前统一处理：

- `sk-...`、`Bearer ...`、`api_key=...`、邮箱等替换为占位符。
- 字段名包含 `key`、`token`、`secret`、`password`、`authorization` 时整段替换。
- 字符串和对象有长度与深度上限；错误堆栈只在 `debug` 级别写入。
- 不记录音频、字幕、转写、完整对话、完整课件文本或完整提示词，只记录页码、数量、哈希和耗时。

分享日志前仍建议先浏览一遍，`debug` 级别可能包含错误堆栈中的本机路径。

## 查看命令

```bash
pnpm run logs:show -- --home <DSH_HOME> --level debug --last 200
pnpm run logs:show -- --home <DSH_HOME> --category speech
pnpm run logs:show -- --home <DSH_HOME> --since 2026-12-14T00:00:00.000Z --json
pnpm run logs:tail -- --home <DSH_HOME> --category speech --follow
```

- `--home` 指定宿主目录；不传时使用 `DSH_HOME`，再回退到用户主目录下的 .dsh。
- `--level` 最低级别，`--category` 按分类子串过滤，`--since` 按 ISO 时间过滤。
- `--last` 限制输出行数，默认 100；会跨天、跨轮转文件取最近的匹配行。
- `--full` 不截断长字段；`--json` 原样输出 JSONL，便于 `jq` 处理。
- `logs:tail` 只跟随最新文件，轮转后自动切到新文件。

## 常见问题

| 现象 | 先看什么 |
|---|---|
| 没有日志文件 | 检查默认目录和写权限；默认 `info`，可临时用 `debug` |
| 录音一直未就绪 | `category=speech` 的 `started`、`ready`、`failed`；核对千问 Key 与额度 |
| 追问为空或研读失败 | `category=question` / `research` 的 `completed` 或 `route` 错误；核对 DSH 默认模型 |
| 导入课件失败 | `category=import` 与 `route`；确认 Windows 桌面版 PowerPoint 可用 |
| PPT 页面渲染失败 | `category=render` 的 `export started` / `export failed`；检查 PowerPoint 导出 |
| 旧报告或录音打不开 | `category=report` 的 `unknown session` / `audio missing` |
| 反馈没有写入 | `category=feedback` 的 `rejected` / `rate limited`；确认右栏「设置 → 智能体 → 允许反馈」已开启 |
| 智能体行为不符合提示词 | `pnpm run feedback:triage -- --home <DSH_HOME>`，再看 `docs/FEEDBACK.md` |

## 与其他记录的关系

- 浏览器「过程」标签是讲者看到的审计轨迹，随报告存入 IndexedDB；宿主日志是排障副本，不回写报告。
- 运行时反馈是模型主动提交的问题线索，按不可信数据处理；分诊流程见 [FEEDBACK.md](FEEDBACK.md)。
- 规则、钩子和引文检查的展示与运行同源，修改规则后新事件使用新快照，旧记录不回写。

## 坚果云同步

在「日志与诊断」选择「云端同步」，输入同步 ID 的前几位筛选，复制诊断仅包含筛选结果。完整记录用 `pnpm logs:show --category sync --trace <完整ID>` 查询。每次同步复用宿主请求 ID，记录阶段、HTTP 方法、状态码、耗时和对象计数，不记邮箱、密码、URL、文件名或内容。

首次读取索引可能返回 409。仅当目录检查返回 404 且本机没有历史基线时才初始化。写入 409 或 412 时保留双方，429 或 503 时遵循等待时间。最近失败阶段、错误码、同步 ID 和重试时间保存在本机 cloud 状态文件中，成功后清除失败标记。

### 手动布局

编辑、应用改稿或点击「重新排版」时，若需要迁移或清理手动调整，性能日志会记录 `layout.repair`。按项目哈希检索，`remapped` 为迁移数量，`reflowed` 为交回自动排版的坐标组数，`removed` 为删除的记录数。只含坐标的记录可能同时计入后两项。预览不会回写源稿。遇到无法唯一定位的重复段落，可从更新前版本找回调整。公式尚未加载完成或基础排版有误时暂缓清理。
