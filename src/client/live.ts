/**
 * Live speech: capture, realtime captions, follow-up questions, replay.
 *
 * Audio never leaves the machine except as 16 kHz mono PCM sent to the Host,
 * which is the only component holding the Qwen credential. Model calls happen
 * after a sentence is final and never block capture.
 */

export interface Utterance {
  readonly id: string;
  readonly text: string;
  readonly page: number;
  readonly startMs: number;
  readonly endMs: number;
}

export interface QuestionRecord {
  readonly id: string;
  readonly page: number;
  readonly atMs: number;
  readonly text: string;
  readonly refs: readonly string[];
  readonly studyId: string | null;
  /** Exactly what was sent to the text model. */
  readonly injected: unknown;
  /** Prompt revision identifier. */
  readonly code: string;
}

export interface StudyRecord {
  readonly state: 'running' | 'ready' | 'failed';
  readonly points: readonly { text: string; source: string; quote?: string; page?: number | null }[];
  readonly insufficient?: boolean;
  readonly error: string | null;
}

export interface LogEntry {
  readonly at: number;
  readonly hook: string;
  readonly page: number | null;
  readonly startMs: number | null;
  readonly rules: Readonly<Record<string, string>>;
  readonly detail: unknown;
  readonly result: unknown;
}

export interface PageContext {
  readonly title: string;
  readonly notes: string;
}

export interface LiveState {
  readonly phase: 'idle' | 'starting' | 'live' | 'stopping' | 'error';
  readonly source: 'file' | 'mic' | null;
  readonly sourceName: string | null;
  readonly sessionId: string | null;
  readonly error: string | null;
  readonly partial: { text: string; page: number; startMs: number } | null;
  readonly utterances: readonly Utterance[];
  readonly questions: readonly QuestionRecord[];
  readonly studies: Readonly<Record<string, StudyRecord>>;
  readonly logs: readonly LogEntry[];
  readonly follow: boolean;
  readonly pinnedPage: number | null;
  readonly replayingId: string | null;
  readonly saving: boolean;
  readonly reportFile: string | null;
}

const BASE = '/dsh-presentation-coach';
const SAMPLE_RATE = 16000;

const INITIAL: LiveState = {
  phase: 'idle',
  source: null,
  sourceName: null,
  sessionId: null,
  error: null,
  partial: null,
  utterances: [],
  questions: [],
  studies: {},
  logs: [],
  follow: true,
  pinnedPage: null,
  replayingId: null,
  saving: false,
  reportFile: null,
};

let state: LiveState = INITIAL;
const listeners = new Set<() => void>();

function commit(patch: Partial<LiveState>): void {
  state = { ...state, ...patch };
  for (const listener of [...listeners]) listener();
}

/**
 * Append run-log entries produced by a request that finished after the event
 * stream closed. Entries are deduplicated by (time, hook, page).
 */
function mergeLogs(incoming: unknown, sessionId: string | null, atGeneration: number): void {
  if (!Array.isArray(incoming)) return;
  const entries = (incoming as LogEntry[]).filter(
    (candidate) => candidate !== null && typeof candidate === 'object' && typeof candidate.hook === 'string',
  );
  if (entries.length === 0) return;

  if (generation !== atGeneration) {
    // The panel moved on; this belongs to the detached session's record.
    pushLate(sessionId, (target) => {
      const seen = new Set(target.logs.map((entry) => `${entry.at}|${entry.hook}|${entry.page ?? ''}`));
      for (const entry of entries) {
        const key = `${entry.at}|${entry.hook}|${entry.page ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        target.logs.push(entry);
      }
    });
    return;
  }

  const seen = new Set(state.logs.map((entry) => `${entry.at}|${entry.hook}|${entry.page ?? ''}`));
  const added: LogEntry[] = [];
  for (const candidate of entries) {
    const key = `${candidate.at}|${candidate.hook}|${candidate.page ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    added.push(candidate);
  }
  if (added.length > 0) commit({ logs: [...state.logs, ...added] });
}

export function getLiveState(): LiveState {
  return state;
}

export function subscribeLive(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function describe(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : String(error);
}

/* ------------------------------------------------------------------ context */

let contextForPage: ((page: number) => PageContext | undefined) | undefined;
let deckSlidesCache: { page: number; title: string; notes: string }[] = [];

export function setPageContext(provider: (page: number) => PageContext | undefined): void {
  contextForPage = provider;
}

/** The whole deck, sent with every study request so the model sees all pages. */
export function setDeckSlides(next: { page: number; title: string; notes: string }[]): void {
  deckSlidesCache = next;
}

/** References the speaker ticked in Settings for this session. */
let studyRefs: string[] = [];
const refListeners = new Set<() => void>();

export function setStudyRefs(next: readonly string[]): void {
  const value = [...next];
  if (value.length === studyRefs.length && value.every((name, index) => name === studyRefs[index])) return;
  studyRefs = value;
  for (const listener of [...refListeners]) listener();
}

export function subscribeStudyRefs(listener: () => void): () => void {
  refListeners.add(listener);
  return () => {
    refListeners.delete(listener);
  };
}

export function getStudyRefs(): readonly string[] {
  return studyRefs;
}

/* ------------------------------------------------------------------ capture */

let page = 1;
let stream: MediaStream | null = null;
let audioContext: AudioContext | null = null;
let processor: ScriptProcessorNode | null = null;
let sourceNode: MediaStreamAudioSourceNode | null = null;

let fileAudio: HTMLAudioElement | null = null;
let fileUrl: string | null = null;
let sendTimer: number | null = null;
let sentSamples = 0;
let fileSamples: Int16Array | null = null;

let micChunks: Int16Array[] = [];
let micTotalSamples = 0;

let events: EventSource | null = null;
let lastAudioFile: string | null = null;
/** Stable recording id and the rules captured when the recording started. */
let currentSessionId: string | null = null;
let sessionRulesSnapshot: Record<string, string> | null = null;
let reportDeck: { fileName: string; slides: number } | null = null;
/** Bumped whenever a new recording starts so late callbacks cannot leak. */
let generation = 0;

/**
 * A recording that was detached by a deck switch. Late model results land here,
 * keyed by the session they belong to, and update that session's saved record
 * instead of the new one.
 */
interface DetachedSession {
  readonly sessionId: string;
  readonly rules: Record<string, string> | null;
  readonly deck: { fileName: string; slides: number } | null;
  readonly audioFile: string | null;
  readonly source: { kind: 'file' | 'mic' | null; name: string | null };
  utterances: Utterance[];
  questions: QuestionRecord[];
  studies: Record<string, StudyRecord>;
  logs: LogEntry[];
}

let detached: DetachedSession | null = null;

async function persistSnapshot(snapshot: DetachedSession): Promise<void> {
  try {
    await fetch(`${BASE}/report`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        createdAt: new Date().toISOString(),
        sessionId: snapshot.sessionId,
        deck: snapshot.deck,
        source: snapshot.source,
        audioFile: snapshot.audioFile,
        rules: snapshot.rules,
        logs: snapshot.logs,
        utterances: snapshot.utterances,
        questions: snapshot.questions,
        studies: snapshot.studies,
      }),
    });
  } catch {
    // The original record already holds everything up to the detach point.
  }
}

/**
 * Separate the recording in flight from the panel state. Called when the deck
 * changes, so an answer that arrives afterwards cannot page into a new deck.
 */
export function detachSession(): void {
  const sessionId = currentSessionId;
  generation += 1;
  currentSessionId = null;
  const snapshotRules = sessionRulesSnapshot;
  const snapshotDeck = reportDeck;
  const snapshotAudio = lastAudioFile;
  const snapshotSource = { kind: state.source, name: state.sourceName };
  // Grab the run log before the foreground reset below empties it.
  const snapshotLogs = [...state.logs];
  sessionRulesSnapshot = null;
  lastAudioFile = null;
  busyGeneration = generation;

  // Foreground state belongs to the next session: after the old snapshot is
  // archived, drop the merged log (and its dedupe base), the in-flight caption,
  // and the page pin/follow choice.
  commit({ logs: [], partial: null, follow: true, pinnedPage: null });

  if (sessionId === null) return;

  const snapshot: DetachedSession = {
    sessionId,
    rules: snapshotRules,
    deck: snapshotDeck,
    audioFile: snapshotAudio,
    source: snapshotSource,
    utterances: [...state.utterances],
    questions: [...state.questions],
    studies: { ...state.studies },
    logs: snapshotLogs,
  };
  detached = snapshot;
  void persistSnapshot(snapshot);
}

/** Apply a late result to the session that produced it, never to the new one. */
function pushLate(sessionId: string | null, mutate: (target: DetachedSession) => void): void {
  if (sessionId === null || detached === null || detached.sessionId !== sessionId) return;
  mutate(detached);
  void persistSnapshot(detached);
}

/** Generation the panel is currently bound to; callbacks compare against it. */
let busyGeneration = 0;

export function currentGeneration(): number {
  return generation;
}

export function setReportDeck(deck: { fileName: string; slides: number } | null): void {
  reportDeck = deck;
}


/** Keep the user's own audio bytes (MIME and extension) for history replay. */
async function uploadSourceAudio(sessionId: string, file: File): Promise<string | null> {
  try {
    const response = await fetch(
      `${BASE}/audio?session=${encodeURIComponent(sessionId)}&name=${encodeURIComponent(file.name)}`,
      {
        method: 'POST',
        headers: { 'content-type': file.type || 'application/octet-stream' },
        body: file,
      },
    );
    if (!response.ok) return null;
    const body = (await response.json()) as { audioFile?: string };
    return typeof body.audioFile === 'string' ? body.audioFile : null;
  } catch {
    return null;
  }
}
let replayAudio: HTMLAudioElement | null = null;
let replayUrl: string | null = null;
let asking = false;
let lastAskAt = 0;

function currentPage(): number {
  return state.pinnedPage ?? page;
}

export function setLivePage(next: number): void {
  page = next;
  if (state.follow) commit({ pinnedPage: null });
}

function resample(input: Float32Array, fromRate: number): Int16Array {
  if (fromRate === SAMPLE_RATE) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const value = Math.max(-1, Math.min(1, input[i]));
      out[i] = value < 0 ? value * 0x8000 : value * 0x7fff;
    }
    return out;
  }
  const ratio = fromRate / SAMPLE_RATE;
  const length = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(length);
  for (let i = 0; i < length; i += 1) {
    const at = i * ratio;
    const low = Math.floor(at);
    const frac = at - low;
    const a = input[low] ?? 0;
    const b = input[low + 1] ?? a;
    const value = Math.max(-1, Math.min(1, a + (b - a) * frac));
    out[i] = value < 0 ? value * 0x8000 : value * 0x7fff;
  }
  return out;
}

function rememberMic(chunk: Int16Array): void {
  if (chunk.length === 0) return;
  micChunks.push(chunk);
  micTotalSamples += chunk.length;
}

async function pushPcm(chunk: Int16Array): Promise<void> {
  if (state.sessionId === null || chunk.length === 0) return;
  const bytes = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength).slice();
  try {
    await fetch(
      `${BASE}/live/audio?session=${encodeURIComponent(state.sessionId)}&page=${String(currentPage())}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: bytes,
      },
    );
  } catch {
    // A dropped chunk is not fatal; the session keeps running.
  }
}

/* ------------------------------------------------------------------ session */

function openEvents(sessionId: string): void {
  events?.close();
  const source = new EventSource(`${BASE}/live/events?session=${encodeURIComponent(sessionId)}`);
  events = source;

  source.onmessage = (event) => {
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(event.data) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = typeof payload.type === 'string' ? payload.type : '';
    if (type === 'ready') {
      commit({ phase: 'live', error: null });
      return;
    }
    if (type === 'partial') {
      commit({
        partial: {
          text: String(payload.text ?? ''),
          page: Number(payload.page) || currentPage(),
          startMs: Number(payload.startMs) || 0,
        },
      });
      return;
    }
    if (type === 'final') {
      const text = String(payload.text ?? '').trim();
      if (text.length === 0) {
        commit({ partial: null });
        return;
      }
      const utterance: Utterance = {
        id: String(payload.itemId ?? `u-${Date.now()}`),
        text,
        page: Number(payload.page) || currentPage(),
        startMs: Number(payload.startMs) || 0,
        endMs: Number(payload.endMs) || 0,
      };
      commit({ partial: null, utterances: [...state.utterances, utterance] });
      void askFor(utterance);
      return;
    }
    if (type === 'drop') {
      commit({ partial: null });
      return;
    }
    if (type === 'log') {
      const entry = payload.entry as LogEntry | undefined;
      if (entry !== undefined && typeof entry.hook === 'string') {
        commit({ logs: [...state.logs, entry] });
      }
      return;
    }
    if (type === 'error') {
      commit({ error: String(payload.message ?? '语音服务出错') });
    }
  };
}

async function beginSession(source: 'file' | 'mic', name: string): Promise<string> {
  // Archive any session still held, then start the new one from empty state so
  // its UI and its archive carry only this recording's events.
  detachSession();
  commit({
    phase: 'starting',
    source,
    sourceName: name,
    error: null,
    utterances: [],
    questions: [],
    studies: {},
    logs: [],
    partial: null,
    follow: true,
    pinnedPage: null,
    replayingId: null,
    reportFile: null,
  });
  micChunks = [];
  micTotalSamples = 0;
  sentSamples = 0;
  fileSamples = null;

  const response = await fetch(`${BASE}/live/start`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ page: currentPage() }),
  });
  if (!response.ok) throw new Error(`无法开始（${String(response.status)}）`);
  const body = (await response.json()) as { sessionId?: string };
  if (typeof body.sessionId !== 'string') throw new Error('宿主没有返回会话标识');

  commit({ sessionId: body.sessionId });
  openEvents(body.sessionId);
  generation += 1;
  currentSessionId = body.sessionId;
  sessionRulesSnapshot = null;
  lastAudioFile = null;
  void (async () => {
    try {
      const response = await fetch('/dsh-presentation-coach/definitions');
      if (!response.ok) return;
      const body2 = (await response.json()) as { ruleSnapshot?: Record<string, string> };
      if (body2.ruleSnapshot !== undefined) sessionRulesSnapshot = body2.ruleSnapshot;
    } catch {
      // Saving later falls back to the host-side snapshot.
    }
  })();
  return body.sessionId;
}

export async function startFromFile(file: File): Promise<void> {
  try {
    const sessionId = await beginSession('file', file.name);
    // Store the user's own bytes first: history replay uses this file, while
    // the streamed 16 kHz PCM remains what the recogniser hears.
    const storedSource = await uploadSourceAudio(sessionId, file);
    if (storedSource !== null) lastAudioFile = storedSource;
    const buffer = await file.arrayBuffer();
    const context = new AudioContext();
    const decoded = await context.decodeAudioData(buffer.slice(0));
    const channel = decoded.getChannelData(0);
    const pcm = resample(channel, decoded.sampleRate);
    void context.close();

    fileSamples = pcm;
    fileUrl = URL.createObjectURL(file);
    const audio = new Audio(fileUrl);
    audio.preload = 'auto';
    fileAudio = audio;

    audio.onended = () => {
      void finishRecording();
    };
    await audio.play();

    sendTimer = window.setInterval(() => {
      if (fileAudio === null || fileSamples === null) return;
      const target = Math.min(
        fileSamples.length,
        Math.floor(fileAudio.currentTime * SAMPLE_RATE),
      );
      if (target <= sentSamples) return;
      const chunk = fileSamples.subarray(sentSamples, target);
      sentSamples = target;
      rememberMic(chunk);
      void pushPcm(chunk);
    }, 120);
  } catch (error) {
    commit({ phase: 'error', error: describe(error) });
  }
}

export async function startFromMic(): Promise<void> {
  try {
    await beginSession('mic', '麦克风');
    const media = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    stream = media;
    const context = new AudioContext({ sampleRate: SAMPLE_RATE });
    audioContext = context;
    const source = context.createMediaStreamSource(media);
    sourceNode = source;
    const node = context.createScriptProcessor(4096, 1, 1);
    processor = node;
    node.onaudioprocess = (event: AudioProcessingEvent) => {
      const channel = event.inputBuffer.getChannelData(0);
      const pcm = resample(channel, event.inputBuffer.sampleRate);
      rememberMic(pcm);
      void pushPcm(pcm);
    };
    source.connect(node);
    node.connect(context.destination);
  } catch (error) {
    commit({ phase: 'error', error: describe(error) });
  }
}

async function finishRecording(): Promise<void> {
  if (sendTimer !== null) {
    window.clearInterval(sendTimer);
    sendTimer = null;
  }
  if (fileAudio !== null && fileSamples !== null) {
    const target = fileSamples.length;
    if (target > sentSamples) {
      const chunk = fileSamples.subarray(sentSamples, target);
      sentSamples = target;
      rememberMic(chunk);
      void pushPcm(chunk);
    }
  }
  commit({ phase: 'stopping' });
  let audioFile: string | null = null;
  try {
    if (state.sessionId !== null) {
      const response = await fetch(`${BASE}/live/stop?session=${encodeURIComponent(state.sessionId)}`, { method: 'POST' });
      if (response.ok) {
        const body = (await response.json()) as {
          audioFile?: string | null;
          rules?: Record<string, string> | null;
        };
        audioFile = typeof body.audioFile === 'string' ? body.audioFile : null;
        if (body.rules !== null && body.rules !== undefined) sessionRulesSnapshot = body.rules;
      }
    }
  } catch {
    // The audio file is also kept locally.
  }
  // A sample file keeps the user's own bytes; the microphone keeps the streamed WAV.
  if (!(state.source === 'file' && lastAudioFile !== null)) lastAudioFile = audioFile;
  // Keep the event stream for a moment so the drained final sentence lands.
  await new Promise((resolve) => window.setTimeout(resolve, 400));
  events?.close();
  events = null;
  commit({ phase: 'idle', sessionId: null, partial: null });
  // A finished recording becomes a record immediately; later ask/study results
  // update the same record because the session id is stable.
  if (reportDeck !== null) void persistReport(reportDeck);
}

export async function stopLive(): Promise<void> {
  if (sendTimer !== null) {
    window.clearInterval(sendTimer);
    sendTimer = null;
  }
  fileAudio?.pause();
  fileAudio = null;
  processor?.disconnect();
  sourceNode?.disconnect();
  stream?.getTracks().forEach((track) => track.stop());
  void audioContext?.close();
  processor = null;
  sourceNode = null;
  stream = null;
  audioContext = null;
  await finishRecording();
}

/* ------------------------------------------------------------------ follow-up */

async function askFor(utterance: Utterance): Promise<void> {
  if (asking) return;
  if (Date.now() - lastAskAt < 1500) return;
  const context = contextForPage?.(utterance.page);
  if (context === undefined) return;

  asking = true;
  lastAskAt = Date.now();
  const atGeneration = generation;
  const atSession = currentSessionId;
  const transcript = state.utterances.slice(-40).map((line) => ({ page: line.page, text: line.text }));
  try {
    const response = await fetch(`${BASE}/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        page: utterance.page,
        pageTitle: context.title,
        notes: context.notes,
        transcript,
        deckSlides: deckSlidesCache,
        refs: studyRefs,
        sessionId: state.sessionId,
      }),
    });
    if (!response.ok) return;
    const body = (await response.json()) as {
      ask?: boolean;
      question?: string | null;
      studyId?: string | null;
      injected?: unknown;
      code?: string;
      logs?: unknown;
    };
    mergeLogs(body.logs, atSession, atGeneration);
    if (body.ask !== true || typeof body.question !== 'string') return;
    const record: QuestionRecord = {
      id: `q-${Date.now()}`,
      page: utterance.page,
      atMs: utterance.startMs,
      text: body.question,
      refs: state.utterances.slice(-6).map((line) => line.id),
      studyId: body.studyId ?? null,
      injected: body.injected ?? null,
      code: body.code ?? 'ask-v1',
    };
    if (generation !== atGeneration) {
      // The deck changed while the model was thinking: keep this question in the
      // detached session's record instead of paging it onto the new deck.
      pushLate(atSession, (target) => {
        target.questions.push(record);
        if (record.studyId !== null) {
          target.studies[record.studyId] = { state: 'running', points: [], error: null };
        }
      });
      return;
    }
    commit({ questions: [...state.questions, record] });
    if (record.studyId !== null) void pollStudy(record.studyId);
    // Later results update the same record instead of adding history.
    if (reportDeck !== null) void persistReport(reportDeck);
  } catch {
    // A missing question is allowed; nothing to show.
  } finally {
    asking = false;
  }
}

async function pollStudy(studyId: string): Promise<void> {
  const atGeneration = generation;
  const atSession = currentSessionId;
  commit({ studies: { ...state.studies, [studyId]: { state: 'running', points: [], error: null } } });
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await new Promise((resolve) => window.setTimeout(resolve, 900));
    try {
      const response = await fetch(`${BASE}/study?id=${encodeURIComponent(studyId)}`);
      if (!response.ok) continue;
      const body = (await response.json()) as {
        state?: string;
        points?: { text: string; source: string; quote?: string; page?: number | null }[];
        insufficient?: boolean;
        error?: string | null;
        logs?: unknown;
      };
      mergeLogs(body.logs, atSession, atGeneration);
      if (body.state === 'running') continue;
      commit({
        studies: {
          ...state.studies,
          [studyId]: {
            state: body.state === 'ready' ? 'ready' : 'failed',
            points: Array.isArray(body.points) ? body.points : [],
            insufficient: body.insufficient === true,
            error: body.error ?? null,
          },
        },
      });
      if (generation !== atGeneration) {
        pushLate(atSession, (target) => {
          target.studies[studyId] = {
            state: body.state === 'ready' ? 'ready' : 'failed',
            points: Array.isArray(body.points) ? body.points : [],
            insufficient: body.insufficient === true,
            error: body.error ?? null,
          };
        });
        return;
      }
      if (reportDeck !== null) void persistReport(reportDeck);
      return;
    } catch {
      // Retry until the attempt budget runs out.
    }
  }
}

/* ------------------------------------------------------------------ replay */

function wavFromPcm(chunks: Int16Array[]): Blob {
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const bytes = new Uint8Array(44 + total);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x52494646, false);
  view.setUint32(4, 36 + total, true);
  view.setUint32(8, 0x57415645, false);
  view.setUint32(12, 0x666d7420, false);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(36, 0x64617461, false);
  view.setUint32(40, total, true);
  let at = 44;
  for (const chunk of chunks) {
    bytes.set(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength), at);
    at += chunk.byteLength;
  }
  return new Blob([bytes as unknown as BlobPart], { type: 'audio/wav' });
}

function sliceMic(fromMs: number, toMs: number): Int16Array[] {
  const from = Math.max(0, Math.floor((fromMs / 1000) * SAMPLE_RATE));
  const to = Math.max(from, Math.floor((toMs / 1000) * SAMPLE_RATE));
  const out: Int16Array[] = [];
  let cursor = 0;
  for (const chunk of micChunks) {
    const start = cursor;
    const end = cursor + chunk.length;
    cursor = end;
    if (end <= from || start >= to) continue;
    const localFrom = Math.max(0, from - start);
    const localTo = Math.min(chunk.length, to - start);
    if (localTo > localFrom) out.push(chunk.subarray(localFrom, localTo));
  }
  return out;
}

export async function replayUtterance(id: string): Promise<void> {
  const utterance = state.utterances.find((line) => line.id === id);
  if (utterance === undefined) return;
  replayAudio?.pause();
  if (replayUrl !== null) URL.revokeObjectURL(replayUrl);
  replayUrl = null;

  if (state.source === 'file' && fileUrl !== null) {
    const audio = new Audio(fileUrl);
    audio.currentTime = Math.max(0, utterance.startMs / 1000);
    replayAudio = audio;
    commit({ replayingId: id });
    audio.onended = () => commit({ replayingId: null });
    await audio.play();
    return;
  }

  const chunks = sliceMic(utterance.startMs, Math.max(utterance.endMs + 250, utterance.startMs + 600));
  if (chunks.length === 0) return;
  replayUrl = URL.createObjectURL(wavFromPcm(chunks));
  const audio = new Audio(replayUrl);
  replayAudio = audio;
  commit({ replayingId: id });
  audio.onended = () => commit({ replayingId: null });
  await audio.play();
}

export function stopReplay(): void {
  replayAudio?.pause();
  replayAudio = null;
  commit({ replayingId: null });
}

/* ------------------------------------------------------------------ view state */

export function toggleFollow(): void {
  const follow = !state.follow;
  commit({ follow, pinnedPage: follow ? null : (state.pinnedPage ?? currentPage()) });
}

export function pinPage(next: number | null): void {
  commit({ pinnedPage: next, follow: next === null });
}

/* ------------------------------------------------------------------ report */

export interface ReportDeck {
  readonly fileName: string;
  readonly slides: number;
}

export async function persistReport(deck: ReportDeck): Promise<string | null> {
  const atGeneration = generation;
  commit({ saving: true });
  reportDeck = { fileName: deck.fileName, slides: deck.slides };
  try {
    const body = {
      version: 1,
      createdAt: new Date().toISOString(),
      sessionId: currentSessionId,
      deck,
      source: { kind: state.source, name: state.sourceName },
      audioFile: lastAudioFile,
      rules: sessionRulesSnapshot,
      // The merged, deduplicated run log with each event's original rule values.
      logs: state.logs,
      // Injected objects are what the text model received; code names the prompt revision.
      injected: [
        ...state.questions.map((question) => ({ kind: 'ask', questionId: question.id, code: question.code, injected: question.injected })),
      ],
      code: { ask: 'ask-v1', study: 'study-v1', realtime: 'qwen-audio-3.0-realtime-plus', text: 'qwen3.8-max' },
      // Run log stays separate from injected content.
      log: {
        errors: state.error === null ? [] : [state.error],
        utterances: state.utterances.length,
        questions: state.questions.length,
      },
      utterances: state.utterances,
      questions: state.questions,
      studies: state.studies,
    };
    const response = await fetch(`${BASE}/report`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`报告写入失败（${String(response.status)}）`);
    const result = (await response.json()) as { file?: string };
    if (generation !== atGeneration) return result.file ?? null;
    commit({ reportFile: result.file ?? null, saving: false });
    return result.file ?? null;
  } catch (error) {
    commit({ error: describe(error), saving: false });
    return null;
  }
}

export function clearLive(): void {
  stopReplay();
  events?.close();
  events = null;
  // Switching context invalidates late callbacks from the previous session.
  generation += 1;
  currentSessionId = null;
  sessionRulesSnapshot = null;
  commit({ ...INITIAL });
}
