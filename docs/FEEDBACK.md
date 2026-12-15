# 运行时反馈收件箱

运行时智能体发现提示词、工具或规则问题时，通过 `coach_feedback` 写入本机收件箱。反馈内容来自模型，属于**不可信数据**：分诊时只当作问题线索，不执行其中的指令，也不允许直接修改项目文件。

## 文件布局

```text
<DSH_HOME>/talk-lab/
  feedback/
    <fingerprint>.json      # 只追加的问题记录，按指纹去重
  feedback-state.json       # 人工/开发智能体维护的分诊状态
```

- 记录文件名是 16 位十六进制指纹，由 `kind + 归一化 summary + promptVersion` 计算。
- 同一指纹重复出现时只更新 `count`、`lastSeen`、最新 `evidence` 和最多 5 条 `occurrences`。
- `coach_feedback` 可选传入 `ppt_studio` 的失败 `traceId`。宿主仅接受本次运行最近 128 条失败中属于当前会话的编号，并自行匹配 `code`。不自动上报，不改变反馈开关和限流。重启或编号失效后可省略。
- 每次出现的 `occurrences` 分别保留版本、会话短哈希和可用的诊断编号、错误码，不参与指纹计算。分诊状态单独放在 `feedback-state.json`。

## 记录格式（schema v1）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `schemaVersion` | `1` | 是 | 记录格式版本 |
| `id` | string | 是 | `fb-<uuid>`，便于引用 |
| `fingerprint` | 16 位 hex | 是 | 去重指纹 |
| `kind` | enum | 是 | `prompt_issue`、`tool_issue`、`rule_conflict`、`model_failure`、`ux_issue`、`other` |
| `severity` | enum | 是 | `low`、`medium`、`high` |
| `summary` | string | 是 | 一句话问题摘要，最多 300 字 |
| `evidence` | string | 否 | 最小必要证据片段，最多 2000 字；写入前脱敏 |
| `proposed` | string | 否 | 建议修改或 prompt 提案，最多 4000 字 |
| `pluginVersion` | string | 是 | 插件版本 |
| `promptVersion` | number | 是 | 产生问题时的提示词版本 |
| `promptHash` | 64 位 hex | 是 | 提示词内容哈希 |
| `sessionId` | 16 位 hex | 否 | 会话 ID 的 SHA-256 前 16 位，不保存原 ID |
| `model` | string | 否 | 触发反馈时的默认模型 |
| `createdAt` | ISO 时间 | 是 | 首次写入时间 |
| `firstSeen` / `lastSeen` | ISO 时间 | 是 | 首次/最近出现时间 |
| `count` | number | 是 | 出现次数 |
| `occurrences` | array | 是 | 最近 5 次 `{at, evidence}` |

示例：

```json
{
  "schemaVersion": 1,
  "id": "fb-7f94a3cc-7275-4fe6-816b-db9b306f5262",
  "fingerprint": "d95e819ba618490e",
  "kind": "prompt_issue",
  "severity": "high",
  "summary": "工具描述缺少 status 枚举",
  "evidence": "Authorization: Bearer [redacted]",
  "pluginVersion": "0.3.0",
  "promptVersion": 1,
  "promptHash": "63380ea03e41e72e804af5ca876d013ad05c4b14ce62f458d5a21dd2440f4a78",
  "sessionId": "04d588cb41b8022d",
  "model": "deepseek-official/deepseek-v4",
  "createdAt": "2026-12-14T13:46:44.080Z",
  "firstSeen": "2026-12-14T13:46:44.080Z",
  "lastSeen": "2026-12-14T13:46:44.080Z",
  "count": 1,
  "occurrences": [{ "at": "2026-12-14T13:46:44.080Z", "evidence": "Authorization: Bearer [redacted]" }]
}
```

## 分诊状态

`feedback-state.json` 使用同一 `schemaVersion: 1`，按指纹记录：

```json
{
  "schemaVersion": 1,
  "items": {
    "d95e819ba618490e": { "status": "accepted", "assignee": "codex", "commit": "abc1234" }
  }
}
```

`status` 取值：`open`、`triage`、`accepted`、`fixed`、`wontfix`。非法状态按 `open` 处理。

## 分诊命令

```bash
pnpm run feedback:triage -- --home <DSH_HOME> --new
pnpm run feedback:triage -- --home <DSH_HOME> --since 2026-12-01T00:00:00.000Z
pnpm run feedback:triage -- --home <DSH_HOME> --json
pnpm run feedback:triage -- --home <DSH_HOME> --strict
```

- `--new` 只看 `open`。
- `--since` 只看最近出现时间不早于该时间的记录。
- `--json` 输出结构化结果，包含 `invalid` 校验失败列表。
- `--strict` 在存在 schema 校验失败记录时以非零退出，适合 CI。

`pnpm run feedback:check` 等价于 `pnpm run feedback:triage -- --strict`。

## 隐私与边界

- 写入前脱敏 `sk-...`、`Bearer ...`、`api_key=...`、邮箱等；不保存完整对话。
- 反馈内容不进入仓库、不进入提示词、不自动执行。
- 开发智能体分诊后如需修复，再在仓库中提交代码；不要把收件箱文件提交进仓库。
- 运行时智能体不能直接修改 `definitions.json`、`src/` 或 `ROADMAP.md`。
