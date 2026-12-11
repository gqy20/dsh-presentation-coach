import * as React from 'react';
import type { LogEntry } from '../live';
import type { Translate } from '../i18n';
import {
  getLiveState,
  persistReport,
  pinPage,
  replayUtterance,
  startFromFile,
  startFromMic,
  stopLive,
  subscribeLive,
  toggleFollow,
} from '../live';

export interface LiveProps {
  readonly t: Translate;
  readonly page: number;
  readonly deckName: string;
  readonly slideCount: number;
  readonly onJumpPage: (page: number) => void;
  /** Jump to the definition a run-log entry came from. */
  readonly onLocateHook?: (hook: string) => void;
}

function useLiveState() {
  return React.useSyncExternalStore(subscribeLive, getLiveState, getLiveState);
}

function clock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

/** Short speaker-facing name and the CSS colour class for each run-log hook. */
const HOOK_VIEW: Record<string, { label: string; kind: string }> = {
  'utterance.finalized': { label: '字幕定稿', kind: 'subtitle' },
  'question.asked': { label: '依据规则追问', kind: 'rule' },
  'study.started': { label: '开始研读', kind: 'hook' },
  'study.completed': { label: '研读完成', kind: 'hook' },
  'citation.checked': { label: '引文核对', kind: 'check' },
};

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function trim(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

/** What actually happened for this event, in plain Chinese rather than JSON. */
function describeResult(entry: LogEntry): string {
  const detail = asRecord(entry.detail);
  const result = asRecord(entry.result);
  switch (entry.hook) {
    case 'utterance.finalized': {
      const text = typeof detail.text === 'string' ? detail.text : '';
      return text.length > 0 ? `「${trim(text, 24)}」` : '没有文字';
    }
    case 'question.asked': {
      const question = typeof result.question === 'string' ? result.question : '';
      return question.length > 0 ? `「${trim(question, 28)}」` : '本句不追问';
    }
    case 'study.started': {
      const refs = Array.isArray(result.refs) ? result.refs.length : 0;
      const slides = typeof result.slides === 'number' ? result.slides : 0;
      return `文献 ${refs} 篇 · 课件 ${slides} 页`;
    }
    case 'citation.checked': {
      const hit = typeof result.verified === 'number' ? result.verified : 0;
      const miss = typeof result.dropped === 'number' ? result.dropped : 0;
      return `命中 ${hit} 条，未命中 ${miss} 条`;
    }
    case 'study.completed': {
      const points = typeof result.points === 'number' ? result.points : 0;
      return result.insufficient === true ? `证据不足（${points} 条要点）` : `要点 ${points} 条`;
    }
    default:
      return '已记录';
  }
}

export function LiveBar({ t, page, deckName, slideCount }: LiveProps): React.ReactElement {
  const live = useLiveState();
  const input = React.useRef<HTMLInputElement | null>(null);
  const busy = live.phase === 'starting' || live.phase === 'stopping';

  const status =
    live.phase === 'live'
      ? `${t('live.recording')} · ${t('live.page')} ${String(page)}`
      : live.phase === 'starting'
        ? t('live.connecting')
        : live.phase === 'error'
          ? `${t('live.error')}：${live.error ?? ''}`
          : t('live.idle');

  return (
    <div className="dshtl-livebar">
      <span
        className={live.phase === 'live' ? 'dshtl-live-dot is-live' : 'dshtl-live-dot'}
        role="img"
        aria-label={status}
        title={status}
      />

      {live.partial !== null && (
        <span className="dshtl-live-partial" aria-live="polite">
          {live.partial.text}
        </span>
      )}

      <span className="dshtl-livebar-spacer" />

      {live.phase === 'idle' || live.phase === 'error' ? (
        <>
          <button type="button" className="dshtl-btn" onClick={() => input.current?.click()}>
            {t('live.choose')}
          </button>
          <button type="button" className="dshtl-btn" onClick={() => void startFromMic()}>
            {t('live.mic')}
          </button>
        </>
      ) : (
        <button type="button" className="dshtl-btn" onClick={() => void stopLive()} disabled={busy}>
          {t('live.stop')}
        </button>
      )}

      <button
        type="button"
        className="dshtl-btn dshtl-btn-ghost"
        disabled={live.saving || live.utterances.length === 0}
        onClick={() => void persistReport({ fileName: deckName, slides: slideCount })}
      >
        {live.reportFile === null ? t('live.report') : t('live.reported')}
      </button>

      <input
        ref={input}
        type="file"
        accept=".wav,.mp3,.m4a,.webm,.ogg,audio/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.item(0) ?? undefined;
          event.target.value = '';
          if (file !== undefined) void startFromFile(file);
        }}
      />
    </div>
  );
}

type Tab = 'transcript' | 'study' | 'process';

export function LiveRail({ t, page, onJumpPage, onLocateHook = () => undefined }: LiveProps): React.ReactElement {
  const live = useLiveState();
  const [tab, setTab] = React.useState<Tab>('transcript');
  const [sourceView, setSourceView] = React.useState<{ name: string; text: string; quote: string } | null>(null);

  const openReference = React.useCallback(async (name: string, quote: string): Promise<void> => {
    try {
      const response = await fetch(`/dsh-presentation-coach/refs?name=${encodeURIComponent(name)}`);
      if (!response.ok) return;
      const body = (await response.json()) as { name?: string; text?: string };
      if (typeof body.text !== 'string') return;
      setSourceView({ name: body.name ?? name, text: body.text, quote });
    } catch {
      // Leave the rail untouched when the reference cannot be read.
    }
  }, []);

  const matched = (view: { text: string; quote: string }): { before: string; match: string; after: string } => {
    const needle = view.quote.trim();
    const at = needle.length > 0 ? view.text.indexOf(needle) : -1;
    if (at < 0) return { before: view.text.slice(0, 700), match: '', after: '' };
    const start = Math.max(0, view.text.lastIndexOf('\n\n', at));
    const endAt = view.text.indexOf('\n\n', at + needle.length);
    const end = endAt < 0 ? Math.min(view.text.length, at + needle.length + 400) : endAt;
    return { before: view.text.slice(start, at), match: needle, after: view.text.slice(at + needle.length, end) };
  };

  // A finished question must appear without clicking a tab.
  const lastQuestionId = live.questions.at(-1)?.id ?? null;
  React.useEffect(() => {
    if (lastQuestionId !== null) setTab('transcript');
  }, [lastQuestionId]);

  const pinned = live.pinnedPage;
  const scopedPage = live.follow ? page : pinned;
  const lines = scopedPage === null ? live.utterances : live.utterances.filter((line) => line.page === scopedPage);
  const questions = scopedPage === null ? live.questions : live.questions.filter((item) => item.page === scopedPage);
  const question = questions.at(-1);
  const studies = live.questions
    .filter((item) => item.studyId !== null)
    .map((item) => ({ item, study: item.studyId === null ? undefined : live.studies[item.studyId] }))
    .filter((entry) => entry.study !== undefined && (scopedPage === null || entry.item.page === scopedPage));
  const logs = live.logs;

  return (
    <aside className="dshtl-rail" aria-label={t('rail.title')}>
      {question !== undefined && (
        <button
          type="button"
          className="dshtl-question-strip"
          onClick={() => onJumpPage(question.page)}
          title={question.text}
        >
          <span className="dshtl-question-strip-head">
            <span className="dshtl-question-label">{t('rail.questions')}</span>
            <span className="dshtl-question-sep" aria-hidden="true">·</span>
            <span>第 {question.page} 页</span>
            <span className="dshtl-question-sep" aria-hidden="true">·</span>
            <span
              className="dshtl-time"
              role="button"
              tabIndex={0}
              onClick={(event) => {
                event.stopPropagation();
                void replayUtterance(question.refs.at(-1) ?? '');
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.stopPropagation();
                  void replayUtterance(question.refs.at(-1) ?? '');
                }
              }}
            >
              {clock(question.atMs)}
            </span>
          </span>
          <span className="dshtl-question-strip-text">{question.text}</span>
        </button>
      )}

      <div className="dshtl-tabs" role="tablist">
        {(['transcript', 'study', 'process'] as const).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? 'dshtl-tab is-active' : 'dshtl-tab'}
            onClick={() => setTab(key)}
          >
            {key === 'transcript' ? t('rail.transcript') : key === 'study' ? t('rail.study') : '过程'}
          </button>
        ))}
      </div>

      <div className="dshtl-tabline">
        <button
          type="button"
          className={live.follow ? 'dshtl-chip is-active' : 'dshtl-chip'}
          onClick={() => toggleFollow()}
        >
          {t('rail.follow')}
        </button>
        <button
          type="button"
          className={pinned === null ? 'dshtl-pin' : 'dshtl-pin is-active'}
          aria-pressed={pinned !== null}
          aria-label={pinned === null ? t('rail.pinCurrent') : t('rail.pinned', { page: pinned })}
          title={pinned === null ? t('rail.pinCurrent') : t('rail.pinned', { page: pinned })}
          onClick={() => pinPage(pinned === null ? page : null)}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M9 3.5h6l-.8 6.2 3.3 3.1v1.7H6.5v-1.7l3.3-3.1L9 3.5Z"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <path d="M12 14.5V21" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div className="dshtl-railbody">
        {tab === 'transcript' &&
          (lines.length === 0 ? (
            <p className="dshtl-rail-empty">{t('rail.empty.transcript')}</p>
          ) : (
            lines.map((line) => (
              <div key={line.id} className={live.replayingId === line.id ? 'dshtl-line is-playing' : 'dshtl-line'}>
                <button
                  type="button"
                  className="dshtl-time"
                  onClick={() => void replayUtterance(line.id)}
                  title={t('rail.replay')}
                >
                  {clock(line.startMs)}
                </button>
                <button type="button" className="dshtl-pagechip" onClick={() => onJumpPage(line.page)}>
                  {line.page}
                </button>
                <span className="dshtl-line-text">{line.text}</span>
              </div>
            ))
          ))}

        {tab === 'study' &&
          (studies.length === 0 ? (
            <p className="dshtl-rail-empty">{t('rail.empty.study')}</p>
          ) : (
            studies.map(({ item, study }) =>
              study === undefined ? null : (
                <div key={item.id} className="dshtl-study">
                  <button
                    type="button"
                    className={study.state === 'ready' ? 'dshtl-study-btn is-ready' : 'dshtl-study-btn'}
                    onClick={() => onJumpPage(item.page)}
                    disabled={study.state === 'running'}
                  >
                    {study.state === 'running'
                      ? t('rail.study.running')
                      : study.state === 'failed'
                        ? t('rail.study.failed')
                        : `研读 · 第 ${item.page} 页 · 已核对 ${study.points.length} 条`}
                  </button>
                  {study.state === 'ready' && study.points.length === 0 && (
                    <p className="dshtl-rail-empty">证据不足</p>
                  )}
                  {study.points.map((point, index) => (
                    <p key={index} className="dshtl-study-point">
                      {point.text}
                      <button
                        type="button"
                        className="dshtl-source"
                        onClick={() =>
                          point.page === null || point.page === undefined
                            ? void openReference(point.source, point.quote ?? point.text)
                            : onJumpPage(point.page)
                        }
                        title={point.quote ?? point.source}
                      >
                        {point.source}
                      </button>
                      {point.quote !== undefined && <span className="dshtl-quote">“{point.quote}”</span>}
                    </p>
                  ))}
                </div>
              ),
            )
          ))}

        {sourceView !== null && (
          <div className="dshtl-sourceview" role="region" aria-label={sourceView.name}>
            <div className="dshtl-sourceview-head">
              <span className="dshtl-sourceview-name">{sourceView.name}</span>
              <button
                type="button"
                className="dshtl-dismiss"
                onClick={() => setSourceView(null)}
                aria-label="关闭"
              >
                ×
              </button>
            </div>
            <pre className="dshtl-pre">
              {matched(sourceView).before}
              {matched(sourceView).match.length > 0 && (
                <mark className="dshtl-mark">{matched(sourceView).match}</mark>
              )}
              {matched(sourceView).after}
            </pre>
          </div>
        )}

        {tab === 'process' &&
          (logs.length === 0 ? (
            <p className="dshtl-rail-empty">还没有运行事件</p>
          ) : (
            logs
              .slice()
              .reverse()
              .map((entry, index) => {
                const view = HOOK_VIEW[entry.hook] ?? { label: entry.hook, kind: 'rule' };
                const askScope = entry.rules?.askScope;
                return (
                  <button
                    key={`${entry.at}-${index}`}
                    type="button"
                    className="dshtl-logline"
                    data-kind={view.kind}
                    onClick={() => onLocateHook(entry.hook)}
                    title={entry.hook}
                  >
                    <span className="dshtl-time">{clock(entry.at)}</span>
                    <span className="dshtl-log-hook">{view.label}</span>
                    {entry.page !== null && <span className="dshtl-pagechip">{entry.page}</span>}
                    <span className="dshtl-log-value" style={{ whiteSpace: 'normal' }}>
                      {describeResult(entry)}
                      {askScope !== undefined && (
                        <span style={{ display: 'block', opacity: 0.7 }}>规则：{askScope}</span>
                      )}
                    </span>
                  </button>
                );
              })
          ))}
      </div>
    </aside>
  );
}
