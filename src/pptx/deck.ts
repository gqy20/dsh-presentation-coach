import {readAnimations,type ImportedEffect} from './animations'
import {readChart,type ImportedChart} from './chart'
/**
 * PPTX → slide model.
 *
 * The reader keeps the parts a speaker companion needs: slide order, the shapes
 * with their box and text runs (so the slide can be drawn without PowerPoint),
 * embedded pictures as object URLs, and the speaker notes of every slide.
 */
import type { ColorScheme } from './color';
import { readColorScheme, resolveColorElement, resolveFillColor } from './color';
import type { ZipArchive } from './zip';
import { ZipArchive as Zip } from './zip';
import {
  childrenOf,
  attrOf,
  collectDescendants,
  findDescendant,
  firstChild,
  parseXml,
  relationshipAttr,
  relationshipPartPath,
  resolvePartPath,
  splitPartPath,
} from './xml';

export const EMU_PER_POINT = 12700;
const DEFAULT_TEXT_POINT_SIZE = 18;

export type TextAlign = 'left' | 'center' | 'right' | 'justify';
export type TextAnchor = 'top' | 'center' | 'bottom';

export interface TextRunModel {
  readonly text: string;
  readonly sizePt?: number;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly color?: string;
  readonly font?: string;
}

export interface TextParagraphModel {
  readonly sourceIndex?: number;
  readonly runs: readonly TextRunModel[];
  readonly align: TextAlign;
  readonly level: number;
  readonly bullet: boolean;
}

export interface TextShapeModel {
  readonly motionId?: string;
  readonly kind: 'text';
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly anchor: TextAnchor;
  readonly paragraphs: readonly TextParagraphModel[];
  readonly defaultSizePt: number;
  readonly chart?: ImportedChart;
  readonly rows?: string[][];
  readonly unavailable?: boolean;
}

export interface ImageShapeModel {
  readonly crop?: {left:number;top:number;width:number;height:number};
  readonly rotation?: number;
  readonly flipH?: boolean;
  readonly flipV?: boolean;
  readonly motionId?: string;
  readonly kind: 'image';
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly src: string;
  readonly alt: string;
}

export type ShapeModel = TextShapeModel | ImageShapeModel;

export interface SlideModel {
  readonly hidden?: boolean;
  readonly animations?: ImportedEffect[];
  readonly partialMotion?: boolean;
  readonly number: number;
  readonly title: string;
  readonly background: string;
  readonly shapes: readonly ShapeModel[];
  readonly notes: readonly string[];
}

export interface DeckModel {
  readonly fileName: string;
  readonly slideWidthEmu: number;
  readonly slideHeightEmu: number;
  readonly slides: readonly SlideModel[];
  readonly noteSlideCount: number;
  readonly imageCount: number;
  readonly parseMs: number;
  /** Theme `tx1` colour: the colour slide text uses when a run specifies none. */
  readonly defaultTextColor: string;
  dispose(): void;
}

interface Relationship {
  readonly type: string;
  readonly target: string;
}

interface Transform {
  readonly sx: number;
  readonly sy: number;
  readonly tx: number;
  readonly ty: number;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface ParseContext {
  readonly zip: ZipArchive;
  readonly scheme: ColorScheme;
  readonly slideWidth: number;
  readonly slideHeight: number;
  readonly mediaUrls: Map<string, string>;
  readonly objectUrls: string[];
  readonly rels: Map<string, Map<string, Relationship>>;
  /** Placeholder geometry of the slide being parsed, from its layout and master. */
  placeholders: PlaceholderLookup;
}

const IDENTITY: Transform = { sx: 1, sy: 1, tx: 0, ty: 0 };

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
};

const ALIGN_MAP: Record<string, TextAlign> = {
  l: 'left',
  ctr: 'center',
  r: 'right',
  just: 'justify',
  dist: 'justify',
  thaiDist: 'justify',
};

function finite(value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function applyTransform(box: Box, transform: Transform): Box {
  return {
    x: transform.tx + box.x * transform.sx,
    y: transform.ty + box.y * transform.sy,
    w: box.w * transform.sx,
    h: box.h * transform.sy,
  };
}

function readBox(container: Element | undefined): Box | undefined {
  if (container === undefined) return undefined;
  const off = firstChild(container, 'off');
  const ext = firstChild(container, 'ext');
  if (off === undefined || ext === undefined) return undefined;
  const w = finite(attrOf(ext, 'cx'), Number.NaN);
  const h = finite(attrOf(ext, 'cy'), Number.NaN);
  if (!Number.isFinite(w) || !Number.isFinite(h)) return undefined;
  return {
    x: finite(attrOf(off, 'x'), 0),
    y: finite(attrOf(off, 'y'), 0),
    w: Math.max(0, w),
    h: Math.max(0, h),
  };
}

function readTextStyle(container: Element | undefined, scheme: ColorScheme): TextRunModel {
  if (container === undefined) return { text: '' };
  const sizeRaw = attrOf(container, 'sz');
  const sizePt = sizeRaw === undefined ? undefined : Number(sizeRaw) / 100;
  const bold = attrOf(container, 'b') === '1';
  const italic = attrOf(container, 'i') === '1';
  const latin = firstChild(container, 'latin');
  const typeface = latin === undefined ? undefined : attrOf(latin, 'typeface');
  return {
    text: '',
    sizePt: sizePt !== undefined && Number.isFinite(sizePt) ? sizePt : undefined,
    bold: bold || undefined,
    italic: italic || undefined,
    color: resolveFillColor(container, scheme),
    font: typeface !== undefined && !typeface.startsWith('+') ? typeface : undefined,
  };
}

function readParagraph(
  paragraph: Element,
  bodyDefaults: TextRunModel,
  scheme: ColorScheme,
): TextParagraphModel {
  const properties = firstChild(paragraph, 'pPr');
  const level = properties === undefined ? 0 : Math.max(0, Math.trunc(finite(attrOf(properties, 'lvl'), 0)));
  const align = ALIGN_MAP[attrOf(properties ?? undefined, 'algn') ?? ''] ?? 'left';
  const levelDefaults = readTextStyle(
    properties === undefined ? undefined : firstChild(properties, 'defRPr'),
    scheme,
  );
  const bulleted =
    properties !== undefined &&
    (firstChild(properties, 'buChar') !== undefined || firstChild(properties, 'buAutoNum') !== undefined);
  const noBullet = properties !== undefined && firstChild(properties, 'buNone') !== undefined;
  const bullet = bulleted || (level > 0 && !noBullet);

  const runs: TextRunModel[] = [];
  for (const node of Array.from(paragraph.children)) {
    if (node.localName === 'r' || node.localName === 'field') {
      const runProperties = firstChild(node, 'rPr');
      const style = readTextStyle(runProperties, scheme);
      const text = collectDescendants(node, 't')
        .map((element) => element.textContent ?? '')
        .join('');
      if (text.length === 0) continue;
      runs.push({
        text,
        sizePt: style.sizePt ?? levelDefaults.sizePt ?? bodyDefaults.sizePt,
        bold: style.bold ?? levelDefaults.bold ?? bodyDefaults.bold,
        italic: style.italic ?? levelDefaults.italic ?? bodyDefaults.italic,
        color: style.color ?? levelDefaults.color ?? bodyDefaults.color,
        font: style.font ?? levelDefaults.font ?? bodyDefaults.font,
      });
    } else if (node.localName === 'br') {
      const style = readTextStyle(firstChild(node, 'rPr'), scheme);
      runs.push({
        text: '\n',
        sizePt: style.sizePt ?? levelDefaults.sizePt ?? bodyDefaults.sizePt,
        bold: style.bold ?? levelDefaults.bold ?? bodyDefaults.bold,
        italic: style.italic ?? levelDefaults.italic ?? bodyDefaults.italic,
        color: style.color ?? levelDefaults.color ?? bodyDefaults.color,
        font: style.font ?? levelDefaults.font ?? bodyDefaults.font,
      });
    }
  }

  return { runs, align, level, bullet };
}

function readBodyDefaults(body: Element | undefined, scheme: ColorScheme): TextRunModel {
  if (body === undefined) return { text: '', sizePt: DEFAULT_TEXT_POINT_SIZE };
  const listStyle = firstChild(body, 'lstStyle');
  const level1 = listStyle === undefined ? undefined : firstChild(listStyle, 'lvl1pPr');
  const def = level1 === undefined ? undefined : firstChild(level1, 'defRPr');
  const style = readTextStyle(def, scheme);
  return { ...style, sizePt: style.sizePt ?? DEFAULT_TEXT_POINT_SIZE };
}

function placeholderType(shape: Element): string | undefined {
  const nonVisual = firstChild(firstChild(shape, 'nvSpPr'), 'nvPr');
  const holder = nonVisual ?? firstChild(firstChild(shape, 'nvPicPr'), 'nvPr');
  if (holder === undefined) return undefined;
  const placeholder = firstChild(holder, 'ph');
  return placeholder === undefined ? undefined : attrOf(placeholder, 'type') ?? 'body';
}

function placeholderIndex(shape: Element): string | undefined {
  const nonVisual = firstChild(firstChild(shape, 'nvSpPr'), 'nvPr');
  const holder = nonVisual ?? firstChild(firstChild(shape, 'nvPicPr'), 'nvPr');
  if (holder === undefined) return undefined;
  const placeholder = firstChild(holder, 'ph');
  return placeholder === undefined ? undefined : attrOf(placeholder, 'idx');
}

/**
 * Placeholder geometry inherited from the slide layout or master.
 *
 * A slide may leave a placeholder without `<a:xfrm>` — the printed page number
 * is the common case — and inherits its box from the layout. Without this
 * lookup those shapes have no position at all.
 */
interface PlaceholderLookup {
  readonly byIndex: ReadonlyMap<string, Box>;
  readonly byType: ReadonlyMap<string, Box>;
}

const EMPTY_PLACEHOLDERS: PlaceholderLookup = { byIndex: new Map(), byType: new Map() };

function readPlaceholders(document: XMLDocument): PlaceholderLookup {
  const byIndex = new Map<string, Box>();
  const byType = new Map<string, Box>();
  const tree = firstChild(firstChild(document.documentElement, 'cSld'), 'spTree');
  if (tree === undefined) return EMPTY_PLACEHOLDERS;

  for (const shape of Array.from(tree.children)) {
    if (shape.localName !== 'sp' && shape.localName !== 'pic') continue;
    const type = placeholderType(shape);
    if (type === undefined) continue;
    const box = readBox(firstChild(firstChild(shape, 'spPr'), 'xfrm'));
    if (box === undefined) continue;
    const index = placeholderIndex(shape);
    if (index !== undefined) byIndex.set(index, box);
    byType.set(type, box);
  }
  return { byIndex, byType };
}

function mergeLookups(base: PlaceholderLookup, over: PlaceholderLookup): PlaceholderLookup {
  return {
    byIndex: new Map([...base.byIndex, ...over.byIndex]),
    byType: new Map([...base.byType, ...over.byType]),
  };
}

function inheritedBox(
  context: ParseContext,
  type: string | undefined,
  index: string | undefined,
): Box | undefined {
  const lookup = context.placeholders;
  if (index !== undefined) {
    const byIndex = lookup.byIndex.get(index);
    if (byIndex !== undefined) return byIndex;
  }
  return type === undefined ? undefined : lookup.byType.get(type);
}

function fallbackBox(context: ParseContext, type: string | undefined): Box {
  const { slideWidth: width, slideHeight: height } = context;
  switch (type) {
    case 'title':
    case 'ctrTitle':
      return { x: width * 0.05, y: height * 0.06, w: width * 0.9, h: height * 0.16 };
    case 'subTitle':
      return { x: width * 0.1, y: height * 0.44, w: width * 0.8, h: height * 0.18 };
    case 'sldNum':
      return { x: width * 0.85, y: height * 0.92, w: width * 0.12, h: height * 0.06 };
    case 'body':
    case 'obj':
      return { x: width * 0.06, y: height * 0.24, w: width * 0.88, h: height * 0.64 };
    default:
      return { x: width * 0.08, y: height * 0.3, w: width * 0.84, h: height * 0.4 };
  }
}

function readAnchor(body: Element | undefined): TextAnchor {
  const value = attrOf(body ?? undefined, 'anchor');
  if (value === 'ctr') return 'center';
  if (value === 'b') return 'bottom';
  return 'top';
}

function parseTextShape(shape: Element, context: ParseContext, transform: Transform): TextShapeModel | undefined {
  const body = firstChild(shape, 'txBody');
  if (body === undefined) return undefined;
  const paragraphs = Array.from(body.children)
    .filter((child) => child.localName === 'p')
    .map((paragraph,sourceIndex) => ({...readParagraph(paragraph, readBodyDefaults(body, context.scheme), context.scheme),sourceIndex}))
    .filter((paragraph) => paragraph.runs.length > 0);
  if (paragraphs.length === 0) return undefined;

  const raw =
    readBox(firstChild(firstChild(shape, 'spPr'), 'xfrm')) ??
    inheritedBox(context, placeholderType(shape), placeholderIndex(shape)) ??
    fallbackBox(context, placeholderType(shape));
  const box = applyTransform(raw, transform);
  const defaults = readBodyDefaults(body, context.scheme);

  return {
    kind: 'text',
    ...box,
    anchor: readAnchor(firstChild(body, 'bodyPr')),
    paragraphs,
    defaultSizePt: defaults.sizePt ?? DEFAULT_TEXT_POINT_SIZE,
  };
}

async function parsePicture(
  shape: Element,
  context: ParseContext,
  rels: Map<string, Relationship>,
  transform: Transform,
): Promise<ImageShapeModel | undefined> {
  const blip = findDescendant(shape, 'blip');
  const embed = relationshipAttr(blip, 'embed') ?? attrOf(blip, 'embed');
  if (embed === undefined) return undefined;
  const relationship = rels.get(embed);
  if (relationship === undefined) return undefined;
  const src = await mediaUrl(context, relationship.target);
  if (src === undefined) return undefined;

  const raw = readBox(firstChild(firstChild(shape, 'spPr'), 'xfrm'));
  if (raw === undefined) return undefined;
  const box = applyTransform(raw, transform);
  if (box.w <= 0 || box.h <= 0) return undefined;

  const nonVisual = firstChild(firstChild(shape, 'nvPicPr'), 'cNvPr');
  const rect=firstChild(firstChild(shape,'blipFill'),'srcRect')
  const fraction=(key:string)=>{
    const raw=attrOf(rect,key)
    return raw?.endsWith('%')?finite(raw.slice(0,-1),0)/100:finite(raw,0)/100000
  }
  const left=fraction('l'),top=fraction('t')
  const width=1-left-fraction('r'),height=1-top-fraction('b')
  const crop=rect&&width>=.00001&&height>=.00001?{left,top,width,height}:undefined
  const xf=firstChild(firstChild(shape,'spPr'),'xfrm')
  const flip=(key:string)=>['1','true','on'].includes(attrOf(xf,key)??'')
  return { kind: 'image', ...box, src,crop,rotation:finite(attrOf(xf,'rot'),0)/60000,flipH:flip('flipH'),flipV:flip('flipV'), alt: attrOf(nonVisual ?? undefined, 'descr') ?? attrOf(nonVisual ?? undefined, 'name') ?? '' };
}

async function parseGraphicFrame(frame:Element,context:ParseContext,transform:Transform,rels:Map<string,Relationship>):Promise<TextShapeModel>{
  const raw=readBox(firstChild(frame,'xfrm'))
  const base:TextShapeModel={kind:'text',...applyTransform(raw??{x:0,y:0,w:0,h:0},transform),anchor:'top',paragraphs:[],defaultSizePt:14}
  const unavailable={...base,unavailable:true}
  if(!raw||!raw.w||!raw.h)return unavailable
  const table=findDescendant(frame,'tbl')
  if(table){
    const rows=childrenOf(table,'tr').map(row=>childrenOf(row,'tc').map(cell=>
      childrenOf(firstChild(cell,'txBody'),'p').map(p=>collectDescendants(p,'t').map(t=>t.textContent).join('')).join('\n')))
    if(!rows.length||!rows[0].length)return unavailable
    return {...base,rows,paragraphs:rows.map(row=>paragraph(row.join(' ｜ ')))}
  }
  const id=relationshipAttr(findDescendant(frame,'chart'),'id')
  const rel=id&&rels.get(id)
  if(!rel||!rel.type.endsWith('/chart')||!context.zip.has(rel.target))return unavailable
  try{
    const chart=readChart(await context.zip.text(rel.target),context.scheme)
    if(!chart)return unavailable
    const lines=chart.labels.map((label,i)=>[label,...chart.series.map(s=>[s.name,String(s.values[i])].filter(Boolean).join(' '))].join(' ｜ '))
    return {...base,chart,paragraphs:[chart.name,...lines].filter(Boolean).map(paragraph)}
  }catch{return unavailable}
}

function paragraph(text:string):TextParagraphModel{
  return {runs:[{text}],align:'left',level:0,bullet:false}
}

async function parseShapeTree(
  tree: Element,
  context: ParseContext,
  rels: Map<string, Relationship>,
  transform: Transform,
): Promise<ShapeModel[]> {
  const shapes: ShapeModel[] = [];
  for (const node of Array.from(tree.children)) {
    const id=attrOf(findDescendant(node,'cNvPr'),'id')
    const motionId=id&&/^\d{1,10}$/.test(id)?'office-'+id:undefined
    switch (node.localName) {
      case 'sp': {
        const parsed = parseTextShape(node, context, transform);
        if (parsed !== undefined) shapes.push({...parsed,motionId});
        break;
      }
      case 'pic': {
        const parsed = await parsePicture(node, context, rels, transform);
        if (parsed !== undefined) shapes.push({...parsed,motionId});
        break;
      }
      case 'graphicFrame': {
        const parsed = await parseGraphicFrame(node, context, transform, rels);
        if (parsed !== undefined) shapes.push({...parsed,motionId});
        break;
      }
      case 'grpSp': {
        shapes.push(...(await parseShapeTree(node, context, rels, groupTransform(node, transform))));
        break;
      }
      default:
        break;
    }
  }
  return shapes;
}

function groupTransform(group: Element, parent: Transform): Transform {
  const properties = firstChild(group, 'grpSpPr');
  const xfrm = firstChild(properties, 'xfrm');
  if (xfrm === undefined) return parent;
  const off = firstChild(xfrm, 'off');
  const ext = firstChild(xfrm, 'ext');
  const childOff = firstChild(xfrm, 'chOff');
  const childExt = firstChild(xfrm, 'chExt');
  if (off === undefined || ext === undefined || childOff === undefined || childExt === undefined) return parent;

  const outerWidth = finite(attrOf(ext, 'cx'), 0);
  const outerHeight = finite(attrOf(ext, 'cy'), 0);
  const innerWidth = finite(attrOf(childExt, 'cx'), 0);
  const innerHeight = finite(attrOf(childExt, 'cy'), 0);
  if (outerWidth <= 0 || outerHeight <= 0 || innerWidth <= 0 || innerHeight <= 0) return parent;

  const sx = (outerWidth / innerWidth) * parent.sx;
  const sy = (outerHeight / innerHeight) * parent.sy;
  const tx = parent.tx + (finite(attrOf(off, 'x'), 0) - finite(attrOf(childOff, 'x'), 0) * (outerWidth / innerWidth)) * parent.sx;
  const ty = parent.ty + (finite(attrOf(off, 'y'), 0) - finite(attrOf(childOff, 'y'), 0) * (outerHeight / innerHeight)) * parent.sy;
  return { sx, sy, tx, ty };
}

async function readRels(zip: ZipArchive, partPath: string): Promise<Map<string, Relationship>> {
  const resolved = new Map<string, Relationship>();
  const relsPath = relationshipPartPath(partPath);
  if (!zip.has(relsPath)) return resolved;

  const doc = parseXml(await zip.text(relsPath));
  const directory = splitPartPath(partPath).directory;
  for (const node of Array.from(doc.documentElement.children)) {
    if (node.localName !== 'Relationship') continue;
    const id = attrOf(node, 'Id');
    const target = attrOf(node, 'Target');
    if (id === undefined || target === undefined) continue;
    if ((attrOf(node, 'TargetMode') ?? '').toLowerCase() === 'external') continue;
    resolved.set(id, {
      type: attrOf(node, 'Type') ?? '',
      target: resolvePartPath(directory, target),
    });
  }
  return resolved;
}

async function readRelationships(context: ParseContext, partPath: string): Promise<Map<string, Relationship>> {
  const cached = context.rels.get(partPath);
  if (cached !== undefined) return cached;
  const resolved = await readRels(context.zip, partPath);
  context.rels.set(partPath, resolved);
  return resolved;
}
async function mediaUrl(context: ParseContext, partPath: string): Promise<string | undefined> {
  const existing = context.mediaUrls.get(partPath);
  if (existing !== undefined) return existing;
  if (!context.zip.has(partPath)) return undefined;

  const name = splitPartPath(partPath).name.toLowerCase();
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '';
  const mime = IMAGE_MIME[extension];
  if (mime === undefined) return undefined;

  const bytes = await context.zip.read(partPath);
  const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: mime }));
  context.mediaUrls.set(partPath, url);
  context.objectUrls.push(url);
  return url;
}

function slideTitle(shapes: readonly ShapeModel[]): string {
  for (const shape of shapes) {
    if (shape.kind !== 'text') continue;
    const text = shape.paragraphs
      .map((paragraph) => paragraph.runs.map((run) => run.text).join(''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text.length > 0) return text.length > 72 ? `${text.slice(0, 72)}…` : text;
  }
  return '';
}

function slideBackground(slide: XMLDocument, context: ParseContext): string {
  const background = firstChild(firstChild(slide.documentElement, 'cSld'), 'bg');
  if (background === undefined) return '#ffffff';
  const properties = firstChild(background, 'bgPr');
  if (properties === undefined) return '#ffffff';
  const solid = firstChild(properties, 'solidFill');
  if (solid === undefined) return '#ffffff';
  const colorElement = solid.children[0];
  if (colorElement === undefined) return '#ffffff';
  return resolveColorElement(colorElement, context.scheme) ?? '#ffffff';
}

async function readNotes(context: ParseContext, rels: Map<string, Relationship>): Promise<string[]> {
  let target: string | undefined;
  for (const relationship of rels.values()) {
    if (relationship.type.endsWith('/notesSlide')) {
      target = relationship.target;
      break;
    }
  }
  if (target === undefined || !context.zip.has(target)) return [];

  const doc = parseXml(await context.zip.text(target));
  const tree = firstChild(firstChild(doc.documentElement, 'cSld'), 'spTree');
  if (tree === undefined) return [];

  let body: Element | undefined;
  for (const shape of Array.from(tree.children)) {
    if (shape.localName !== 'sp') continue;
    const nonVisual = firstChild(firstChild(shape, 'nvSpPr'), 'nvPr');
    const placeholder = firstChild(nonVisual ?? shape, 'ph');
    if (placeholder !== undefined && (attrOf(placeholder, 'type') ?? '') === 'body') {
      body = shape;
      break;
    }
  }

  const host = body ?? tree;
  const lines: string[] = [];
  for (const paragraph of collectDescendants(host, 'p')) {
    const text = collectDescendants(paragraph, 't')
      .map((element) => element.textContent ?? '')
      .join('')
      .replace(/\u000b/g, ' ')
      .replace(/\s+$/g, '');
    lines.push(text);
  }

  while (lines.length > 0 && lines[lines.length - 1].trim().length === 0) lines.pop();
  while (lines.length > 0 && lines[0].trim().length === 0) lines.shift();
  return lines;
}

export interface ParseDeckOptions {
  readonly fileName: string;
  readonly onProgress?: (message: string) => void;
}

export async function parseDeck(buffer: ArrayBuffer, options: ParseDeckOptions): Promise<DeckModel> {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const report = (message: string): void => options.onProgress?.(message);

  const zip = Zip.open(buffer);
  const presentationPath = 'ppt/presentation.xml';
  if (!zip.has(presentationPath)) throw new Error('这不是有效的 PPTX：缺少 ppt/presentation.xml');

  report('读取演示文稿结构…');
  const presentation = parseXml(await zip.text(presentationPath));
  const sizeNode = firstChild(presentation.documentElement, 'sldSz');
  const slideWidthEmu = Math.max(1, finite(attrOf(sizeNode, 'cx'), 9144000));
  const slideHeightEmu = Math.max(1, finite(attrOf(sizeNode, 'cy'), 5143500));

  const presentationRels = await readRels(zip, presentationPath);
  let themePath: string | undefined;
  for (const relationship of presentationRels.values()) {
    if (relationship.type.endsWith('/theme')) {
      themePath = relationship.target;
      break;
    }
  }
  if (themePath === undefined && zip.has('ppt/theme/theme1.xml')) themePath = 'ppt/theme/theme1.xml';
  const scheme = await readColorScheme(zip, themePath);

  const context: ParseContext = {
    zip,
    scheme,
    slideWidth: slideWidthEmu,
    slideHeight: slideHeightEmu,
    mediaUrls: new Map<string, string>(),
    objectUrls: [],
    rels: new Map<string, Map<string, Relationship>>(),
    placeholders: EMPTY_PLACEHOLDERS,
  };

  // Layout and master placeholder boxes, keyed by the layout part they belong
  // to; a slide inherits the box for any placeholder that carries no `xfrm`.
  const layoutPlaceholders = new Map<string, PlaceholderLookup>();
  const lookupForLayout = async (layoutPath: string): Promise<PlaceholderLookup> => {
    const cached = layoutPlaceholders.get(layoutPath);
    if (cached !== undefined) return cached;
    let lookup = EMPTY_PLACEHOLDERS;
    try {
      lookup = readPlaceholders(parseXml(await zip.text(layoutPath)));
      const layoutRels = await readRelationships(context, layoutPath);
      for (const relationship of layoutRels.values()) {
        if (!relationship.type.endsWith('/slideMaster') || !zip.has(relationship.target)) continue;
        const master = readPlaceholders(parseXml(await zip.text(relationship.target)));
        lookup = mergeLookups(master, lookup);
        break;
      }
    } catch {
      lookup = EMPTY_PLACEHOLDERS;
    }
    layoutPlaceholders.set(layoutPath, lookup);
    return lookup;
  };

  // Presentation order is the order of `p:sldId` under `p:sldIdLst`, and each
  // entry points at its part through the relationship namespace: a `sldId` also
  // carries a plain numeric `id` (256, 257, …), so the lookup must use `r:id`
  // rather than any attribute named `id`. A deck whose slides were reordered in
  // PowerPoint keeps part names out of order, so part-name sorting is only a
  // last resort.
  const idList = firstChild(presentation.documentElement, 'sldIdLst');
  const ids = idList === undefined ? [] : Array.from(idList.children).filter((node) => node.localName === 'sldId');
  const slidePaths: string[] = [];
  for (const idNode of ids) {
    const relationshipId = relationshipAttr(idNode, 'id');
    const relationship = relationshipId === undefined ? undefined : presentationRels.get(relationshipId);
    if (relationship !== undefined && zip.has(relationship.target)) slidePaths.push(relationship.target);
  }
  if (slidePaths.length === 0) {
    for (const path of zip.paths) {
      if (/^ppt\/slides\/slide\d+\.xml$/.test(path)) slidePaths.push(path);
    }
    slidePaths.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  }
  if (slidePaths.length === 0) throw new Error('这份 PPTX 中没有找到幻灯片');

  const slides: SlideModel[] = [];
  for (let index = 0; index < slidePaths.length; index += 1) {
    const path = slidePaths[index];
    report(`解析第 ${index + 1} / ${slidePaths.length} 页…`);
    const document = parseXml(await zip.text(path));
    const rels = await readRelationships(context, path);
    let placeholders = EMPTY_PLACEHOLDERS;
    for (const relationship of rels.values()) {
      if (!relationship.type.endsWith('/slideLayout') || !zip.has(relationship.target)) continue;
      placeholders = await lookupForLayout(relationship.target);
      break;
    }
    context.placeholders = placeholders;
    const tree = firstChild(firstChild(document.documentElement, 'cSld'), 'spTree');
    const shapes = tree === undefined ? [] : await parseShapeTree(tree, context, rels, IDENTITY);
    const notes = await readNotes(context, rels);
    slides.push({
      hidden:['0','false','off'].includes(attrOf(document.documentElement,'show')??''),
      ...readAnimations(document.documentElement,shapes),
      number: index + 1,
      title: slideTitle(shapes),
      background: slideBackground(document, context),
      shapes,
      notes,
    });
  }

  const finished = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let disposed = false;

  return {
    fileName: options.fileName,
    slideWidthEmu,
    slideHeightEmu,
    slides,
    noteSlideCount: slides.filter((slide) => slide.notes.length > 0).length,
    imageCount: context.objectUrls.length,
    parseMs: Math.round(finished - started),
    defaultTextColor: scheme.colors.get('dk1') ?? '#1f2328',
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const url of context.objectUrls) URL.revokeObjectURL(url);
      context.objectUrls.length = 0;
      context.mediaUrls.clear();
    },
  };
}
