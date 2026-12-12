export const STYLES = `
.dshtl-root {
  container-type: inline-size; position: relative; height: 100%; overflow: auto;
  color-scheme: light; font: 14px/1.6 "Segoe UI", "Microsoft YaHei UI", sans-serif;
  --ink: #252b28; --muted: #626972; --wash: #f5f6f5; --accent: #28614e; --dsw-alias-brand-primary: var(--accent);
  --dsw-alias-label-primary: var(--ink); --dsw-alias-label-secondary: var(--muted);
  --dsw-alias-bg-layer-1: white; --dsw-alias-bg-layer-2: var(--wash);
  --dsw-alias-state-error-primary: #943d32;
  color: var(--ink); background: white;
}
.dshtl-root *, .dshtl-root *::before, .dshtl-root *::after { box-sizing: border-box; }
.dshtl-root :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.dshtl-root button, .dshtl-root input { font: inherit; color: inherit; }
.dshtl-root button { cursor: pointer; }
.dshtl-root button:disabled { opacity: .43; cursor: default; }
.dshtl-header, .dshtl-body { max-width: 1440px; margin: auto; padding-inline: clamp(16px,3cqw,42px); }
.dshtl-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-block: 16px 20px; }
.dshtl-title { margin: 0; font-size: 18px; line-height: 1.4; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshtl-tools, .dshtl-question-head, .dshtl-glyph { display: flex; align-items: center; }
.dshtl-tools { gap: 4px; flex: none; }
.dshtl-icon-action, .dshtl-pager button { display: inline-grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 8px; background: transparent; }
.dshtl-icon-action:hover:enabled, .dshtl-pager button:hover:enabled, .dshtl-page-input:hover { background: var(--wash); }
.dshtl-icon-action[aria-pressed=true] { color: var(--accent); background: #eaf3ee; }
.dshtl-icon-action[data-recording=true] { color: #963e32; background: #faeae7; }
.dshtl-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 32px; padding: 4px 12px; border: 0; border-radius: 8px; background: var(--wash); }
.dshtl-root .dshtl-btn-primary { background: #2d3732; color: white; }
.dshtl-root .dshtl-btn-primary:hover { background: #414c46; }
.dshtl-empty { min-height: 60vh; display: grid; place-items: center; text-align: center; }
.dshtl-drop { padding: 32px; border-radius: 12px; }
.dshtl-drop.is-active { outline: 2px dashed var(--accent); background: var(--wash); }
.dshtl-empty-hint { margin: 8px 0; color: var(--muted); font-size: 13px; }
.dshtl-empty-error, .dshtl-root [role=alert] { color: #953e33; }
.dshtl-body { display: grid; align-items: start; grid-template-columns: minmax(0,2.6fr) minmax(220px,1fr); gap: clamp(20px,3.3cqw,44px); padding-bottom: 32px; }
.dshtl-main, .dshtl-rail { min-width: 0; }
.dshtl-stage { height: min(63vh, 45cqw); display: grid; place-items: center; }
.dshtl-slidecard { position: relative; border-radius: 4px; overflow: hidden; background: white; box-shadow: 0 1px 7px #19213020; }
.dshtl-slide { position: relative; overflow: hidden; }
.dshtl-slide-text {
  position: absolute;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.dshtl-slide-text p {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
}
.dshtl-slide-image {
  position: absolute;
  object-fit: fill;
  user-select: none;
  -webkit-user-drag: none;
}
.dshtl-slide-render {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  user-select: none;
  -webkit-user-drag: none;
}


.dshtl-pager, .dshtl-pager-count { display: flex; align-items: center; justify-content: center; gap: 4px; }
.dshtl-pager { margin: 7px 0 18px; color: var(--muted); font-size:13px; line-height:1.5; font-variant-numeric: tabular-nums; }
.dshtl-page-input { width: 3.4ch; text-align: center; padding: 0; border: 0; border-radius: 3px; background: transparent; }
.dshtl-footer { display: grid; gap: 16px 24px; }
.dshtl-root h2 { margin: 0; font-size: 15px; font-weight: 600; }
.dshtl-root h1.dshtl-title { font-size:18px; }
.dshtl-caption p { margin: 6px 0; font-size: clamp(16px,1.65cqw,21px); line-height: 1.65; overflow-wrap: anywhere; }
.dshtl-caption small { color:#914538; font-size:12px; font-weight:400; margin-left:8px; }
.dshtl-caption p.dshtl-muted { font-size:14px; color:var(--muted); }
.dshtl-notes { min-width: 0; }
.dshtl-notes-title { font-size: 15px; font-weight: 600; }
.dshtl-notes-body { margin-top: 6px; max-height: clamp(110px,19vh,220px); overflow: auto; overflow-wrap:anywhere; }
.dshtl-note-line {
  margin: 0 0 6px;
  max-width: 76ch;
  font-size: 13.5px;
  line-height: 1.75;
  white-space: pre-wrap;
  word-break: break-word;
}
.dshtl-note-line.is-heading { font-weight: 600; margin-top: 10px; }
.dshtl-note-line.is-bullet { position: relative; padding-left: 15px; }
.dshtl-note-line.is-bullet::before {
  content: '•';
  position: absolute;
  left: 2px;
  color: var(--dsw-alias-label-secondary);
}
.dshtl-note-gap { height: 8px; }
.dshtl-note-empty { margin: 0; padding: 2px 0; font-size: 12.5px; color: var(--dsw-alias-label-secondary); }


.dshtl-question-head { gap: 6px; color: var(--muted); font-size: 13px; }
.dshtl-question-head h2 { margin-right: 4px; color: var(--ink); }
.dshtl-question-head .dshtl-icon-action { margin-left: auto; }
.dshtl-origin, .dshtl-time, .dshtl-pagechip, .dshtl-source, .dshtl-study-btn, .dshtl-dismiss { padding: 1px 3px; border: 0; border-radius: 4px; background: transparent; }
.dshtl-root .dshtl-time, .dshtl-root .dshtl-source { color: var(--accent); font-size: 12px; font-variant-numeric: tabular-nums; }
.dshtl-root .dshtl-source:hover, .dshtl-root .dshtl-time:hover { text-decoration: underline; }
.dshtl-question-strip-text { margin: 6px 0 12px; font-size:16px; line-height:1.55; font-weight:600; }
.dshtl-tabs { display:flex; max-width: 15rem; background:var(--wash); padding:3px; gap:2px; border-radius:9px; margin:12px 0; }
.dshtl-root .dshtl-tab { flex:1; display:flex; gap:3px; align-items:center; justify-content:center; min-height:29px; padding:2px; border:0; background:transparent; color:var(--muted); border-radius:7px; font-size:13px; }
.dshtl-root .dshtl-tab.is-active { background:white; color:var(--ink); box-shadow:0 1px 3px #22382a22; }
.dshtl-root .dshtl-tab[data-ready=true], .dshtl-study-btn.is-ready { color:var(--accent); }
.dshtl-tab svg { width:14px; }
.dshtl-railbody { overflow-wrap:anywhere; max-height:72vh; overflow:auto; padding:2px; }
.dshtl-rail-empty, .dshtl-modal-empty, .dshtl-record-date { color:var(--muted); font-size:13px; margin:6px 0 12px; }
.dshtl-line { margin-bottom:10px; }
.dshtl-line.is-playing { background:#edf4f0; border-radius:5px; }
.dshtl-line-text, .dshtl-quote { display:block; }
.dshtl-root .dshtl-pagechip { color:var(--muted); font-size:12px; }
.dshtl-study { margin-bottom:16px; }
.dshtl-study-btn { font-size:13px; }
.dshtl-study-point { margin:8px 0 16px; }
.dshtl-quote { color:var(--muted); margin-top:4px; padding-left:10px; border-left:2px solid #dce1de; font-size:13px; }
.dshtl-sourceview-head { display:flex; justify-content:space-between; margin-top:12px; }
.dshtl-logline { --event-background:#f2f3f4; display:grid; grid-template-columns:auto 1fr auto; width:100%; gap:4px 6px; border:0; border-radius:8px; padding:8px 10px; background:var(--event-background); text-align:left; margin-bottom:7px; }
.dshtl-logline[data-kind=hook] { --event-background:#edf3fa; }
.dshtl-logline[data-kind=rule] { --event-background:#f4eff8; }
.dshtl-logline[data-kind=check] { --event-background:#eaf5ef; }
.dshtl-log-hook { font-size:13px; font-weight:600; }
.dshtl-log-value { grid-column:1/-1; font-size:13px; }
.dshtl-dialog { --side:172px; width:min(780px,94vw); height:min(540px,86vh); padding:0; border:0; border-radius:16px; color:var(--ink); background:white; box-shadow:0 20px 64px #17201b38; }
.dshtl-dialog[open] { display:grid; grid-template-columns:var(--side) minmax(0,1fr); grid-template-rows:58px minmax(0,1fr); }
.dshtl-dialog::backdrop { background:#17201b42; }
.dshtl-dialog-title, .dshtl-modal-side { background:var(--wash); }
.dshtl-dialog-title { grid-area:1/1; padding:0 22px; display:flex; align-items:center; }
.dshtl-dialog-head { grid-area:1/2; display:flex; padding:0 16px 0 24px; gap:8px; align-items:center; justify-content:space-between; }
.dshtl-dialog-head h3 { margin:0; font-size:17px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.dshtl-modal-side { grid-area:2/1; display:flex; flex-direction:column; gap:4px; padding:2px 10px 16px; overflow:auto; }
.dshtl-root .dshtl-modal-tab { padding:7px 11px; display:flex; align-items:center; gap:8px; border:0; border-radius:8px; background:transparent; font-size:13px; text-align:left; }
.dshtl-modal-tab:hover { background:#ebeceb; }
.dshtl-root .dshtl-modal-tab.is-active { background:white; color:#254f40; box-shadow:0 1px 3px #23382a24; }
.dshtl-modal-tab:has(small) { flex-direction:column; align-items:start; gap:1px; overflow-wrap:anywhere; }
.dshtl-modal-tab small { font-size:11px; color:var(--muted); }
.dshtl-modal-scroll { grid-area:2/2; min-width:0; overflow:auto; padding:2px 24px 24px; }
.dshtl-modal-scroll audio { width:100%; height:38px; }
.dshtl-section-title { margin:18px 0 6px; font-size:14px; font-weight:600; }
.dshtl-row { display:grid; grid-template-columns:minmax(5em,30%) minmax(0,1fr); gap:10px 16px; padding:9px 0; font-size:14px; }
.dshtl-row:has(> .dshtl-time) { grid-template-columns: 4.4em minmax(0,1fr); }
.dshtl-row > .dshtl-time { align-self:start; justify-self:start; }
.dshtl-row-label { font-weight:600; overflow-wrap:anywhere; }
.dshtl-code, .dshtl-row-note { display:block; color:var(--muted); font-size:12px; font-weight:400; margin-top:4px; overflow-wrap:anywhere; }
.dshtl-row-value { overflow-wrap:anywhere; }
.dshtl-row-check { grid-template-columns:auto 1fr; align-items:center; }
.dshtl-pre { white-space:pre-wrap; overflow-wrap:anywhere; font-size:13px; line-height:1.7; font-family:inherit; margin:0; }
.dshtl-input { width:100%; padding:8px; border:1px solid #dce2de; border-radius:7px; background:#fafbfa; }
.dshtl-modal-actions { display:flex; align-items:center; gap:8px; margin:8px 0; }
.dshtl-notice { color:var(--accent); }
.dshtl-toast {
  position: absolute;
  left: 50%;
  bottom: 18px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: min(560px, calc(100% - 40px));
  padding: 8px 12px;
  border: 1px solid var(--dsw-alias-state-error-primary);
  border-radius: 8px;
  background: var(--dsw-alias-bg-overlay);
  color: var(--dsw-alias-state-error-primary);
  font-size: 12px;
  line-height: 1.6;
  box-shadow: 0 6px 20px rgba(15, 23, 42, 0.12);
}
.dshtl-toast-dismiss {
  flex: none;
  padding: 2px 4px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}
.dshtl-toast-dismiss:hover { background: var(--dsw-alias-bg-layer-2); }


@container (min-width:850px) { .dshtl-footer:has(.dshtl-notes) { grid-template-columns:minmax(0,1fr) minmax(0,1.35fr); } }
@container (max-width:680px) {
  .dshtl-body { grid-template-columns:minmax(0,1fr); }
  .dshtl-stage { height:min(57cqw,58vh); }
  .dshtl-header { flex-wrap:wrap; }
  .dshtl-railbody { max-height:none; }
}
@media (max-width:540px) {
  .dshtl-dialog[open] { grid-template-columns: minmax(0,1fr); grid-template-rows:auto auto auto minmax(0,1fr); }
  .dshtl-dialog-title { grid-area:1/1; padding:12px 16px 4px; }
  .dshtl-modal-side { grid-area:2/1; flex-direction:row; padding:6px 10px; }
  .dshtl-modal-tab { flex:none; }
  .dshtl-dialog-head { grid-area:3/1; padding:8px 16px; }
  .dshtl-modal-scroll { grid-area:4/1; padding:0 16px 16px; }
}
.dshtl-dialog:has(.dshtl-session-link) { --side:clamp(180px,25%,230px); }
.dshtl-root .dshtl-modal-tab.dshtl-session-link { display:grid; align-content:start; gap:3px; padding:8px 10px; }
.dshtl-session-link span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.dshtl-session-link small,.dshtl-record-origin { font-variant-numeric:tabular-nums; }
.dshtl-record-line { display:grid; grid-template-columns:6.8em minmax(0,1fr); gap:10px; padding:5px 0; line-height:1.6; overflow-wrap:anywhere; }
.dshtl-record-line strong { font-weight:600; }
.dshtl-record-origin { display:flex; gap:6px; align-items:baseline; font-size:12px; color:var(--muted); }
.dshtl-record-question { margin:0 0 15px; }
.dshtl-record-evidence { background:var(--wash); padding:7px 12px; border-radius:8px; margin:4px 0; }
.dshtl-record-evidence .dshtl-study-point { margin:4px 0 8px; }
.dshtl-session-link:focus-visible,.dshtl-record-origin button:focus-visible { outline:2px solid var(--accent); outline-offset:-2px; }

`;
