/**
 * Panel styles.
 *
 * Only host theme tokens are used for chrome; a white slide surface is document
 * content, not chrome. Class names carry the `dshtl-` prefix so they cannot
 * collide with host or other plugin styles.
 */
export const STYLES = `
.dshtl-root {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  color-scheme: light;
  /* The workspace stays light whatever the host theme does. Tokens are set on
     this subtree only, so nothing leaks back into the host. */
  --dsw-alias-bg-base: #ffffff;
  --dsw-alias-bg-layer-1: #ffffff;
  --dsw-alias-bg-layer-2: #f4f5f7;
  --dsw-alias-bg-overlay: #ffffff;
  --dsw-alias-border-l1: #e3e5e9;
  --dsw-alias-border-l2: #cfd3da;
  --dsw-alias-label-primary: #16181d;
  --dsw-alias-label-secondary: #5c6270;
  --dsw-alias-brand-primary: #2563eb;
  --dsw-alias-state-error-primary: #d03434;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 1.5;
}
.dshtl-root *,
.dshtl-root *::before,
.dshtl-root *::after { box-sizing: border-box; }

.dshtl-header {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
  padding: 12px 20px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dshtl-brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
.dshtl-brand-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  flex: none;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-brand-primary);
}
.dshtl-title { font-size: 13px; font-weight: 600; line-height: 1.35; white-space: nowrap; }
.dshtl-header-spacer { flex: 1; min-width: 8px; }

.dshtl-file {
  display: flex;
  align-items: center;
  min-width: 0;
  max-width: 46%;
  padding: 4px 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-1);
}
.dshtl-file-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  color: var(--dsw-alias-label-secondary);
}

.dshtl-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  flex: none;
  height: 30px;
  padding: 0 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, opacity 120ms ease;
}
.dshtl-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
.dshtl-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dshtl-btn:disabled { opacity: 0.4; cursor: default; }
.dshtl-btn-primary {
  border-color: transparent;
  background: var(--dsw-alias-brand-primary);
  color: #ffffff;
}
.dshtl-btn-primary:hover:not(:disabled) {
  background: var(--dsw-alias-brand-primary);
  filter: brightness(0.94);
}
.dshtl-btn-lg { height: 36px; padding: 0 20px; font-size: 13px; }

.dshtl-main { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }

.dshtl-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  min-height: 0;
  padding: 20px 24px 8px;
  background: var(--dsw-alias-bg-layer-2);
}
.dshtl-slidecard {
  position: relative;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  overflow: hidden;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.1), 0 10px 28px rgba(15, 23, 42, 0.07);
}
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

.dshtl-pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  flex: none;
  padding: 10px 24px 2px;
}
.dshtl-pager-count {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
}
.dshtl-page-input {
  width: 52px;
  height: 26px;
  padding: 0 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
  text-align: center;
}
.dshtl-page-input:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }

.dshtl-notes {
  display: flex;
  flex-direction: column;
  flex: none;
  height: 34%;
  min-height: 132px;
  max-height: 46%;
  border-top: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.dshtl-notes-head { display: flex; align-items: center; flex: none; padding: 10px 24px 4px; }
.dshtl-notes-title { font-size: 11.5px; font-weight: 600; letter-spacing: 0.02em; color: var(--dsw-alias-label-secondary); }
.dshtl-notes-body { flex: 1; min-height: 0; overflow: auto; padding: 2px 24px 18px; }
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

.dshtl-empty { display: flex; flex: 1; align-items: center; justify-content: center; padding: 28px; min-height: 0; }
.dshtl-drop {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  width: 100%;
  max-width: 420px;
  padding: 40px 28px;
  border: 1.5px dashed var(--dsw-alias-border-l2);
  border-radius: 16px;
  background: var(--dsw-alias-bg-layer-1);
  text-align: center;
  transition: border-color 120ms ease, background-color 120ms ease;
}
.dshtl-drop.is-active {
  border-color: var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-bg-layer-2);
}
.dshtl-empty-title { font-size: 13px; color: var(--dsw-alias-label-secondary); }
.dshtl-empty-hint { margin: 0; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.dshtl-empty-error { margin: 0; max-width: 42ch; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-state-error-primary); }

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

.dshtl-livebar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  padding: 8px 24px 8px;
  border-top: 1px solid var(--dsw-alias-border-l1);
}
.dshtl-live-dot {
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 50%;
  background: var(--dsw-alias-border-l2);
}
.dshtl-live-dot.is-live { background: var(--dsw-alias-state-error-primary); }
.dshtl-live-status { flex: none; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.dshtl-live-partial {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--dsw-alias-label-primary);
  opacity: 0.85;
}
.dshtl-livebar-spacer { flex: 1; min-width: 8px; }

.dshtl-body { display: flex; flex: 1; min-height: 0; }

.dshtl-rail {
  display: flex;
  flex-direction: column;
  flex: none;
  width: 300px;
  min-height: 0;
  border-left: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.dshtl-tabs {
  display: flex;
  gap: 2px;
  flex: none;
  padding: 10px 12px 0;
}
.dshtl-tab {
  flex: 1;
  height: 28px;
  border: 0;
  border-radius: 7px 7px 0 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dshtl-tab.is-active {
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font-weight: 600;
}
.dshtl-tabline {
  display: flex;
  gap: 6px;
  flex: none;
  padding: 8px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dshtl-chip {
  height: 24px;
  padding: 0 9px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.dshtl-chip.is-active {
  border-color: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-brand-primary);
}
.dshtl-railbody { flex: 1; min-height: 0; overflow: auto; padding: 10px 12px 16px; }
.dshtl-rail-empty { margin: 6px 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dshtl-line {
  display: grid;
  grid-template-columns: auto auto 1fr;
  align-items: start;
  gap: 6px;
  padding: 6px 6px;
  border-radius: 8px;
}
.dshtl-line:hover { background: var(--dsw-alias-bg-layer-2); }
.dshtl-line.is-playing { background: var(--dsw-alias-bg-layer-2); }
.dshtl-line-text { font-size: 12.5px; line-height: 1.6; word-break: break-word; }
.dshtl-time {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-brand-primary);
  font: inherit;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.dshtl-pagechip {
  min-width: 20px;
  height: 18px;
  padding: 0 5px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 5px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 10.5px;
  cursor: pointer;
}
.dshtl-question {
  margin-bottom: 12px;
  padding: 9px 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 9px;
  background: var(--dsw-alias-bg-layer-2);
}
.dshtl-question-line {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-bottom: 4px;
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
}
.dshtl-question-label { font-weight: 600; color: var(--dsw-alias-brand-primary); }
.dshtl-question-sep { opacity: 0.6; }
.dshtl-question-code { margin-left: auto; font-size: 10px; color: var(--dsw-alias-label-secondary); }
.dshtl-question-text { margin: 0; font-size: 12.5px; line-height: 1.65; }
.dshtl-study { margin-bottom: 10px; }
.dshtl-study-point { margin: 0 0 6px; font-size: 12.5px; line-height: 1.65; }
.dshtl-source {
  margin-left: 6px;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
}

.dshtl-modal {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(15, 23, 42, 0.28);
}
.dshtl-modal-card {
  display: flex;
  flex-direction: column;
  width: min(860px, 100%);
  height: min(600px, 100%);
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 14px;
  background: var(--dsw-alias-bg-base);
  box-shadow: 0 20px 60px rgba(15, 23, 42, 0.22);
}
.dshtl-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex: none;
  padding: 12px 16px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dshtl-modal-title { font-size: 13px; font-weight: 600; }
.dshtl-modal-body { display: grid; grid-template-columns: 176px 1fr; flex: 1; min-height: 0; }
.dshtl-modal-side {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: none;
  padding: 10px 8px;
  border-right: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.dshtl-modal-tab {
  height: 32px;
  padding: 0 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}
.dshtl-modal-tab.is-active {
  background: #e6ecfb;
  color: var(--dsw-alias-brand-primary);
  font-weight: 600;
}
.dshtl-tab.is-active {
  background: #e6ecfb;
  color: var(--dsw-alias-brand-primary);
  font-weight: 600;
}
.dshtl-modal-scroll { min-width: 0; min-height: 0; overflow: auto; padding: 14px 18px 24px; }
.dshtl-section-title {
  margin: 0 0 8px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--dsw-alias-label-secondary);
}
.dshtl-pre {
  margin: 0 0 18px;
  padding: 12px;
  max-height: 220px;
  overflow: auto;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}
.dshtl-rows { display: flex; flex-direction: column; gap: 2px; }
.dshtl-row {
  display: grid;
  grid-template-columns: 148px 1fr;
  align-items: start;
  gap: 16px;
  padding: 11px 0;
  font-size: 12.5px;
  line-height: 1.65;
}
.dshtl-row-label { color: var(--dsw-alias-label-secondary); font-weight: 600; }
.dshtl-row-value {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  color: var(--dsw-alias-label-primary);
  word-break: break-word;
}
.dshtl-row-note {
  font-size: 11.5px;
  font-weight: 400;
  color: var(--dsw-alias-label-primary);
  opacity: 0.72;
}
.dshtl-row-path { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 11px; }
.dshtl-row-check { grid-template-columns: 16px 1fr auto; align-items: center; cursor: pointer; }
.dshtl-input {
  width: 100%;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12.5px;
}
.dshtl-input:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dshtl-code {
  margin-left: 6px;
  font-family: ui-monospace, Menlo, Consolas, monospace;
  font-size: 10.5px;
  font-weight: 400;
  color: var(--dsw-alias-label-secondary);
}
.dshtl-modal-actions { display: flex; align-items: center; gap: 10px; margin-top: 14px; }
.dshtl-notice { font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.dshtl-modal-empty { margin: 10px 0; font-size: 12.5px; color: var(--dsw-alias-label-secondary); }

.dshtl-study-btn {
  width: 100%;
  min-height: 26px;
  margin-bottom: 6px;
  padding: 0 9px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 7px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 11.5px;
  text-align: left;
  cursor: pointer;
}
.dshtl-study-btn.is-ready {
  border-color: #15803d;
  background: #eaf6ee;
  color: #116232;
  font-weight: 600;
}
.dshtl-study-btn:disabled { cursor: default; opacity: 0.85; }
.dshtl-quote {
  display: block;
  margin-top: 4px;
  padding-left: 8px;
  border-left: 2px solid var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-primary);
  opacity: 0.75;
  font-size: 11.5px;
}
.dshtl-question-strip {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 9px 12px;
  border: 0;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: #f5f8ff;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dshtl-question-strip-head { display: flex; align-items: center; gap: 5px; font-size: 11px; }
.dshtl-question-strip-text { font-size: 12.5px; line-height: 1.6; }
.dshtl-pin {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  margin-left: auto;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.dshtl-pin.is-active {
  border-color: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-brand-primary);
  background: #e6ecfb;
}
.dshtl-pin:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dshtl-logline {
  display: grid;
  grid-template-columns: auto auto auto 1fr;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 6px;
  border: 0;
  border-left: 2px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 11.5px;
  text-align: left;
  cursor: pointer;
}
.dshtl-logline:hover { background: var(--dsw-alias-bg-layer-2); }
.dshtl-logline[data-kind='subtitle'] { border-left-color: #2563eb; }
.dshtl-logline[data-kind='rule'] { border-left-color: #7c3aed; }
.dshtl-logline[data-kind='hook'] { border-left-color: #b45309; }
.dshtl-logline[data-kind='check'] { border-left-color: #15803d; }
.dshtl-log-hook { font-weight: 600; }
.dshtl-log-value { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; opacity: 0.72; }
.dshtl-sourceview {
  margin-top: 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
}
.dshtl-sourceview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
}
.dshtl-sourceview-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshtl-sourceview .dshtl-pre { margin: 0; border: 0; border-radius: 0 0 8px 8px; max-height: 260px; }
.dshtl-mark { background: #fde68a; color: inherit; padding: 0 1px; }

@media (max-width: 1120px) {
  .dshtl-rail { width: 248px; }
}

/* Narrow windows stack the live rail under the slide and notes; the panel
   scrolls instead of hiding the transcript. */
@media (max-width: 900px) {
  .dshtl-body { flex-direction: column; overflow-y: auto; }
  .dshtl-main { flex: 0 0 auto; }
  .dshtl-stage { flex: 0 0 auto; min-height: 220px; }
  .dshtl-notes { height: auto; max-height: 260px; }
  .dshtl-rail {
    width: 100%;
    flex: 0 0 auto;
    border-left: 0;
    border-top: 1px solid var(--dsw-alias-border-l1);
  }
  .dshtl-railbody { max-height: 360px; }
}

@media (max-width: 720px) {
  .dshtl-header { padding: 10px 14px; }
  .dshtl-stage { padding: 14px 14px 6px; }
  .dshtl-pager, .dshtl-notes-head, .dshtl-notes-body, .dshtl-livebar { padding-left: 14px; padding-right: 14px; }
  .dshtl-file { display: none; }
}
`;
