# 制作与导出性能

## DSH 会话 Token 用量

需要用真实模型重复验证提示词或工具改动时，使用 [docs/LIVE-TESTING.md](LIVE-TESTING.md) 的无头测试，自动完成多轮对话、导出、统计和基线对比。

2026-12-15，0.4.1 开发构建（`e7d88c2-dirty`）在无头 DSH Web 中用 `seminar` 场景复测一次：625,179 Token（非缓存输入 143,129，缓存 475,456，输出 6,594），139.8 秒，PPT 调用 12 次，9/9 断言通过，导出 5 页 PPTX 和 5 页讲稿。这是单次结果，不是三次平均；口径和复测命令见 [docs/LIVE-TESTING.md](LIVE-TESTING.md)。

使用 Node.js 24，在仓库根目录执行（将占位符替换为完整会话 ID）：

```sh
pnpm run perf:session -- session-<UUID>
pnpm run perf:session -- session-<新UUID> --compare session-<旧UUID> --json
```

只在本机读取指定会话的 `sessions/*/session-<UUID>/session.v4.jsonl.zstd`。用 `--home` 指定 DSH 数据根目录，默认使用 `DSH_HOME` 或 `~/.dsh`。建议等会话结束后分析，不上传、不写回、不输出消息正文或工具参数。

- `input`、`cache`、`output`、`total` 来自整场会话各轮模型用量，不是插件独占费用。`resumeInput` 是恢复请求的输入子集，不另加。`missingUsage` 表示未含用量的消息数，`pendingTools` 表示未匹配到结果的调用数。
- `ppt`、`errors`、`expired` 仅统计 PPT 工具。`savedBatches` 只数明确的整批保存回执；`repeatedBatches` 按相同 payload 计数，不一定是误操作。`bundleReads` 按检索参数中的 `workspace-assets` 粗略识别，`bundleChars` 和 `resultChars` 是字符量，不是 Token。
- `createAttempts` 统计建稿调用，`savedCreates` 只统计明确保存的回执（兼容旧文本）。保存后同一轮中，`postCreateCalls` 为后续 PPT 工具调用数，`postCreateRequests` 为产生这些调用的模型请求数，`postCreateTokens` 为这些请求的总用量。同一步多次调用仅累计一次请求和用量，不含纯文字收尾或下一轮。包含缓存、其他工具和必要操作，不代表可节省的用量。
- `errorsByCode` 汇总 PPT 失败，旧版无法识别的归入 `UNKNOWN`。`failedTurnTokens` 是发生过 PPT 错误的整轮 token 合计，每轮只计一次，含缓存及其他任务，不能解释为插件浪费或可节省的 token。
- `retryBatches` 只计显式 `retry:true` 调用，`recoveredBatches` 只计其中收到已保存回执的调用。`recoveryPercent` 是二者比值，无重提时为 `null`，待确认不计为已保存。
- `delta` 为新会话减旧会话。比较时使用相同模型、课件和操作，优先看未缓存输入、输出、引用失败和重复调用，再核对实际保存与导出结果。

## 制作耗时

默认写到 `<DSH_HOME>/talk-lab/performance/perf-YYYY-MM-DD.jsonl`。原始数据按文件修改时间清理，最多保留 90 天，每天按 5 MiB 轮转三代。宿主未设置 DSH_HOME 时不写入。独立的性能记录不受普通排障日志级别影响。

每条记录含时间、构建标识、版本、操作 ID、成功状态、毫秒耗时。项目 ID 在宿主变为 12 位哈希。导出按需附页数、图片元素数、字节数、缓存与增量标志、后台线程状态、排版和生成耗时。用 `conversionId` 对应宿主日志的 `requestId`。不保存标题、文字、链接、讲稿、路径、音视频或提示词。短操作合并发送，强制退出或网络异常时可能丢失最后一批。

| 操作 | 计时范围 |
|---|---|
| import | 制作面板读取源稿、素材、创建或暂存项目 |
| preview | 输入修改到 React 更新后的下一帧，连续修改可合并 |
| layout | 全稿重新排版计算，不含界面绘制 |
| save | 草稿写入队列和存储，不含停笔等待 |
| batch | 批量应用和校验，不含智能体推理与保存 |
| export.pptx / export.pdf / export.both | 从选择格式至触发下载，含检查、缓存、生成与留版，不含用户选择路径和写盘 |
| export.multi | 两路并发导出和 ZIP 打包，单项目还会分别计时 |

## 排查与对比

在仓库根目录运行，替换示例中的 DSH 配置目录。命令行未指定目录时使用 DSH_HOME，未设置时使用仓库下的 .build-tmp/perf 作为本地测试目录。

```powershell
pnpm perf:show --home <DSH_HOME> --operation export.pdf --last 20
pnpm perf:summary --home <DSH_HOME>
pnpm perf:bench --home <DSH_HOME>
pnpm perf:bench --home <DSH_HOME> lesson7.json lesson8.json
pnpm perf:compare before.json after.json
pnpm perf:check before.json after.json --threshold 20
```

查看和汇总支持 `--project` 哈希及 `--build` 筛选。运行 summary 时会在 performance/daily 写入当日与历史各日的匿名分类统计，含成功操作平均值、P50、P95 和失败数量。汇总和 benchmarks 报告由开发者管理，原始日志清理不影响已生成的统计文件。

bench 将报告放在 talk-lab/benchmarks。默认测试 29 和 45 页合成文字稿，预热一次后取 11 次中位数。指定项目 JSON 时每份预热一次后取 3 次中位数。仅测试 Node 下的完整 PPTX 生成。比较时按样本内容哈希匹配，耗时增加超过阈值时 check 返回非零退出码。请在同一台机器、同一运行环境下复测。短任务容易受到调度影响，建议用固定真实项目确认变化。

## 本机桌面基线

2026-12-15，隔离 DSH 桌面，按相同流程从课程 Markdown、讲稿和素材导入，改第 13 页标题再导出。以下为单次观察，下载计时截止于调用下载入口。基线版本为 5eae49a，优化版为该提交上的开发构建。MB 按十进制计算。

| 操作 | 29 页原版 | 29 页优化版 | 45 页原版 | 45 页优化版 |
|---|---:|---:|---:|---:|
| 导入，毫秒 | 2219 | 2443 | 3285 | 3332 |
| 首次 PPTX，毫秒 | 3210 | 2091 | 3377 | 2282 |
| 改标题后 PPTX，毫秒 | 2907 | 242 | 3189 | 264 |
| 首次 PDF，毫秒 | 14320 | 13803 | 16427 | 10934 |
| PDF 切回 PPTX，毫秒 | 2813 | 7 | 3082 | 5 |
| PPTX 大小，MB | 23.28 | 9.02 | 26.25 | 12.25 |

两项目并发生成并打包用时 2845 毫秒。旧版双进程实验平均 3733 毫秒，运行环境和计时口径不同。图片优化复用重复素材，不降低原图分辨率。桌面 PDF 仍依赖 PowerPoint 转换，Web 端及转换失败时回退为图片版 PDF。
