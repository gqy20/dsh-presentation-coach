import * as React from 'react';
import type { Translate } from '../i18n';
import {
  dismissError,
  getDeckState,
  openDeckFile,
  setSlideIndex,
  stepSlide,
  subscribeDeckState,
} from '../state';
import { SettingsDialog } from '../components/SettingsDialog';
import type { SettingsFocus } from '../components/SettingsDialog';
import { SessionsDialog } from '../components/SessionsDialog';
import { LiveBar, LiveRail } from '../components/LivePanel';
import { NotesPane } from '../components/NotesPane';
import { PanelIcon } from '../components/PanelIcon';
import { SlideCanvas } from '../components/SlideCanvas';
import { detachSession, setDeckSlides, setLivePage, setPageContext, setReportDeck, setStudyRefs } from '../live';
import { slideImageUrl } from '../render';
import { STYLES } from '../styles';

export interface DeckPanelProps {
  readonly t: Translate;
}

export function DeckPanel({ t }: DeckPanelProps): React.ReactElement {
  const state = React.useSyncExternalStore(subscribeDeckState, getDeckState, getDeckState);
  const fileInput = React.useRef<HTMLInputElement | null>(null);
  const stage = React.useRef<HTMLDivElement | null>(null);
  const [measured, setMeasured] = React.useState({ width: 0, height: 0 });
  const [dragging, setDragging] = React.useState(false);
  const [pageDraft, setPageDraft] = React.useState('1');
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [settingsFocus, setSettingsFocus] = React.useState<SettingsFocus | null>(null);
  const [recordsOpen, setRecordsOpen] = React.useState(false);

  const deck = state.deck;
  const total = deck === null ? 0 : deck.slides.length;
  const index = Math.min(state.index, Math.max(0, total - 1));
  const slide = deck === null ? undefined : deck.slides[index];
  const loading = state.status === 'loading';

  React.useLayoutEffect(() => {
    const node = stage.current;
    if (node === null) return undefined;
    const update = (): void => setMeasured({ width: node.clientWidth, height: node.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [deck]);

  React.useEffect(() => {
    setPageDraft(String(index + 1));
  }, [index]);

  React.useEffect(() => {
    setLivePage(index + 1);
  }, [index]);

  React.useEffect(() => {
    const pageText = (slide: (typeof deck extends null ? never : NonNullable<typeof deck>['slides'][number]) | undefined): string => {
      if (slide === undefined) return '';
      return slide.shapes
        .filter((shape) => shape.kind === 'text')
        .map((shape) =>
          shape.paragraphs.map((paragraph) => paragraph.runs.map((run) => run.text).join('')).join(' '),
        )
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    };

    // Detach the previous session before anything else: a model answer that
    // arrives later must not page into this new deck.
    detachSession();
    setDeckSlides(
      deck === null
        ? []
        : deck.slides.map((slide) => ({
            page: slide.number,
            // Title carries the page's own text so a page without notes (for
            // example the second deck's page 6) still reaches the model.
            title: [slide.title, pageText(slide)].filter((part) => part.length > 0).join(' ').slice(0, 1200),
            notes: slide.notes.join('\n'),
          })),
    );
    // A new deck starts a new session: no reference carries over.
    setStudyRefs([]);
    setReportDeck(deck === null ? null : { fileName: deck.fileName, slides: deck.slides.length });
    setPageContext((page) => {
      const target = deck?.slides[page - 1];
      if (target === undefined) return undefined;
      return { title: target.title, notes: target.notes.join('\n') };
    });
  }, [deck]);

  React.useEffect(() => {
    if (deck === null) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
      }
      if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault();
        stepSlide(1);
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        stepSlide(-1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        setSlideIndex(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        setSlideIndex(Number.MAX_SAFE_INTEGER);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deck]);

  const choose = React.useCallback((): void => {
    fileInput.current?.click();
  }, []);

  const acceptFile = React.useCallback((file: File | undefined): void => {
    if (file === undefined) return;
    void openDeckFile(file);
  }, []);

  const commitPage = React.useCallback((): void => {
    const parsed = Number.parseInt(pageDraft, 10);
    if (Number.isFinite(parsed)) setSlideIndex(parsed - 1);
    setPageDraft(String(Math.min(Math.max(1, Number.isFinite(parsed) ? parsed : index + 1), Math.max(1, total))));
  }, [pageDraft, index, total]);

  const aspect = deck === null ? 9 / 16 : deck.slideHeightEmu / deck.slideWidthEmu;
  const availableWidth = Math.max(160, measured.width - 48);
  const availableHeight = Math.max(90, measured.height - 24);
  const slideWidth = Math.max(120, Math.min(availableWidth, availableHeight / aspect));
  const renderedDeckId =
    state.renderer === 'powerpoint' && state.render?.state === 'ready' ? state.render.deckId : null;

  const fileField = (
    <input
      ref={fileInput}
      type="file"
      accept=".pptx,.pptm,.ppsx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
      hidden
      onChange={(event) => {
        const file = event.target.files?.item(0) ?? undefined;
        event.target.value = '';
        acceptFile(file);
      }}
    />
  );

  return (
    <div
      className="dshtl-root"
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        acceptFile(event.dataTransfer.files.item(0) ?? undefined);
      }}
    >
      <style>{STYLES}</style>

      <header className="dshtl-header">
        <div className="dshtl-brand">
          <span className="dshtl-brand-icon">
            <PanelIcon size={18} />
          </span>
          <span className="dshtl-title">{t('app.title')}</span>
        </div>
        <span className="dshtl-header-spacer" />

        {deck !== null && (
          <>
            <span className="dshtl-file" title={deck.fileName}>
              <span className="dshtl-file-name">{deck.fileName}</span>
            </span>
            <button type="button" className="dshtl-btn" onClick={choose}>
              {t('action.replace')}
            </button>
          </>
        )}
        {deck === null && !loading && null}
        <button type="button" className="dshtl-btn dshtl-btn-ghost" onClick={() => setRecordsOpen(true)}>
          {t('records.title')}
        </button>
        <button type="button" className="dshtl-btn dshtl-btn-ghost" onClick={() => setSettingsOpen(true)}>
          {t('settings.open')}
        </button>
        {fileField}
      </header>

      {deck === null ? (
        <div className="dshtl-empty">
          <div className={dragging ? 'dshtl-drop is-active' : 'dshtl-drop'}>
            {loading ? (
              <span className="dshtl-empty-title">{t('loading')}</span>
            ) : (
              <>
                <button type="button" className="dshtl-btn dshtl-btn-primary dshtl-btn-lg" onClick={choose}>
                  {t('action.open')}
                </button>
                <p className="dshtl-empty-hint">{t('empty.hint')}</p>
                {state.error !== null && (
                  <p className="dshtl-empty-error" role="alert">
                    {t('error.title')}：{state.error}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="dshtl-body">
          <main className="dshtl-main">
            <div className="dshtl-stage" ref={stage}>
            {slide !== undefined && (
              <div className="dshtl-slidecard" style={{ width: slideWidth, height: slideWidth * aspect }}>
                {renderedDeckId === null ? (
                  <SlideCanvas deck={deck} slide={slide} width={slideWidth} />
                ) : (
                  <img
                    className="dshtl-slide-render"
                    src={slideImageUrl(renderedDeckId, slide.number)}
                    alt={slide.title.length > 0 ? `第 ${slide.number} 页：${slide.title}` : `第 ${slide.number} 页`}
                    draggable={false}
                  />
                )}
              </div>
            )}
          </div>

          <div className="dshtl-pager">
            <button
              type="button"
              className="dshtl-btn"
              onClick={() => stepSlide(-1)}
              disabled={index <= 0}
              aria-label={t('action.prev')}
              title={t('action.prev')}
            >
              ←
            </button>
            <div className="dshtl-pager-count">
              <input
                className="dshtl-page-input"
                aria-label={t('pager.label')}
                inputMode="numeric"
                value={pageDraft}
                onChange={(event) => setPageDraft(event.target.value.replace(/[^\d]/g, ''))}
                onBlur={commitPage}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    commitPage();
                  }
                }}
              />
              <span>{t('pager.total', { total })}</span>
            </div>
            <button
              type="button"
              className="dshtl-btn"
              onClick={() => stepSlide(1)}
              disabled={index >= total - 1}
              aria-label={t('action.next')}
              title={t('action.next')}
            >
              →
            </button>
          </div>

            <LiveBar
              t={t}
              page={index + 1}
              deckName={deck.fileName}
              slideCount={total}
              onJumpPage={(page) => setSlideIndex(page - 1)}
            />
            {slide !== undefined && <NotesPane slide={slide} t={t} />}
          </main>
          <LiveRail
            t={t}
            page={index + 1}
            deckName={deck.fileName}
            slideCount={total}
            onJumpPage={(page) => setSlideIndex(page - 1)}
            onLocateHook={(hook) => {
              // The run-log entry names the definition it came from.
              setSettingsFocus({ tab: 'hooks', id: hook });
              setSettingsOpen(true);
            }}
          />
        </div>
      )}

      {state.error !== null && deck !== null && (
        <div className="dshtl-toast" role="alert">
          <span>{state.error}</span>
          <button type="button" className="dshtl-toast-dismiss" aria-label={t('action.open')} onClick={() => dismissError()}>
            ×
          </button>
        </div>
      )}
      <SettingsDialog
        t={t}
        open={settingsOpen}
        focus={settingsFocus}
        onClose={() => {
          setSettingsOpen(false);
          setSettingsFocus(null);
        }}
      />
      <SessionsDialog t={t} open={recordsOpen} onClose={() => setRecordsOpen(false)} />
    </div>
  );
}
