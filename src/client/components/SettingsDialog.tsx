import * as React from 'react';
import type { Translate } from '../i18n';
import { getStudyRefs, setStudyRefs, subscribeStudyRefs } from '../live';

interface RuleDefinition {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly note?: string;
  readonly edited?: boolean;
}

interface HookDefinition {
  readonly id: string;
  readonly label: string;
  readonly when: string;
  readonly effect: string;
}

interface CitationDefinition {
  readonly id: string;
  readonly label: string;
  readonly rule: string;
  readonly onFail: string;
}

interface Definitions {
  readonly conventions: string;
  readonly rules: readonly RuleDefinition[];
  readonly hooks: readonly HookDefinition[];
  readonly citations: readonly CitationDefinition[];
  readonly source?: { readonly package?: string; readonly override?: string };
}

interface ReferenceFile {
  readonly name: string;
  readonly title: string;
}

type Tab = 'rules' | 'hooks' | 'citations' | 'materials';

export interface SettingsFocus {
  readonly tab: 'rules' | 'hooks' | 'citations' | 'materials';
  readonly id: string;
}

export interface SettingsDialogProps {
  readonly t: Translate;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly focus?: SettingsFocus | null;
}

const TABS: readonly Tab[] = ['rules', 'hooks', 'citations', 'materials'];
const FOLLOW_UP_KEY = 'askScope';

export function SettingsDialog({ t, open, onClose, focus }: SettingsDialogProps): React.ReactElement | null {
  const [tab, setTab] = React.useState<Tab>('rules');
  const [definitions, setDefinitions] = React.useState<Definitions | null>(null);
  const [draft, setDraft] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [refs, setRefs] = React.useState<readonly ReferenceFile[]>([]);
  // One source of truth: the session reference list owned by the live store, so
  // import, checkbox, reopen, and deck switch all see the same selection.
  const selected = React.useSyncExternalStore(subscribeStudyRefs, getStudyRefs, getStudyRefs);
  const fileRef = React.useRef<HTMLInputElement | null>(null);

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
        const response = await fetch('/dsh-presentation-coach/definitions');
        if (!response.ok) throw new Error(String(response.status));
        const body = (await response.json()) as Definitions;
        if (cancelled) return;
        setDefinitions(body);
        const rule = body.rules.find((entry) => entry.key === FOLLOW_UP_KEY);
        setDraft(rule?.value ?? '');
      } catch {
        if (!cancelled) setNotice(t('settings.loadFailed'));
      }
    })();
    void (async () => {
      try {
        const response = await fetch('/dsh-presentation-coach/refs');
        if (!response.ok) return;
        const body = (await response.json()) as { refs?: ReferenceFile[] };
        if (!cancelled) setRefs(Array.isArray(body.refs) ? body.refs : []);
      } catch {
        // Materials stay empty when the host has none yet.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, t]);

  React.useEffect(() => {
    if (!open || focus === null || focus === undefined) return undefined;
    setTab(focus.tab);
    // Scroll the definition this run-log event came from into view and mark it.
    const timer = window.setTimeout(() => {
      const element = document.getElementById(`dshtl-def-${focus.id}`);
      if (element === null) return;
      element.scrollIntoView({ block: 'center' });
      element.style.outline = '2px solid var(--dsw-alias-brand-primary)';
      element.style.outlineOffset = '2px';
      element.style.borderRadius = '6px';
    }, 120);
    return () => window.clearTimeout(timer);
  }, [open, focus]);

  const save = React.useCallback(async (): Promise<void> => {
    setSaving(true);
    setNotice(null);
    try {
      const response = await fetch('/dsh-presentation-coach/rules', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ values: [{ key: FOLLOW_UP_KEY, value: draft.trim() }] }),
      });
      if (!response.ok) throw new Error(String(response.status));
      const body = (await response.json()) as { rules?: RuleDefinition[] };
      if (Array.isArray(body.rules)) setDefinitions((current) => (current === null ? current : { ...current, rules: body.rules ?? [] }));
      setNotice(t('settings.saved'));
    } catch {
      setNotice(t('settings.saveFailed'));
    } finally {
      setSaving(false);
    }
  }, [draft, t]);

  const addReference = React.useCallback(
    async (file: File): Promise<void> => {
      try {
        const text = await file.text();
        const response = await fetch('/dsh-presentation-coach/refs', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: file.name, text }),
        });
        if (!response.ok) throw new Error(String(response.status));
        const body = (await response.json()) as { refs?: ReferenceFile[] };
        if (Array.isArray(body.refs)) setRefs(body.refs);
        const current = getStudyRefs();
        if (!current.includes(file.name)) setStudyRefs([...current, file.name]);
      } catch {
        setNotice(t('settings.saveFailed'));
      }
    },
    [t],
  );

  if (!open) return null;

  return (
    <div className="dshtl-modal" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div className="dshtl-modal-card" role="dialog" aria-modal="true" aria-label={t('settings.title')}>
        <header className="dshtl-modal-head">
          <span className="dshtl-modal-title">{t('settings.title')}</span>
          <button type="button" className="dshtl-dismiss" onClick={onClose} aria-label={t('settings.close')}>
            ×
          </button>
        </header>

        <div className="dshtl-modal-body">
          <nav className="dshtl-modal-side" aria-label={t('settings.title')}>
            {TABS.map((key) => (
              <button
                key={key}
                type="button"
                className={tab === key ? 'dshtl-modal-tab is-active' : 'dshtl-modal-tab'}
                aria-current={tab === key ? 'true' : undefined}
                onClick={() => setTab(key)}
              >
                {t(`settings.tab.${key}`)}
              </button>
            ))}
          </nav>

          <section className="dshtl-modal-scroll">
            {tab === 'rules' && (
              <>
                <h3 className="dshtl-section-title">{t('settings.conventions')}</h3>
                <pre className="dshtl-pre">{definitions?.conventions ?? t('settings.loading')}</pre>

                <h3 className="dshtl-section-title">{t('settings.rules')}</h3>
                <div className="dshtl-rows">
                  {(definitions?.rules ?? []).map((rule) => (
                    <div className="dshtl-row" key={rule.key}>
                      <span className="dshtl-row-label">{rule.label}</span>
                      <span className="dshtl-row-value">
                        {rule.key === FOLLOW_UP_KEY ? (
                          <input
                            className="dshtl-input"
                            value={draft}
                            onChange={(event) => setDraft(event.target.value)}
                            aria-label={rule.label}
                          />
                        ) : (
                          rule.value
                        )}
                        {rule.note !== undefined && <span className="dshtl-row-note">{rule.note}</span>}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="dshtl-modal-actions">
                  <button type="button" className="dshtl-btn dshtl-btn-primary" onClick={() => void save()} disabled={saving}>
                    {t('settings.save')}
                  </button>
                  {notice !== null && <span className="dshtl-notice">{notice}</span>}
                </div>
              </>
            )}

            {tab === 'hooks' && (
              <>
                <h3 className="dshtl-section-title">{t('settings.hooks')}</h3>
                <div className="dshtl-rows">
                  {(definitions?.hooks ?? []).map((hook) => (
                    <div className="dshtl-row" key={hook.id} id={`dshtl-def-${hook.id}`}>
                      <span className="dshtl-row-label">
                        {hook.label}
                        <code className="dshtl-code">{hook.id}</code>
                      </span>
                      <span className="dshtl-row-value">
                        {hook.when}
                        <span className="dshtl-row-note">{hook.effect}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}

            {tab === 'citations' && (
              <>
                <h3 className="dshtl-section-title">{t('settings.citations')}</h3>
                <div className="dshtl-rows">
                  {(definitions?.citations ?? []).map((citation) => (
                    <div className="dshtl-row" key={citation.id}>
                      <span className="dshtl-row-label">{citation.label}</span>
                      <span className="dshtl-row-value">
                        {citation.rule}
                        <span className="dshtl-row-note">
                          {t('settings.onFail')}：{citation.onFail}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}

            {tab === 'materials' && (
              <>
                <h3 className="dshtl-section-title">{t('settings.materials')}</h3>
                <div className="dshtl-modal-actions">
                  <button type="button" className="dshtl-btn" onClick={() => fileRef.current?.click()}>
                    {t('settings.addReference')}
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".md,text/markdown"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.item(0) ?? undefined;
                      event.target.value = '';
                      if (file !== undefined) void addReference(file);
                    }}
                  />
                </div>
                {refs.length === 0 ? (
                  <p className="dshtl-modal-empty">{t('settings.noReferences')}</p>
                ) : (
                  <div className="dshtl-rows">
                    {refs.map((ref) => (
                      <label className="dshtl-row dshtl-row-check" key={ref.name}>
                        <input
                          type="checkbox"
                          checked={selected.includes(ref.name)}
                          onChange={(event) => {
                            const next = event.target.checked
                              ? [...selected, ref.name]
                              : selected.filter((name) => name !== ref.name);
                            // The selected references are what this session's
                            // study request will read.
                            setStudyRefs(next);
                          }}
                        />
                        <span className="dshtl-row-label">{ref.title}</span>
                        <span className="dshtl-row-value dshtl-row-path">{ref.name}</span>
                      </label>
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
