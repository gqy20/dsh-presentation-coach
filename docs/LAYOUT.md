# 排版设置与检查

答辩使用 `design.scale` 记录样式。新项目和另存的个人答辩模板保存 v1 参数，旧稿缺省值继续由原版式决定。版本号用于识别参数格式，不保证不同渲染器或不同机器像素一致。项目、Markdown 和 JSON 均保留配置。单页字号、表格专用字号和局部调整各自优先。

| v1 参数 | 默认值 |
| --- | --- |
| coverTitle / coverSubtitle / closing | 40 / 28 / 60 pt |
| agenda / chapter / entry | 60 / 44 / 32 pt |
| title / heading / body / caption / pageNumber | 24 / 22 / 20 / 18 / 13.5 pt |
| coverMargin / captionGap | 39 / 7.5 pt |
| lineHeight | 科研正文行高倍数 1.4 |
| minBody / minCaption / minTable | 20 / 18 / 18 pt |

答辩类型右对齐并与左侧校标共用边距。上表仅说明 scale 内的单位，已有图片位置、表格内边距等仍沿用原有接口。正文下限是诊断阈值，允许用户保留较小字号。模板不会自动改动已指定的单页字号。

## 智能体

- `styles` 按本轮授权统计实际布局字号，每个角色、字号组合按页去重。可传 `{"pages":[7,9]}`。最多列出 20 条问题，按页缩小范围可查看其余问题。未标注的角色归入 other。统计使用文本框和表格基准字号，不含图片内部文字。
- `preview` 按页返回 findings 和 figures。图片只分析标记为 figure 的科研图片。PNG、常见 JPEG 取文件头估算裁切后 PPI，缺少尺寸时不推断。低于 96 PPI 提示核对原图。
- 全稿授权下用 `batch` 传 `{"design":{"scale":{"body":22,"caption":18}}}`。强制覆盖已有页面需明确发送范围样式，如 `{"range":"2-5","style":{"textSize":22}}`。
- 不同版式支持的角色不同。课程特有的标题、代码等继续使用课程版式参数。字号分布和布局建议按需查询，不会为每页额外弹窗。

## 验证

`pnpm run check` 执行通用检查。私有案例另行运行 `pnpm run check:layout` 或 `pnpm run check:powerpoint`，依赖本机 Chrome，后者还需要 Windows 桌面 PowerPoint。两者都保留本机报告，含按页检查、图片尺寸、字号统计、警告及浏览器与 Node 的文字行差异。报告和导出物可能含私人信息，不提交仓库。

PowerPoint 命令只读打开新导出的 PPTX，输出逐页 PNG 和 overflow.json。顶层文本框中文字宽度或高度超出框体 2 pt 以上会令命令失败。浏览器有 Canvas 字体测量，Node 保守估算。短尾行、文字交叠等是启发式建议。检查不覆盖原生表格内部裁切、图片内部标注和整体审美。
