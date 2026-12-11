import * as React from 'react';
import type { SlideModel } from '../../pptx/deck';
import type { Translate } from '../i18n';

export interface NotesPaneProps {
  readonly slide: SlideModel;
  readonly t: Translate;
}

interface NoteLineProps {
  readonly text: string;
}

/** Renders one notes line, keeping the author's heading and bullet intent. */
function NoteLine({ text }: NoteLineProps): React.ReactElement {
  const trimmed = text.trim();
  if (trimmed.length === 0) return <div className="dshtl-note-gap" aria-hidden="true" />;

  const heading = /^#{1,6}\s+/.test(trimmed);
  const bullet = /^[-*]\s+/.test(trimmed) && !heading;
  const body = heading ? trimmed.replace(/^#{1,6}\s+/, '') : bullet ? trimmed.replace(/^[-*]\s+/, '') : trimmed;

  const className = heading
    ? 'dshtl-note-line is-heading'
    : bullet
      ? 'dshtl-note-line is-bullet'
      : 'dshtl-note-line';

  return (
    <p className={className}>
      {body.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
        part.length > 4 && part.startsWith('**') && part.endsWith('**') ? (
          <strong key={index}>{part.slice(2, -2)}</strong>
        ) : (
          <React.Fragment key={index}>{part}</React.Fragment>
        ),
      )}
    </p>
  );
}

export function NotesPane({ slide, t }: NotesPaneProps): React.ReactElement {
  const lines = slide.notes;

  return (
    <section className="dshtl-notes" aria-label={t('notes.title')}>
      <div className="dshtl-notes-head">
        <span className="dshtl-notes-title">{t('notes.title')}</span>
      </div>
      <div className="dshtl-notes-body">
        {lines.length === 0 ? (
          <p className="dshtl-note-empty">{t('notes.empty')}</p>
        ) : (
          lines.map((line, index) => <NoteLine key={index} text={line} />)
        )}
      </div>
    </section>
  );
}
