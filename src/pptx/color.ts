/**
 * Theme colour scheme and DrawingML colour resolution.
 *
 * Only what slide text, fills, and backgrounds use: `srgbClr`, `schemeClr`,
 * `sysClr`, `prstClr`, and `scrgbClr`. Colour transforms (`lumMod`, `tint`,
 * …) are ignored; the effect is a slightly flatter but faithful palette.
 */
import type { ZipArchive } from './zip';
import { attrOf, firstChild, parseXml } from './xml';

export interface ColorScheme {
  readonly colors: ReadonlyMap<string, string>;
}

const PRESET_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#00ff00',
  blue: '#0000ff',
  yellow: '#ffff00',
  cyan: '#00ffff',
  magenta: '#ff00ff',
  gray: '#808080',
  grey: '#808080',
  darkGray: '#a9a9a9',
  lightGray: '#d3d3d3',
  orange: '#ffa500',
  purple: '#800080',
  navy: '#000080',
  teal: '#008080',
  maroon: '#800000',
  silver: '#c0c0c0',
};

const FALLBACK_SCHEME: Record<string, string> = {
  dk1: '#000000',
  lt1: '#ffffff',
  dk2: '#44546a',
  lt2: '#e7e6e6',
  accent1: '#4472c4',
  accent2: '#ed7d31',
  accent3: '#a5a5a5',
  accent4: '#ffc000',
  accent5: '#5b9bd5',
  accent6: '#70ad47',
  hlink: '#0563c1',
  folHlink: '#954f72',
};

export const DEFAULT_SCHEME: ColorScheme = {
  colors: new Map(Object.entries(FALLBACK_SCHEME)),
};

function normalizeHex(value: string): string | undefined {
  const trimmed = value.trim();
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed.toLowerCase()}`;
  if (/^[0-9a-fA-F]{8}$/.test(trimmed)) return `#${trimmed.slice(2).toLowerCase()}`;
  return undefined;
}

export function resolveColorElement(element: Element | undefined, scheme: ColorScheme): string | undefined {
  if (element === undefined) return undefined;
  switch (element.localName) {
    case 'srgbClr': {
      const value = attrOf(element, 'val');
      return value === undefined ? undefined : normalizeHex(value);
    }
    case 'sysClr': {
      const value = attrOf(element, 'lastClr') ?? attrOf(element, 'val');
      return value === undefined ? undefined : normalizeHex(value) ?? (PRESET_COLORS[value] ?? undefined);
    }
    case 'prstClr': {
      const value = attrOf(element, 'val');
      return value === undefined ? undefined : PRESET_COLORS[value];
    }
    case 'schemeClr': {
      const value = attrOf(element, 'val');
      if (value === undefined) return undefined;
      const alias = value === 'tx1' ? 'dk1' : value === 'bg1' ? 'lt1' : value === 'tx2' ? 'dk2' : value === 'bg2' ? 'lt2' : value;
      return scheme.colors.get(alias) ?? PRESET_COLORS[alias];
    }
    case 'scrgbClr': {
      const channel = (name: string): number => {
        const value = Number(attrOf(element, name) ?? 0);
        return Number.isFinite(value) ? Math.max(0, Math.min(255, Math.round((value / 100000) * 255))) : 0;
      };
      const hex = (value: number): string => value.toString(16).padStart(2, '0');
      return `#${hex(channel('r'))}${hex(channel('g'))}${hex(channel('b'))}`;
    }
    default:
      return undefined;
  }
}

/** Resolve the colour of a `solidFill` owned directly by `host`. */
export function resolveFillColor(host: Element | undefined, scheme: ColorScheme): string | undefined {
  if (host === undefined) return undefined;
  const fill = firstChild(host, 'solidFill');
  if (fill === undefined) return undefined;
  const colorElement = fill.children.length > 0 ? fill.children[0] : undefined;
  return resolveColorElement(colorElement ?? undefined, scheme);
}

export async function readColorScheme(zip: ZipArchive, themePath: string | undefined): Promise<ColorScheme> {
  if (themePath === undefined || !zip.has(themePath)) return DEFAULT_SCHEME;
  let doc: XMLDocument;
  try {
    doc = parseXml(await zip.text(themePath));
  } catch {
    return DEFAULT_SCHEME;
  }
  const elements = firstChild(firstChild(doc.documentElement, 'themeElements'), 'clrScheme');
  if (elements === undefined) return DEFAULT_SCHEME;

  const colors = new Map<string, string>(Object.entries(FALLBACK_SCHEME));
  for (const slot of Array.from(elements.children)) {
    const value = resolveColorElement(slot.children[0] ?? undefined, DEFAULT_SCHEME);
    if (value !== undefined) colors.set(slot.localName, value);
  }
  return { colors };
}
