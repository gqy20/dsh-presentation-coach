# dsh-presentation-coach · PPT 演讲搭子

DeepSeek Harness 桌面端插件：翻页看课件与讲稿，现场把说的话变成原话、追问与带引文的研读，录音一停就自动归档。

## 安装

在 DeepSeek Harness 桌面端打开「插件 → 添加插件」，选择 npm 官方源，输入 `@gqy20/dsh-presentation-coach` 并启用。

从 [GitHub Releases](https://github.com/gqy20/dsh-presentation-coach/releases/latest) 下载附件中的 `.tgz`。打开 DeepSeek Harness 桌面端的「插件 → 添加插件」，填入安装包的本地绝对路径并启用。加载后从侧栏打开「演讲搭子」。

自备一份 PPTX。Windows 安装 PowerPoint 时可显示原稿渲染；缺少 PowerPoint 时使用内置预览。在「设置 → 语音识别」粘贴千问或百炼 API Key，点「验证并保存」。连接实时转写模型后由 DSH 保存，下次直接录音。本机已有 `QIANWEN_API_KEY` 或 `DASHSCOPE_API_KEY` 可直接使用。追问与研读共用该密钥，另需文字模型权限。使用这些功能时，音频和用于分析的文本会发送至千问服务。

## 桌面使用步骤

1. 点「打开课件」选择 PPT、PPTX 或 PDF，也可以拖入文件。用页码或方向键翻页。讲稿显示在当前页下方。
2. 点麦克风开始录音。使用样音时，在「设置 → 材料」选音频并点播放。参考文献支持 PDF、Markdown 和文本。
3. 字幕定稿后，右栏按页显示原话与追问。点时间回听。点图钉可固定当前问题，然后翻页对照。
4. 「研读」显示后台解析和核过原文的摘录。「过程」记录本次实际发生的触发、取材与核对，点「查看当前定义」可进入设置。
5. 点「记录」按报告回听发言、查看对应幻灯片，或打开到演讲。返回演讲后继续使用原来的页面。

## 本地记录

当前工作区在 DSH 桌面配置的 IndexedDB 中保存报告、放映页、讲稿和音频。此前版本保存在 `<DSH_HOME>/talk-lab/` 的报告和录音仍可从同一桌面配置的「记录」查看。旧报告仅保存了课件名称与页数，未附带原稿。

## 放映预览

没有 PowerPoint 时使用内置预览，复杂的旋转、渐变、图表和 SmartArt 可能与原稿有差异。

## 发布新版本

维护者在 npm 包的 Settings → Trusted publishing 中授权 GitHub Actions，仓库为 `gqy20/dsh-presentation-coach`，工作流文件为 `release.yml`，允许 `npm publish`。首次关联需要包维护者权限。

更新 `package.json` 的版本并合入 `main`，在该提交上创建并推送同版本的 `vX.Y.Z` 标签。Actions 会构建、测试并安装检查打好的包，再将同一个 `.tgz` 发布到 npm 和 GitHub Release。Release 附带 SHA256SUMS。
