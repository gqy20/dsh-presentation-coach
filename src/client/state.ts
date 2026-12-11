/**
 * Panel state, kept outside React so switching main panels and coming back
 * restores the deck, the page, and the notes without re-reading the file.
 */
import type { DeckModel } from '../pptx/deck';
import { parseDeck } from '../pptx/deck';
import type { DeckRenderState } from './render';
import { requestDeckRender } from './render';

export interface DeckState {
  readonly status: 'idle' | 'loading' | 'ready' | 'error';
  readonly deck: DeckModel | null;
  readonly index: number;
  readonly fileName: string | null;
  readonly fileSize: number | null;
  readonly progress: string | null;
  readonly error: string | null;
  /** `powerpoint` once the Host has exported real page images for this deck. */
  readonly renderer: 'dom' | 'powerpoint';
  readonly render: DeckRenderState | null;
}

const INITIAL: DeckState = {
  status: 'idle',
  deck: null,
  index: 0,
  fileName: null,
  fileSize: null,
  progress: null,
  error: null,
  renderer: 'dom',
  render: null,
};

let state: DeckState = INITIAL;
const listeners = new Set<() => void>();

function commit(patch: Partial<DeckState>): void {
  state = { ...state, ...patch };
  for (const listener of [...listeners]) listener();
}

export function getDeckState(): DeckState {
  return state;
}

export function subscribeDeckState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function describeError(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) return error.message;
  if (typeof error === 'string' && error.length > 0) return error;
  return '未知错误';
}

function clampIndex(index: number, deck: DeckModel | null): number {
  if (deck === null || deck.slides.length === 0) return 0;
  return Math.min(Math.max(0, index), deck.slides.length - 1);
}

export function setSlideIndex(index: number): void {
  const next = clampIndex(index, state.deck);
  if (next === state.index) return;
  commit({ index: next });
}

export function stepSlide(delta: number): void {
  setSlideIndex(state.index + delta);
}

export async function openDeckFile(file: File): Promise<void> {
  const previous = state.deck;
  commit({
    status: 'loading',
    fileName: file.name,
    fileSize: file.size,
    progress: '读取文件…',
    error: null,
  });

  try {
    const buffer = await file.arrayBuffer();
    const deck = await parseDeck(buffer, {
      fileName: file.name,
      onProgress: (message) => {
        if (state.status === 'loading') commit({ progress: message });
      },
    });
    if (previous !== null) previous.dispose();
    commit({ status: 'ready', deck, index: 0, progress: null, error: null, renderer: 'dom', render: null });
    void attachRender(file, deck);
  } catch (error) {
    const message = describeError(error);
    if (previous !== null) {
      commit({ status: 'ready', deck: previous, index: clampIndex(state.index, previous), progress: null, error: message });
    } else {
      commit({ status: 'error', deck: null, index: 0, progress: null, error: message });
    }
  }
}

export function clearDeck(): void {
  if (state.deck !== null) state.deck.dispose();
  commit({ ...INITIAL });
}

/**
 * Ask the Host to export real PowerPoint page images for this deck.
 *
 * Runs after the panel is already usable, so a host without PowerPoint (or a
 * slow export) only delays the upgrade from drawn slides to real ones.
 */
async function attachRender(file: File, deck: DeckModel): Promise<void> {
  const result = await requestDeckRender(
    file,
    (next) => {
      if (state.deck !== deck) return;
      commit({ render: next });
    },
    () => state.deck === deck,
  );
  if (state.deck !== deck || result === null) return;
  commit({ render: result, renderer: result.state === 'ready' ? 'powerpoint' : 'dom' });
}

export function dismissError(): void {
  if (state.error === null) return;
  commit({ error: null });
}

export function isPresentationFile(file: File): boolean {
  const name = file.name.toLowerCase();
  return name.endsWith('.pptx') || name.endsWith('.pptm') || name.endsWith('.ppsx');
}
