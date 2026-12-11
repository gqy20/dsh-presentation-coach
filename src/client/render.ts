/**
 * Host-rendered slide images.
 *
 * The browser keeps its own drawing for the first paint and for hosts without
 * PowerPoint; when the Host route is available the deck is uploaded once and
 * every page is replaced by the real PowerPoint export.
 */

export interface DeckRenderState {
  readonly deckId: string;
  readonly state: 'rendering' | 'ready' | 'failed';
  readonly slideCount: number;
  readonly width: number;
  readonly height: number;
  readonly rendered: number;
  readonly error: string | null;
}

const BASE = '/dsh-presentation-coach';
const POLL_INTERVAL_MS = 450;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export function slideImageUrl(deckId: string, pageNumber: number): string {
  return `${BASE}/slide?deckId=${encodeURIComponent(deckId)}&index=${String(pageNumber)}`;
}

/**
 * Upload the deck for PowerPoint rendering and report progress until it settles.
 *
 * Resolves to `null` when the Host route is absent (another host, route not
 * mounted) or rejected; the caller keeps drawing slides itself.
 */
export async function requestDeckRender(
  file: File,
  onUpdate: (state: DeckRenderState) => void,
  isCurrent: () => boolean,
): Promise<DeckRenderState | null> {
  let deckId: string;
  try {
    const response = await fetch(`${BASE}/deck`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: file,
    });
    if (!response.ok) return null;
    const started = (await response.json()) as { deckId?: string };
    if (typeof started.deckId !== 'string' || started.deckId.length === 0) return null;
    deckId = started.deckId;
  } catch {
    return null;
  }

  const initial: DeckRenderState = {
    deckId,
    state: 'rendering',
    slideCount: 0,
    width: 0,
    height: 0,
    rendered: 0,
    error: null,
  };
  onUpdate(initial);

  for (;;) {
    await delay(POLL_INTERVAL_MS);
    if (!isCurrent()) return null;
    let state: DeckRenderState;
    try {
      const response = await fetch(`${BASE}/render?deckId=${encodeURIComponent(deckId)}`);
      if (!response.ok) return null;
      const body = (await response.json()) as Omit<DeckRenderState, 'deckId'>;
      state = { deckId, ...body };
    } catch {
      return null;
    }
    onUpdate(state);
    if (state.state !== 'rendering') return state;
  }
}
