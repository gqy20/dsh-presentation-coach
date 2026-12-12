/**
 * Visible UI text for the panel.
 *
 * Dictionaries are registered on the Client locale service (so the shell owns
 * language preference), and `createTranslate` falls back to the built-in table
 * when the service returns nothing for a key.
 *
 * Only speaker-facing words belong here: no build, parsing, or process wording.
 */

export const NS = 'dsh-presentation-coach';

export type Dictionary = Record<string, string>;
export type Translate = (key: string, params?: Record<string, string | number>) => string;

export const DICTIONARIES: Record<'zh' | 'en', Dictionary> = {
  zh: {
    'live.caption': '字幕',
    'live.captionEmpty': '等待发言',
    'rail.speech': '讲解',
    'rail.page': '第 {page} 页',
    'settings.tab.conventions': '项目约定',
    'records.retry': '重新读取',
    'records.loadError': '记录读取失败',
    'records.noContent': '这场没有留下讲解内容',
    'records.insufficient': '没有找到支持这条追问的引文',
    'records.playError': '录音无法播放',
    'records.unfinished': '保存时研读尚未完成',
    'records.sessions': '场次',
    'panel.label': '演讲搭子',
    'app.title': 'PPT 演讲搭子',
    'action.open': '打开课件',
    'action.replace': '换课件',
    'action.prev': '上一页',
    'action.next': '下一页',
    'empty.hint': '也可以把 PPTX 拖到这里',
    'loading': '正在打开课件…',
    'error.title': '这份课件打不开',
    'notes.title': '讲稿',
    'notes.empty': '本页无讲稿',
    'pager.label': '页码',
    'pager.total': '/ {total} 页',
    'live.choose': '选样音',
    'live.mic': '麦克风',
    'live.stop': '停止',
    'live.report': '存报告',
    'live.reported': '已存报告',
    'live.idle': '可以开始',
    'live.connecting': '连接中…',
    'live.recording': '录音中',
    'live.error': '出错',
    'live.page': '第',
    'rail.title': '现场',
    'rail.transcript': '原话',
    'rail.questions': '追问',
    'rail.study': '研读',
    'rail.follow': '跟随当前页',
    'rail.pinCurrent': '固定本页',
    'rail.pinned': '固定第 {page} 页',
    'rail.replay': '从这句开始回听',
    'rail.empty.transcript': '还没有原话',
    'rail.empty.questions': '暂无追问',
    'rail.empty.study': '暂无研读',
    'rail.study.running': '研读中…',
    'rail.study.failed': '研读未完成',
    'settings.open': '设置',
    'settings.title': '设置',
    'settings.close': '关闭',
    'settings.tab.rules': '规则',
    'settings.tab.hooks': '钩子',
    'settings.tab.citations': '引文',
    'settings.tab.materials': '材料',
    'settings.conventions': '项目约定',
    'settings.rules': '本场规则',
    'settings.hooks': '钩子',
    'settings.citations': '引文检查',
    'settings.materials': '参考文献',
    'settings.onFail': '不通过时',
    'settings.save': '保存规则',
    'settings.saved': '已保存',
    'settings.saveFailed': '保存失败',
    'settings.loadFailed': '读取定义失败',
    'settings.loading': '读取中…',
    'settings.addReference': '导入 Markdown',
    'settings.noReferences': '还没有导入文献',
    'records.title': '记录',
    'records.empty': '还没有保存的记录',
    'records.pick': '选择左侧的一场记录',
    'records.summary': '这一场',
    'records.deck': '课件',
    'records.savedAt': '保存时间',
    'records.audio': '原音',
    'records.noAudio': '这场没有保存原音',
    'records.rules': '当时规则',
    'records.noRules': '没有规则快照',
  },
  en: {
    'live.caption': 'Captions',
    'live.captionEmpty': 'Waiting for speech',
    'rail.speech': 'Speech',
    'rail.page': 'Slide {page}',
    'settings.tab.conventions': 'Conventions',
    'records.retry': 'Reload',
    'records.loadError': 'Could not load this record',
    'records.noContent': 'No speech was recorded for this session',
    'records.insufficient': 'No supporting quotation was found',
    'records.playError': 'Could not play the recording',
    'records.unfinished': 'Study was unfinished when saved',
    'records.sessions': 'Sessions',
    'panel.label': 'Presentation coach',
    'app.title': 'PPT presentation coach',
    'action.open': 'Open deck',
    'action.replace': 'Swap deck',
    'action.prev': 'Previous slide',
    'action.next': 'Next slide',
    'empty.hint': 'You can also drop a PPTX here',
    'loading': 'Opening the deck…',
    'error.title': 'This deck could not be opened',
    'notes.title': 'Speaker notes',
    'notes.empty': 'No notes on this slide',
    'pager.label': 'Slide number',
    'pager.total': '/ {total}',
    'live.choose': 'Sample audio',
    'live.mic': 'Microphone',
    'live.stop': 'Stop',
    'live.report': 'Save report',
    'live.reported': 'Report saved',
    'live.idle': 'Ready',
    'live.connecting': 'Connecting…',
    'live.recording': 'Recording',
    'live.error': 'Error',
    'live.page': 'slide',
    'rail.title': 'Live',
    'rail.transcript': 'Verbatim',
    'rail.questions': 'Questions',
    'rail.study': 'Study',
    'rail.follow': 'Follow page',
    'rail.pinCurrent': 'Pin this page',
    'rail.pinned': 'Pinned {page}',
    'rail.replay': 'Replay from here',
    'rail.empty.transcript': 'No speech yet',
    'rail.empty.questions': 'No question yet',
    'rail.empty.study': 'No study yet',
    'rail.study.running': 'Studying…',
    'rail.study.failed': 'Study did not finish',
    'settings.open': 'Settings',
    'settings.title': 'Settings',
    'settings.close': 'Close',
    'settings.tab.rules': 'Rules',
    'settings.tab.hooks': 'Hooks',
    'settings.tab.citations': 'Citations',
    'settings.tab.materials': 'Materials',
    'settings.conventions': 'Project conventions',
    'settings.rules': 'This session’s rules',
    'settings.hooks': 'Hooks',
    'settings.citations': 'Citation checks',
    'settings.materials': 'References',
    'settings.onFail': 'On failure',
    'settings.save': 'Save rules',
    'settings.saved': 'Saved',
    'settings.saveFailed': 'Save failed',
    'settings.loadFailed': 'Could not read definitions',
    'settings.loading': 'Loading…',
    'settings.addReference': 'Import Markdown',
    'settings.noReferences': 'No reference imported yet',
    'records.title': 'Records',
    'records.empty': 'No saved record yet',
    'records.pick': 'Pick a record on the left',
    'records.summary': 'This session',
    'records.deck': 'Deck',
    'records.savedAt': 'Saved at',
    'records.audio': 'Audio',
    'records.noAudio': 'No audio saved for this session',
    'records.rules': 'Rules at the time',
    'records.noRules': 'No rule snapshot',
  },
};

export interface LocaleLike {
  getLocale?: () => unknown;
  bind?: (namespace: string) => (key: string, params?: Record<string, string | number>) => string;
  register?: (namespace: string, locale: string, dictionary: Dictionary) => unknown;
}

export function languageOf(snapshot: unknown): 'zh' | 'en' {
  let raw = '';
  if (typeof snapshot === 'string') {
    raw = snapshot;
  } else if (typeof snapshot === 'object' && snapshot !== null) {
    const record = snapshot as Record<string, unknown>;
    raw = String(record.id ?? record.locale ?? record.language ?? '');
  }
  return raw.toLowerCase().startsWith('en') ? 'en' : 'zh';
}

function interpolate(template: string, params?: Record<string, string | number>): string {
  if (params === undefined) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

export function createTranslate(locale: LocaleLike | undefined): Translate {
  let bound: ((key: string, params?: Record<string, string | number>) => string) | undefined;
  if (locale !== undefined && typeof locale.bind === 'function') {
    try {
      const candidate = locale.bind(NS);
      if (typeof candidate === 'function') bound = candidate;
    } catch {
      bound = undefined;
    }
  }

  return (key, params) => {
    if (bound !== undefined) {
      try {
        const value = bound(key, params);
        if (typeof value === 'string' && value.length > 0 && value !== key) return value;
      } catch {
        // Fall through to the built-in dictionary.
      }
    }
    const language = languageOf(locale?.getLocale?.());
    const template = DICTIONARIES[language][key] ?? DICTIONARIES.zh[key] ?? key;
    return interpolate(template, params);
  };
}
