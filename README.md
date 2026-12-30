<div align="center">

<img src="icon.svg" width="72" alt="PPT 演讲搭子图标">

# PPT 演讲搭子

[![CI](https://img.shields.io/github/actions/workflow/status/gqy20/dsh-presentation-coach/release.yml?branch=main&label=CI)](https://github.com/gqy20/dsh-presentation-coach/actions/workflows/release.yml)
[![npm](https://img.shields.io/npm/v/%40gqy20%2Fdsh-presentation-coach)](https://www.npmjs.com/package/@gqy20/dsh-presentation-coach)

在 DeepSeek Harness 里用一段文字生成可编辑的 PPT。试讲时，AI 根据课件和你的原话追问。讲完后，按页回听，把问题带回对话改稿。

[English](README.en.md) · [使用指南](docs/GUIDE.md) · [排版与模板](docs/LAYOUT.md) · [更新日志](CHANGELOG.md)

</div>

https://github.com/user-attachments/assets/2b567ed4-34e6-4eb0-896e-23ee25856142

<p align="center">
  <a href="https://home.gqy20.top/portfolio/ppt-coach.mp4">单独播放</a> · <a href="https://github.com/gqy20/dsh-presentation-coach/releases/download/v0.5.3/Urban-1080p.mp4">下载 1080p</a> · <a href="https://github.com/gqy20/dsh-presentation-coach/releases/download/v0.5.3/Urban-4K.mp4">下载 4K</a><br>
  <sub>片中使用模拟数据，部分画面经过后期合成，改稿和追问为预设演示。</sub>
</p>

## 先看案例

在首页或会话右栏项目选择页的「演示案例」中点击封面即可放映。用《图书馆的四季》按系列或类别比较数据，用《一粒种子的旅程》体验入场、强调和退出。点「创建副本」可编辑、试讲或导出，原稿保持不变。

## 安装

当前源码版本为 `0.5.5`。已发布的安装包见 [GitHub Releases](https://github.com/gqy20/dsh-presentation-coach/releases)。从旧版升级前，建议先用「导出 → 项目备份」保存正在编辑的项目。

在 DeepSeek Harness 桌面端打开「插件 → 添加插件」，安装后启用。

- **npm 安装**　选择官方源，输入 `@gqy20/dsh-presentation-coach`。
- **本地安装**　从 [GitHub Releases](https://github.com/gqy20/dsh-presentation-coach/releases/latest) 下载 `.tgz`，填入文件的本机绝对路径。

使用 DSH Web 时，在终端运行以下命令安装并启动。已安装的用户重启对应宿主后生效。

```sh
dsh plugin --profile web add @gqy20/dsh-presentation-coach
dsh web
```

请用 npm 或 Release 安装包。Git 仓库不包含编译后的 `workspace-assets/`，直接安装 Git 提交可能缺少运行文件。自行构建请先按[开发说明](CONTRIBUTING.md)打包，再安装生成的 `.tgz`。

旧版升级、桌面与 Web 的差异见 [使用指南](docs/GUIDE.md#安装) 和 [宿主兼容性](docs/COMPATIBILITY.md)。

## 快速开始

### 用一段文字生成数据简报

在 DSH 新会话中粘贴下面这段话即可试用，无需准备文件。

> 用 PPT 演讲搭子做一份 5 页、两分钟的中文研究简报，每页写好讲稿。以下是模拟数据。8、10、12、14、16、18 时，广场地表温度分别为 29、34、41、46、42、35°C，林荫步道分别为 28、31、35、38、36、32°C。14 时两地气温分别为 34°C 和 33°C。请用可编辑的图表说明地表温差何时最大、到傍晚缩小了多少，以及地表温差能否代表气温差。最后说明证据局限和复测建议。

在这六次读数中，14 时地表温差最大，为 8°C；到 18 时缩小到 3°C。14 时的气温差只有 1°C。可以用这三个数字核对生成结果。详见[数据简报与选图](docs/GUIDE.md#从文字生成数据简报)。

![演讲搭子编辑器里的逐时温差、讲稿和分步动画，使用模拟数据](docs/media/brief-chart.png)

### 制作与改稿

把下面这段话发给 DSH，或从右栏新建项目、导入 Markdown 或项目 JSON。

> 用 PPT 演讲搭子，根据当前目录的 Markdown 和图片制作一份 8 页的文献汇报。每页写好讲稿，结果页优先左图右文，最后保留一页讨论。完成后打开右栏让我检查。

在右栏翻页检查。要继续改稿，点「关联对话」，选择页码范围和「仅查看」「先确认」或「直接保存」。点击下载图标可导出可编辑的 PPTX 和 PDF，也可制作[阅读版](docs/GUIDE.md#核对交付文件与制作阅读版)。

下面用他山第七课演示对话改稿。左侧要求修改第 6 页标题，右栏自动定位到第 6 页并显示新标题，架构图和讲稿仍在。截图来自实际 DSH 桌面端，演示使用了固定的模型回复。

[![左侧 DSH 对话要求修改第 6 页标题，右侧 PPT 显示修改后的标题和架构图](docs/media/lesson7-dsh-chat-edit.png)](docs/media/lesson7-dsh-chat-edit.png)

### 试讲与回听

1. 在制作页点「进入试讲」，也可从插件首页打开已有的 PPT、PPTX 或 PDF。首次录音前，在「设置 → 语音识别」配置千问 API Key。
2. 点麦克风开始试讲。课件下方显示实时字幕和讲稿，右栏根据已展示的页面和已讲内容提出问题。配置参考资料后，可在「研读」中查看通过原文核对的摘录。追问和研读使用 DSH 默认模型。
3. 结束后点时间戳回听，字幕和课件跟随原音定位。在关联项目中，可将一条原话或追问引用到 DSH 输入框，接着说明要怎么改。

## 案例 · 他山第七课「智能体运行架构（一）」

这是从 Markdown 源稿和素材生成的 29 页课件。制作和试讲截图均来自同一份课件。

### 制作效果

![DeepSeek Harness 制作界面，展示他山第七课第 6 页、大纲、讲稿和页面编辑字段](docs/media/lesson7-dsh-edit.png)

以下为 PowerPoint 实际导出的第 4、13、17 页，分别展示三栏图文、代码示例与对照表。点击图片可查看原尺寸。

| 第 4 页 · 三栏图文 | 第 13 页 · 代码示例 | 第 17 页 · 对照表 |
| --- | --- | --- |
| [![第 4 页，科研工作中的智能体](docs/media/lesson7-slide-04.png)](docs/media/lesson7-slide-04.png) | [![第 13 页，项目指令与规则](docs/media/lesson7-slide-13.png)](docs/media/lesson7-slide-13.png) | [![第 17 页，Hooks 与自动检查](docs/media/lesson7-slide-17.png)](docs/media/lesson7-slide-17.png) |

### 试讲怎么帮助改稿

以第 6 页「模型与 Harness 如何协作？」为例。讲到「每次行动都可以设置检查」时，读者可能想问「检查没通过，任务会停止还是换个方案？」回听后，可以把对应原话引用到 DSH，接着输入「在第 6 页补一句，解释检查失败后由谁决定是否继续」。

下图是进入试讲后、开始录音前的界面。讲稿在课件下方，右侧是按页查看原话、研读和过程的入口。

![DeepSeek Harness 试讲界面，展示他山第七课封面、讲稿、实时字幕和试讲记录](docs/media/lesson7-dsh-rehearse.png)

## 进一步使用

| 主题 | 文档 |
| --- | --- |
| 导入、对话改稿、试讲、导出 | [使用指南](docs/GUIDE.md) |
| 存储目录和坚果云 | [存储与同步](docs/GUIDE.md#本地记录) |
| 科研排版和答辩模板 | [排版设置](docs/LAYOUT.md) · [模板与设计规则](docs/GUIDE.md#模板与设计规则) |
| 模型、数据与排障 | [数据与模型](docs/GUIDE.md#数据与模型) · [日志](docs/LOGGING.md) |
| 开发、验证和发布 | [贡献指南](CONTRIBUTING.md) · [真实模型测试](docs/LIVE-TESTING.md) · [路线图](docs/ROADMAP.md) |

## 许可

本项目自有代码和文档采用 [MIT 许可证](LICENSE)。第三方依赖和素材沿用各自许可。

<!--
DPH-CLAIM-4608362bc866627eca9ef21be36fe376
-->
