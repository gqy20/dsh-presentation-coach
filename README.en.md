# PPT Presentation Coach

[简体中文](https://github.com/gqy20/dsh-presentation-coach#readme) · [Watch the 60-second demo](https://home.gqy20.top/portfolio/ppt-coach.mp4) · [Download](https://github.com/gqy20/dsh-presentation-coach/releases/latest)

Turn a brief into an editable PowerPoint deck in DeepSeek Harness (DSH). Rehearse with live captions, review questions against the slide you showed, and send a question back to chat to revise the slide and speaker notes.

![Editing a temperature comparison and its two-step reveal using simulated data](https://raw.githubusercontent.com/gqy20/dsh-presentation-coach/main/docs/media/brief-chart.png)

## Install

**Desktop** — Open Plugins → Add plugin and choose the official npm registry. Enter `@gqy20/dsh-presentation-coach` and enable the plugin. Alternatively, select the prebuilt `.tgz` from GitHub Releases.

**DSH Web** — Install in your web profile, then start or restart the web app.

```sh
dsh plugin --profile web add @gqy20/dsh-presentation-coach
dsh web
```

Use npm or the release archive for installation. A Git checkout does not contain the generated host and client files. To build from source, use Node.js 24 and the pnpm version in package.json, run `pnpm install --frozen-lockfile` and `pnpm run pack:check`, then install the archive in `.pack/`.

The plugin UI is primarily in Chinese. See the [compatibility matrix](https://github.com/gqy20/dsh-presentation-coach/blob/main/docs/COMPATIBILITY.md) for tested host versions and platform limitations.

## Try it

Paste this into a new DSH chat:

> Use PPT Presentation Coach to make a four-slide, 90-second briefing with speaker notes. These are simulated data. On Monday, Tuesday and Wednesday, wait times were 10, 18 and 12 minutes on route A and 9, 11 and 10 minutes on route B. Show when the gap was widest, how it changed, and what we should measure next. Use editable charts.

1. **Draft.** Review the slides and timing in the right panel. The largest gap is seven minutes on Tuesday. By Wednesday it has narrowed to two minutes.
2. **Revise.** Link a project to the conversation with 关联对话. Choose a page range and read-only access, confirmation before saving, or direct saves. Unlink with the × on the PPT label.
3. **Rehearse.** Configure a Qwen or DashScope speech key in 语音识别. Start rehearsal and explain the chart. Live questions use only the slides shown and words spoken so far. Replay a timestamp and quote a question in the linked chat to revise the relevant slide.
4. **Export.** PowerPoint export includes speaker notes and editable charts. Some annotations and axis labels are separate objects. After changing values, check those labels or edit the table in the plugin and export again. A reading edition can include selected excerpts and video frames without the original notes or media.

## Data and permissions

- Manual editing and export do not need a speech key. Live transcription sends audio to Qwen. DSH's configured model handles writing, questions and source checks. These services may charge for use.
- The workspace stores projects, rehearsal recordings and reports locally. Jianguoyun synchronization is optional. The desktop owner can reveal or copy the active speech key and configured cloud app password in settings. Hide them before screen sharing.
- External decks are read-only. Review generated claims, citations, fonts and animation playback before presenting. The video uses simulated readings, staged interactions and composited shots.

## License

Original code and documentation are under the [MIT License](https://github.com/gqy20/dsh-presentation-coach/blob/main/LICENSE). Third-party dependencies and materials retain their own licenses.
