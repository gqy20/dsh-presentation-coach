import { InspectorDialog } from './InspectorDialog';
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

function StudyEvidence({ study, t }: { study: NonNullable<RecordedReport['studies']>[string]; t: Translate }) {
  const points = study.points ?? [];
  if (!points.length) {
    const key = study.state === 'failed' ? 'rail.study.failed' : study.state === 'ready' ? 'records.insufficient' : 'records.unfinished';
    return <p className="dshtl-modal-empty">{t(key)}</p>;
  }
  return <div className="dshtl-record-evidence" role="group" aria-label={t('rail.study')}>
    {points.map((point, i) => <p key={i} className="dshtl-study-point">
      {point.text} <span className="dshtl-source">{point.source}</span>
      {point.quote && <span className="dshtl-quote">“{point.quote}”</span>}
    </p>)}
  </div>;
}

export function ReportDetail({ id, t }: { id: string; t: Translate }) {
  const [report, setReport] = React.useState<RecordedReport | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const [playError, setPlayError] = React.useState(false);
  const player = React.useRef<HTMLAudioElement>(null);
  React.useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void (async () => {
      try {
        const response = await fetch('/dsh-presentation-coach/session?id=' + encodeURIComponent(id), { signal:controller.signal });
        if (!response.ok) throw new Error(String(response.status));
        const data = await response.json() as RecordedReport;
        if (!controller.signal.aborted) setReport(data);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, [id, attempt]);

  if (failed) return <p role="alert">{t('records.loadError')} <button type="button" className="dshtl-btn" onClick={() => setAttempt(n => n+1)}>{t('records.retry')}</button></p>;
  if (!report) return <p role="status" className="dshtl-modal-empty">{t('settings.loading')}</p>;
  const name = audioName(report.audioFile);
  const lines = report.utterances ?? [];
  const questions = report.questions ?? [];
  const studies = report.studies ?? {};
  const linked = new Set(questions.map(q => q.studyId));
  const otherStudies = Object.entries(studies).filter(([key]) => !linked.has(key));
  const rules = Object.entries(report.rules ?? {});
  function timestamp(ms: number, page: number) {
    const time = clock(ms);
    return <div className="dshtl-record-origin">
      <span>{t('rail.page', { page })}</span>
      {name ? <button type="button" className="dshtl-time" aria-label={t('rail.replay') + ' ' + time} onClick={() => {
        if (!player.current) return;
        player.current.currentTime = Math.max(0, ms / 1000);
        setPlayError(false);
        void player.current.play().catch(error => { if (error.name !== 'AbortError') setPlayError(true); });
      }}>{time}</button> : <span>{time}</span>}
    </div>;
  }
  return <>
    {name && <audio controls preload="metadata" ref={player} onError={() => setPlayError(true)} src={'/dsh-presentation-coach/audio?name=' + encodeURIComponent(name)} />}
    {playError && <p role="alert">{t('records.playError')}</p>}
    {lines.length > 0 && <><h3 className="dshtl-section-title">{t('rail.transcript')}</h3>
      {lines.map(line => <div className="dshtl-record-line" key={line.id}>
        {timestamp(line.startMs, line.page)}<span>{line.text}</span>
      </div>)}</>}
    {questions.length > 0 && <><h3 className="dshtl-section-title">{t('rail.questions')}</h3>
      {questions.map(q => <article key={q.id} className="dshtl-record-question">
        <div className="dshtl-record-line">{timestamp(q.atMs, q.page)}<strong>{q.text}</strong></div>
        {q.studyId && studies[q.studyId] && <StudyEvidence t={t} study={studies[q.studyId]} />}
      </article>)}</>}
    {otherStudies.length > 0 && <><h3 className="dshtl-section-title">{t('rail.study')}</h3>
      {otherStudies.map(([key,study]) => <StudyEvidence key={key} t={t} study={study}/>)}</>}
    {!lines.length && !questions.length && !otherStudies.length && <p className="dshtl-modal-empty">{t('records.noContent')}</p>}
    {rules.length > 0 && <><h3 className="dshtl-section-title">{t('records.rules')}</h3>
      {rules.map(([key,value]) => <div key={key} className="dshtl-row"><span className="dshtl-row-label">{key}</span><span className="dshtl-row-value">{value}</span></div>)}</>}
  </>;
}

export function SessionsDialog({ t, onClose }: SessionsDialogProps): React.ReactElement {
  const [sessions, setSessions] = React.useState<SessionSummary[] | null>(null);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void (async () => {
      try {
        const response = await fetch('/dsh-presentation-coach/sessions', { signal:controller.signal });
        if (!response.ok) throw new Error(String(response.status));
        const body = await response.json() as { sessions: SessionSummary[] };
        if (controller.signal.aborted) return;
        if (!Array.isArray(body.sessions)) throw new Error('Invalid session list');
        setSessions(body.sessions);
        setSelected(body.sessions[0]?.id ?? null);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, [attempt]);
  const current = sessions?.find(s => s.id === selected);
  return <InspectorDialog title={t('records.title')} heading={current?.deck?.fileName ?? t('records.sessions')}
    contentKey={selected ?? ''} closeLabel={t('settings.close')} onClose={onClose}
    navigation={sessions?.map(s => <button key={s.id} type="button" className={'dshtl-modal-tab dshtl-session-link' + (s.id === selected ? ' is-active' : '')}
      aria-current={s.id === selected ? 'true' : undefined} onClick={() => setSelected(s.id)} title={s.deck?.fileName ?? s.id}>
      <span>{s.deck?.fileName ?? s.id}</span>{s.savedAt && <small>{new Date(s.savedAt).toLocaleString()}</small>}
    </button>)}>
    {failed ? <p role="alert">{t('records.loadError')} <button type="button" className="dshtl-btn" onClick={() => setAttempt(n => n+1)}>{t('records.retry')}</button></p>
      : selected ? <ReportDetail key={selected} id={selected} t={t} />
      : <p className="dshtl-modal-empty" role="status">{t(sessions === null ? 'settings.loading' : 'records.empty')}</p>}
  </InspectorDialog>;
}
