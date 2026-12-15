# 真实模型测试

`pnpm run check` 覆盖单元、构建和模拟界面，不调用真实模型。`scripts/check-live.mjs` 在无头 DSH Web 中驱动真实模型，复用同一份场景和统计口径，用于提示词、工具协议和排版改动的前后对比。

## 前置条件

- Windows，已安装 DeepSeek Harness 桌面端（当前验证版本 0.3.0-rc.2）。
- 本机 Chrome，或 Playwright 自带的 Chromium。
- 日常 `desktop` 配置已配置可用模型；测试配置会复制它的 `cordis.patch.yml`，但不复制凭据。密钥仍由 DSH 凭据服务或环境变量提供。
- Node.js 24 与项目依赖已安装。

## 运行

```sh
pnpm run test:live -- --scenario seminar --repeat 3
pnpm run test:live -- --scenario seminar --repeat 1 --out .build-tmp/live/check
pnpm run test:live -- --scenario seminar --dry-run
pnpm run test:live:report -- --out .build-tmp/live/check --baseline <旧测试目录>
```

默认输出到 `.build-tmp/live/<构建号>/<时间>/`。`run-01`、`run-02` 等目录保存单次产物，根目录生成 `summary.json` 和 `report.md`。真实模型测试会产生费用，不加入 `pnpm run check`，也不在 CI 中默认执行。

| 参数 | 默认 | 说明 |
|---|---|---|
| `--scenario` | `seminar` | `tests/live/scenarios/<名称>.yaml` |
| `--repeat` | `1` | 1–5 次，串行运行；某次失败后停止后续 |
| `--out` | 自动 | 输出目录 |
| `--baseline` | 无 | 旧测试目录、`metrics.json`、`summary.json`，或旧版 `usage-3runs.json` |
| `--profile` | `coach-live` | 独立 DSH 配置名 |
| `--home` | `~/.dsh` | DSH 数据根目录；凭据和会话仍在其中 |
| `--headed` | 关闭 | 显示浏览器，便于调试 |
| `--timeout` | `480` | 单轮等待秒数，30–3600 |
| `--max-tokens` | `2000000` | 单次运行的 Token 预算 |
| `--max-requests` | `40` | 单次运行的模型请求预算 |
| `--dry-run` | 关闭 | 只校验场景、打包和配置，不启动模型 |

## 场景

场景是普通 YAML，`steps` 的顺序就是对话顺序。`prompt` 会原样填入 DSH 输入框，`expect` 是运行结束后对项目 JSON 和导出文件的断言。

```yaml
id: seminar
version: 1
steps:
  - id: create
    prompt: 创建五页……
    expect:
      saved: true
      pages: 5
      notes: 5
  - id: batch
    prompt: 修改第 2 页标题……
    expect:
      title: {page: 2, equals: "新标题"}
      seconds: {page: 4, equals: 45}
  - id: export
    prompt: 导出 PPTX。
    expect:
      export: {format: pptx, slides: 5, notes: 5}
```

可用断言：`saved`、`pages`、`notes`、`title`、`seconds`、`layout`、`export`。`title`、`seconds`、`layout` 使用 `{page, equals}`。`export.format` 可为 `pptx`、`pdf` 或 `both`，并可检查 `slides`、`notes`。修改场景内容会改变场景指纹，基线对比仍可运行，但应在报告中注明场景已变化。

## 运行方式

1. `pnpm pack` 生成当前工作区构建，写入独立 `coach-live` 配置。
2. 以 `dsh --profile coach-live --no-open --port 0 --host 127.0.0.1` 启动 DSH Web，不打开浏览器窗口。
3. Playwright 以无头 Chromium 打开本地地址，处理首次「预览版说明」，新建会话。
4. 逐步发送提示词，从 `~/.dsh/sessions` 发现本轮会话，等待 `turn/end`。
5. 每轮后展开右侧栏，导出项目 JSON、截图；导出步骤捕获 PPTX 下载。
6. 用 `scripts/session-usage.mjs` 统计用量，校验断言，写入 `metrics.json`、`events.jsonl`、`report.md` 和截图。

右栏在 Web 端默认折叠，面板仍保持挂载。运行器会点击「打开右侧边栏」和「PPT 制作」恢复面板，不会新建空白项目。项目存储属于当前浏览器上下文，因此必须在同一次运行内完成导出。

## 指标

`metrics.json` 记录场景指纹、构建号、DSH 版本、模型、每轮用时/请求/Token/工具调用、错误码、断言和产物。`totals` 沿用会话分析口径：

- `total`、`input`、`cache`、`output`：整场会话用量，包含缓存，不等于实际费用。
- `cacheHitPercent`：`cache / (input + cache)`。
- `requests`、`ppt`、`errors`：模型请求、PPT 工具调用和 PPT 错误。
- `postCreateCalls`、`postCreateRequests`、`postCreateTokens`：建稿保存后同一轮的额外 PPT 调用及其请求用量。
- `durationSeconds`：各轮 `turn/start` 到 `turn/end` 的合计，不含启动和导出界面操作。

报告中的 Token 数值是本地会话统计，不是模型账单。比较时应使用相同模型、场景和 DSH 版本，优先看非缓存输入、输出、错误和断言，再判断总 Token 变化。

## 产物

```text
run-01/
  metrics.json       # 结构化指标与断言
  report.md          # 单次报告
  events.jsonl       # 解压后的会话事件，仅本地排障
  project-*.json     # 每轮后的项目快照
  presentation.pptx  # 导出结果
  screenshot-*.png   # 每轮后的幻灯片截图
summary.json         # 多次汇总与基线对比
report.md            # 汇总报告
```

`events.jsonl` 和项目 JSON 可能包含提示词、讲稿和素材引用，只保存在本机 `.build-tmp`，不要提交或上传。

## 安全与成本

- 真实模型调用需要显式执行；默认预算为 200 万 Token、40 次请求，超出即停止并保留现场。
- 测试配置独立于日常 `desktop` 和 `web`，不会修改日常项目；但会话会写入共享的 `~/.dsh/sessions`，测试标题会出现在历史中。
- 不复制、不打印密钥。`cordis.patch.yml` 只包含 provider、模型和 `apiKeyEnv` 引用。
- 失败时不自动删除产物，便于用 `events.jsonl` 和截图排障。

## 排障

- **输入框不可编辑**：首次加载的「预览版说明」会让输入框保持 inert，运行器会等待并点击「继续」。
- **右栏看不到**：Web 端默认折叠，运行器会展开右栏并激活「PPT 制作」；不要点击左侧启动器，那会新建空白项目。
- **找不到会话**：确认 `--home` 指向正在使用的 DSH 数据目录，且提示词与场景逐字一致。
- **导出没有下载**：检查右栏是否显示项目、导出菜单是否可用；PPTX 导出依赖浏览器下载事件。
- **模型未配置**：确认 `~/.dsh/profiles/desktop/cordis.patch.yml` 有可用的 provider 和默认模型，环境变量已设置。
- **进程残留**：运行器会结束 DSH Web 进程树；异常中断后可用 `Get-Process` 检查 `DeepSeek Harness`、`chrome` 和 `node`。
