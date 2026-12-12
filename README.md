# dsh-presentation-coach · PPT 演讲搭子

DeepSeek Harness 桌面端插件：翻页看课件与讲稿，现场把说的话变成原话、追问与带引文的研读，录音一停就自动归档。

## 安装

在 DeepSeek Harness 桌面端打开「插件 → 添加插件」，选择 npm 官方源，输入 `@gqy20/dsh-presentation-coach` 并启用。

从 [GitHub Releases](https://github.com/gqy20/dsh-presentation-coach/releases/latest) 下载附件中的 `.tgz`。打开 DeepSeek Harness 桌面端的「插件 → 添加插件」，填入安装包的本地绝对路径并启用。加载后从侧栏打开「演讲搭子」。

自备一份 PPTX。Windows 安装 PowerPoint 时可显示原稿渲染；缺少 PowerPoint 时使用内置预览。实时转写、追问和研读需要为桌面宿主配置有对应模型权限的 `QIANWEN_API_KEY` 或 `DASHSCOPE_API_KEY`。使用这些功能时，音频和用于分析的文本会发送至千问服务。

## 桌面使用步骤

1. **打开课件**：点「打开课件」或把 `.pptx` 拖进来；翻页用 `←` `→`、`Home` `End` 或页码框。
2. **开始发言**：点工具栏的播放图标选一段 WAV（保留原文件用于回听），或点工具栏的麦克风图标。字幕原位更新，定稿落到右栏「原话」。
3. **看追问**：定稿后追问自动出现在右栏顶部 `追问 · 第 N 页 · 00:02`；点时间从该句回听，点整条回到原页。
4. **研读**：追问产生后自动后台运行，完成后「研读」标签出现要点与逐字引文；核对不通过显示「证据不足」。
5. **过程**：显示定稿、追问、研读开始、引文核对、研读完成的真实事件与当时规则。
6. **归档**：停止录音即自动生成一条记录。之后到达的追问、研读与日志会更新同一条记录；手工「存报告」也只更新这一场。
7. **回看历史**：工具栏「记录」选一场，点时间用该场保存的原音回放；换课件后再看，历史记录仍在。
8. **设置**：规则 / 钩子 / 引文 / 材料；「追问范围」可改并保存，只影响之后的事件。

## 数据位置

`<DSH_HOME>/talk-lab/`

- `rules.json` 本场规则覆盖值
- `refs/*.md` 导入的 Markdown 文献
- `audio/*.wav` 每场保存的原音（16 kHz 单声道）
- `reports/report-<sessionId>.json` 每场一条记录（同一场重复保存只更新该文件）

## 换课件隔离

切换课件时立即调用 `detachSession()`：递增代数、清空当前场 ID 与规则快照，并把上一场的原话、追问、研读、日志与音频快照归档到它自己的 `report-<sessionId>.json`。之后迟到的 `ask` / `study` / 日志合并 / 保存回执都会比对代数，落到旧场记录里，不会写进新场或新文件。

## 放映预览

没有 PowerPoint 时使用内置预览，复杂的旋转、渐变、图表和 SmartArt 可能与原稿有差异。

## 发布新版本

维护者在 npm 包的 Settings → Trusted publishing 中授权 GitHub Actions，仓库为 `gqy20/dsh-presentation-coach`，工作流文件为 `release.yml`，允许 `npm publish`。首次关联需要包维护者权限。

更新 `package.json` 的版本并合入 `main`，在该提交上创建并推送同版本的 `vX.Y.Z` 标签。Actions 会构建、测试并安装检查打好的包，再将同一个 `.tgz` 发布到 npm 和 GitHub Release。Release 附带 SHA256SUMS。
