import * as React from 'react';
import { DICTIONARIES, NS, createTranslate } from './i18n';
import type { LocaleLike, Translate } from './i18n';
import { PanelIcon } from './components/PanelIcon';
import { DeckPanel } from './pages/DeckPanel';

/** Sidebar entry id and the `main` slot key; they must be the same value. */
const PANEL_ID = 'dsh-presentation-coach';

interface SlotsService {
  inject(key: string, register: () => unknown): () => void;
  register(options: Record<string, unknown>, component: React.ComponentType<Record<string, unknown>>): unknown;
}

interface PluginContext {
  readonly slots: SlotsService;
  readonly locale: LocaleLike;
  effect?(execute: () => void | (() => void), label?: string): unknown;
}

/** Client services this plugin needs before it activates. */
export const inject = ['slots', 'locale'];

export function apply(ctx: PluginContext): void {
  const track = (execute: () => void | (() => void), label: string): void => {
    if (typeof ctx.effect === 'function') {
      ctx.effect(execute, label);
      return;
    }
    execute();
  };

  for (const language of ['zh', 'en'] as const) {
    track(() => {
      let dispose: unknown;
      try {
        dispose = ctx.locale?.register?.(NS, language, DICTIONARIES[language]);
      } catch {
        dispose = undefined;
      }
      return typeof dispose === 'function' ? (dispose as () => void) : undefined;
    }, `dsh-presentation-coach: ${language} dictionary`);
  }

  const t: Translate = createTranslate(ctx.locale);

  // Sidebar glyph: the built-in global panel list owns the row and click.
  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      {
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 40,
        locale: NS,
        label: () => t('panel.label'),
      },
      PanelIcon as unknown as React.ComponentType<Record<string, unknown>>,
    ),
  );

  // Main workspace: the same id selects this keyed `main` entry.
  ctx.slots.inject('main', () =>
    ctx.slots.register(
      {
        name: 'main',
        key: PANEL_ID,
        locale: NS,
        inject: () => ({ t }),
      },
      DeckPanel as unknown as React.ComponentType<Record<string, unknown>>,
    ),
  );
}
