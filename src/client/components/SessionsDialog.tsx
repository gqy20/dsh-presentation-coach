import * as React from 'react';
import type { Translate } from '../i18n';

interface SessionSummary {
  readonly id: string;
  readonly savedAt: string | null;
  readonly deck: { fileName?: string; slides?: number } | null;
  readonly utterances: number;
  readonly questions: number;
  readonly audioFile: string | null;
}

interface RecordedUtterance {
  readonly id: string;
  readonly text: string;
  readonly page: number;
  readonly startMs: number;
  readonly endMs: number;
}

interface RecordedQuestion {
  readonly id: string;
  readonly page: number;
  readonly atMs: number;
  readonly text: string;
  readonly studyId: string | null;
  readonly code: string;
}

interface RecordedStudyPoint {
  readonly text: string;
  readonly source: string;
  readonly quote?: string;
}

interface RecordedReport {
  readonly savedAt?: string;
  readonly deck?: { fileName?: string; slides?: number } | null;
  readonly utterances?: RecordedUtterance[];
  readonly questions?: RecordedQuestion[];
  readonly studies?: Record<string, { state?: string; points?: RecordedStudyPoint[] }>;
  readonly rules?: Record<string, string> | null;
  readonly audioFile?: string | null;
}

export interface SessionsDialogProps {
  readonly t: Translate;
  readonly open: boolean;
  readonly onClose: () => void;
}

function clock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

function audioName(path: string | null | undefined): string | null {
  if (typeof path !== 'string' || path.length === 0) return null;
  const base = path.split(/[\\/]/).pop() ?? '';
  return /^[A-Za-z0-9._-]+\.wav$/.test(base) ? base : null;
}

export function SessionsDialog({ t, open, onClose }: SessionsDialogProps): React.ReactElement | null {
  const [sessions, setSessions] = React.useState<readonly SessionSummary[]>([]);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [report, setReport] = React.useState<RecordedReport | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const player = React.useRef<HTMLAudioElement | null>(null);

  React.useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch('/dsh-presentation-coach/sessions');
        if (!response.ok) throw new Error(String(response.status));
        const body = (await response.json()) as { sessions?: SessionSummary[] };
        if (cancelled) return;
        const list = Array.isArray(body.sessions) ? body.sessions : [];
        setSessions(list);
        setSelected(list[0]?.id ?? null);
      } catch {
        if (!cancelled) setError(t('settings.loadFailed'));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, t]);

  React.useEffect(() => {
    if (selected === null) {
      setReport(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/dsh-presentation-coach/session?id=${encodeURIComponent(selected)}`);
        if (!response.ok) throw new Error(String(response.status));
        const body = (await response.json()) as RecordedReport;
        if (!cancelled) setReport(body);
      } catch {
        if (!cancelled) setError(t('settings.loadFailed'));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selected, t]);

  const replay = React.useCallback((startMs: number): void => {
    const name = audioName(report?.audioFile);
    if (name === null) return;
    player.current?.pause();
    const audio = new Audio(`/dsh-presentation-coach/audio?name=${encodeURIComponent(name)}`);
    audio.currentTime = Math.max(0, startMs / 1000);
    player.current = audio;
    void audio.play();
  }, [report]);

  if (!open) return null;

  const rules = report?.rules ?? {};
  const studies = Object.values(report?.studies ?? {});

  return (
    <div
      className="dshtl-modal"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="dshtl-modal-card" role="dialog" aria-modal="true" aria-label={t('records.title')}>
        <header className="dshtl-modal-head">
          <span className="dshtl-modal-title">{t('records.title')}</span>
          <button type="button" className="dshtl-dismiss" onClick={onClose} aria-label={t('settings.close')}>
            ×
          </button>
        </header>

        <div className="dshtl-modal-body">
          <nav className="dshtl-modal-side" aria-label={t('records.title')}>
            {sessions.length === 0 && <p className="dshtl-modal-empty">{t('records.empty')}</p>}
            {sessions.map((session) => (
              <button
                key={session.id}
                type="button"
                className={selected === session.id ? 'dshtl-modal-tab is-active' : 'dshtl-modal-tab'}
                onClick={() => setSelected(session.id)}
                title={session.deck?.fileName ?? session.id}
              >
                {session.deck?.fileName ?? session.id}
              </button>
            ))}
          </nav>

          <section className="dshtl-modal-scroll">
            {error !== null && <p className="dshtl-modal-empty">{error}</p>}
            {report === null ? (
              <p className="dshtl-modal-empty">{t('records.pick')}</p>
            ) : (
              <>
                <h3 className="dshtl-section-title">{t('records.summary')}</h3>
                <div className="dshtl-rows">
                  <div className="dshtl-row">
                    <span className="dshtl-row-label">{t('records.deck')}</span>
                    <span className="dshtl-row-value">{report.deck?.fileName ?? '—'}</span>
                  </div>
                  <div className="dshtl-row">
                    <span className="dshtl-row-label">{t('records.savedAt')}</span>
                    <span className="dshtl-row-value">{report.savedAt ?? '—'}</span>
                  </div>
                  <div className="dshtl-row">
                    <span className="dshtl-row-label">{t('records.audio')}</span>
                    <span className="dshtl-row-value dshtl-row-path">
                      {audioName(report.audioFile) ?? t('records.noAudio')}
                    </span>
                  </div>
                </div>

                <h3 className="dshtl-section-title">{t('rail.transcript')}</h3>
                {(report.utterances ?? []).length === 0 ? (
                  <p className="dshtl-modal-empty">{t('rail.empty.transcript')}</p>
                ) : (
                  <div className="dshtl-rows">
                    {(report.utterances ?? []).map((line) => (
                      <div className="dshtl-row" key={line.id}>
                        <button type="button" className="dshtl-time" onClick={() => replay(line.startMs)}>
                          {clock(line.startMs)}
                        </button>
                        <span className="dshtl-row-value">
                          <span className="dshtl-pagechip">第 {line.page} 页</span> {line.text}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <h3 className="dshtl-section-title">{t('rail.questions')}</h3>
                {(report.questions ?? []).length === 0 ? (
                  <p className="dshtl-modal-empty">{t('rail.empty.questions')}</p>
                ) : (
                  <div className="dshtl-rows">
                    {(report.questions ?? []).map((question) => (
                      <div className="dshtl-row" key={question.id}>
                        <button type="button" className="dshtl-time" onClick={() => replay(question.atMs)}>
                          {clock(question.atMs)}
                        </button>
                        <span className="dshtl-row-value">
                          <span className="dshtl-pagechip">第 {question.page} 页</span> {question.text}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <h3 className="dshtl-section-title">{t('rail.study')}</h3>
                {studies.length === 0 ? (
                  <p className="dshtl-modal-empty">{t('rail.empty.study')}</p>
                ) : (
                  studies.map((study, index) => (
                    <div className="dshtl-rows" key={index}>
                      {(study.points ?? []).map((point, pointIndex) => (
                        <p className="dshtl-study-point" key={pointIndex}>
                          {point.text}
                          <span className="dshtl-source">{point.source}</span>
                          {point.quote !== undefined && <span className="dshtl-quote">“{point.quote}”</span>}
                        </p>
                      ))}
                    </div>
                  ))
                )}

                <h3 className="dshtl-section-title">{t('records.rules')}</h3>
                {Object.keys(rules).length === 0 ? (
                  <p className="dshtl-modal-empty">{t('records.noRules')}</p>
                ) : (
                  <div className="dshtl-rows">
                    {Object.entries(rules).map(([key, value]) => (
                      <div className="dshtl-row" key={key}>
                        <span className="dshtl-row-label">{key}</span>
                        <span className="dshtl-row-value">{value}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
