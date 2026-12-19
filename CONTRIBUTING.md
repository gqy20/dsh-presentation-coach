# 开发与发布

使用 Node.js 24 和 package.json 指定的 pnpm 版本。在独立仓库根目录执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm run check
# 如需同时检查并生成本地安装包，可改用 pnpm run pack:check
# 排查运行时问题时查看宿主日志
pnpm run logs:show -- --home <DSH_HOME> --level debug --last 200
```

`pnpm run check` 串联类型检查、构建和测试，`pnpm test` 也会在运行测试前重新构建。工作区入口为 `../check.ps1 -Plugin coach`。界面变更遵循 [DESIGN.md](docs/DESIGN.md)，后续工作见 [ROADMAP.md](docs/ROADMAP.md)。接手开发先读 [架构与数据流](docs/ARCHITECTURE.md) 和 [兼容矩阵](docs/COMPATIBILITY.md)。

### 真实 PowerPoint 回读

Windows 装有桌面 PowerPoint 时运行 `pnpm run check:transitions`：生成 31 页转场与动画探针，由 `scripts/check-powerpoint.ps1` 在真实 PowerPoint 中回读每页 `EntryEffect` 与动画序列数量，识别码表在 `scripts/transitions-probe.mjs`，与模型转场表同步校验。`pnpm run check:powerpoint` 另带私有示例做溢出检查。CI 的 `office.yml` 在带 `[self-hosted, windows, office]` 标签的 runner 上执行前者；没有这样的 runner 时任务排队等待，不影响 `release.yml`。

### 隔离 DSH 桌面

Windows 安装 DSH 后运行 `pnpm run check:desktop`。脚本在 `.build-tmp/desktop-*` 中生成安装包，使用独立配置和 Electron 数据目录，离线试装本仓库包，模拟模型只监听随机回环端口。需要本地 pnpm 缓存已有依赖。检查记录会输出实际 DSH 版本。用合成讲稿验证右栏关联、批改、跟页和下载的 PPTX 文件内容，另检查点选文字、定位并移除引用、框选插入静态 SVG、节点改字及导出的矢量资源。不测试真实服务与写盘对话框。

真模型复核使用独立 DSH 配置和合成课件，沿用本机默认渠道，凭据只由宿主从环境读取。让模型直接建稿，框选后发送只依赖选区的指令，核对实际落稿、引用消费和撤销。区分结构化上下文与截图识别：只有能识别未出现在文本或 SVG 源码中的图像信息，才可判定视觉链路通过。

本地验收不要直接 `_electron.launch` 后把第一个窗口当主界面。DSH 0.3 在全新的 Electron profile 上会打开独立的 `welcome.html` 欢迎/登录窗口；直接点“继续”或 Escape 只是把窗口留在后台，下一次启动仍会弹。使用 `scripts/desktop-harness.mjs`：

```js
import { launchDesktop, assertWelcomeHidden, waitForMain } from './scripts/desktop-harness.mjs'

const app = await launchDesktop({ home, userData, cwd })
await assertWelcomeHidden(app)
const page = await waitForMain(app)
```

隔离配置出现欢迎窗口时，`launchDesktop()` 隐藏窗口并调用宿主的跳过操作。主窗口可用时直接继续。`waitForMain()` 等待输入区或插件面板加载，发送指令前还要确认工作区输入框已经可编辑。升级后按 [兼容矩阵](docs/COMPATIBILITY.md) 复核。

## 测量预览与导出

在独立 DSH Web 配置启用打好的插件，使用本机 Chrome。保管好仅监听回环地址的 DSH 启动日志，其中有登录令牌，不要提交。用专用空目录存放结果，页数相同的样例应分开测量。

```sh
node scripts/bench-studio.mjs <启动日志> <报告.json> <示例项目.json> <课程目录>
```

脚本打开 1440 × 900 窗口，逐帧修改中间页标题。预热三次后采样 30 次。DOM 耗时从派发输入事件到主预览文字匹配，帧耗时到后续动画帧回调，不含真实显示器延迟。保存耗时从末次输入到已保存。导出分别记录首次、改稿后和未改重复点击到浏览器触发下载，试讲记录点击到放映页出现并经过两帧。两者不含键入后的自动保存等待。脚本在报告旁按页数写入 PPTX，建议同时回读检查对应页内容。

提交说明采用 `类型(范围): 说明`。变更包入口或运行资源时，同步核对 package.json 的 exports、files、DSH bundle 声明和 `scripts/package-files.mjs` 的发布白名单，并用生成的 tgz 在独立的桌面配置中试装。

## 回归与清理

运行 pnpm run check 检查类型、构建与单元测试，再用 pnpm run test:browser 在 Chrome 中检查项目浏览、案例、编辑、试讲、存储稳定性和录音。Ubuntu CI 执行这两组检查。LibreOffice 非标准安装可设置 LIBREOFFICE_PATH，或把程序完整路径写入仓库根目录的 .libreoffice-path（本机配置，不提交）。

桌面、排版、LibreOffice、WPS 检查成功后各保留最近两次成功结果和七天内的成功结果。目录内放 .keep 可长期保留。pnpm run clean:artifacts 预览手动清理范围，包含一小时前的历史测试目录（含失败记录）及 .pack 旧包，各保留最新两份并保护当前版本包。核对后加 --apply 执行。

## 案例与放映检查

运行 pnpm run test:examples 检查内置案例。带 --local 时同时检查本机四份快照。宿主只读 DSH_HOME/talk-lab/examples 下的 index.json（数组，每项含 id、count、cover，cover 为单页项目）和对应的 <id>.studio.json，编号仅允许小写字母、数字与连字符。不得将这些私人文件加入仓库或发布包。

Windows 安装 WPS 演示后可运行 pnpm run check:wps。它会生成临时课件，编辑备注，另存并重开，在前台放映约半分钟，核对动画、转场和逐次推进的页码。放映期间请勿手动翻页。像素和动画方向仍需单独观察。

## 发布

更新日志按使用场景归类，同一功能多次调整只写最终行为。涉及默认授权、数据迁移或模型配置的变化放在「升级须知」最前面。修复说明写用户遇到的问题，内部路径、测试脚本和实现细节留在开发文档。归档后保留空的 `Unreleased` 标题。

标签须与包版本一致且提交已合入 main。正式版用 latest，preview、beta 和 rc 分别用 preview、beta 和 next。预发布不替换 GitHub 的最新正式版。

### 更新日志与发行说明

日常变化先记在根目录 [CHANGELOG.md](CHANGELOG.md) 的 `## [Unreleased]` 下。准备发布时将本次条目归入与 package.json 版本一致的章节，例如 `## [0.3.0] - 2026-12-14`。版本标题不带 v，可追加 ` - YYYY-MM-DD`。用三级标题分类，每项用 `- ` 开头。不要把内部路径、凭据或测试材料写入公开说明。

运行 `pnpm run release:notes` 预览，或用 `node scripts/release-notes.mjs v0.3.0` 校验指定标签。普通检查和拉取请求也会验证当前版本有且仅有一段非空说明。Actions 在构建摘要展示预览，发布前再次比对构建产物里的说明，GitHub Release 正文使用同一文件。安装提示和校验说明由脚本追加。

首次发布前，包维护者需在 npm 的 Trusted publishing 授权 `gqy20/dsh-presentation-coach` 仓库的 `release.yml` 执行 `npm publish`。

发布时更新 package.json 的版本号，为同一次提交打上对应的版本标签。检查通过后，两个发布任务使用同一份试装过的 tgz。主任务发布到 npm 和 GitHub Release，附上 SHA256SUMS。独立任务发布到 GitHub Packages，两个注册表沿用相同的分发标签。

GitHub Packages 任务使用仓库自带的 GITHUB_TOKEN，只有该任务获得 packages 写权限。首次发布后核对包的仓库关联及公开可见性。若已手动补发，在包设置的 Manage Actions access 中确认本仓库有写权限。重跑时遇到同版本，只有 SHA-512 一致才跳过，校验失败应先核对原包。仅重跑失败任务即可，无须重新打标签。
