/**
 * Small namespace-tolerant XML helpers over the browser `DOMParser`.
 *
 * OOXML documents carry several namespaces under short prefixes (`a:`, `p:`,
 * `r:`). Matching on `localName` keeps the reader independent of which prefix a
 * producer chose.
 */

export function parseXml(text: string): XMLDocument {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('XML 解析失败');
  }
  return doc;
}

export function childrenOf(parent: Element | XMLDocument | undefined, local: string): Element[] {
  if (parent === undefined) return [];
  const source = parent instanceof XMLDocument ? parent.documentElement : parent;
  if (source === undefined || source === null) return [];
  const out: Element[] = [];
  for (const child of Array.from(source.children)) {
    if (child.localName === local) out.push(child);
  }
  return out;
}

export function firstChild(parent: Element | XMLDocument | undefined, local: string): Element | undefined {
  if (parent === undefined) return undefined;
  const source = parent instanceof XMLDocument ? parent.documentElement : parent;
  if (source === undefined || source === null) return undefined;
  for (const child of Array.from(source.children)) {
    if (child.localName === local) return child;
  }
  return undefined;
}

export function attrOf(element: Element | undefined, local: string): string | undefined {
  if (element === undefined || element === null) return undefined;
  for (const attribute of Array.from(element.attributes)) {
    if (attribute.localName === local) return attribute.value;
  }
  return undefined;
}

/** OPC relationship namespace, the namespace of `r:id`, `r:embed`, and `r:link`. */
export const RELATIONSHIP_NAMESPACE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/**
 * Read a relationship attribute by namespace.
 *
 * `localName` alone is not enough: `<p:sldId id="256" r:id="rId2"/>` carries a
 * numeric plain `id` next to the namespaced `r:id`, and a producer may also put
 * other namespaced attributes on the same node. Matching the relationship
 * namespace keeps slide order tied to the real relationship.
 */
export function relationshipAttr(element: Element | undefined, local: string): string | undefined {
  if (element === undefined || element === null) return undefined;
  for (const attribute of Array.from(element.attributes)) {
    if (attribute.namespaceURI === RELATIONSHIP_NAMESPACE && attribute.localName === local) {
      return attribute.value;
    }
  }
  return undefined;
}

/** First descendant (inclusive) with the given local name. */
export function findDescendant(root: Element | undefined, local: string): Element | undefined {
  if (root === undefined) return undefined;
  if (root.localName === local) return root;
  for (const child of Array.from(root.children)) {
    const found = findDescendant(child, local);
    if (found !== undefined) return found;
  }
  return undefined;
}

export function collectDescendants(root: Element | undefined, local: string, out: Element[] = []): Element[] {
  if (root === undefined) return out;
  if (root.localName === local) out.push(root);
  for (const child of Array.from(root.children)) collectDescendants(child, local, out);
  return out;
}

export function textContentOf(element: Element | undefined): string {
  if (element === undefined) return '';
  return (element.textContent ?? '').trim();
}

/** Split an OPC part path into directory and file name. */
export function splitPartPath(path: string): { directory: string; name: string } {
  const cut = path.lastIndexOf('/');
  if (cut < 0) return { directory: '', name: path };
  return { directory: path.slice(0, cut), name: path.slice(cut + 1) };
}

/** Resolve an OPC relationship target against the part's directory. */
export function resolvePartPath(directory: string, target: string): string {
  if (target.startsWith('/')) return target.replace(/^\/+/, '');
  const segments = directory.length > 0 ? directory.split('/') : [];
  for (const segment of target.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') segments.pop();
    else segments.push(segment);
  }
  return segments.join('/');
}

export function relationshipPartPath(partPath: string): string {
  const { directory, name } = splitPartPath(partPath);
  return directory.length > 0 ? `${directory}/_rels/${name}.rels` : `_rels/${name}.rels`;
}
