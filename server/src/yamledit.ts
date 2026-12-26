import { isDeepStrictEqual } from 'node:util';
import { Document, isAlias, isMap, isScalar, isSeq, parseDocument, type YAMLMap } from 'yaml';
import { AppError } from './errors.ts';

export type Path = string[];

export function parseConfig(text: string): Document {
  const doc = parseDocument(text, { version: '1.1', merge: false });
  if (doc.errors.length) throw new AppError(422, 'bad_yaml', doc.errors[0]!.message);
  if (doc.contents !== null && !isMap(doc.contents)) {
    throw new AppError(422, 'bad_yaml', 'The configuration must be a set of "option: value" lines.');
  }
  return doc;
}

/**
 * Sets one value and leaves every part of the file that did not change as it
 * was, comments included. `undefined` removes the entry.
 */
export function setValue(text: string, path: Path, value: unknown): string {
  const doc = parseConfig(text);
  const pristine = parseConfig(text);
  if (doc.contents === null) doc.contents = doc.createNode({}) as unknown as typeof doc.contents;
  let parent = doc.contents as unknown as YAMLMap;
  for (const key of path.slice(0, -1)) {
    let next = parent.get(key, true) as unknown;
    if (isAlias(next)) throw aliasError();
    if (!isMap(next)) {
      if (value === undefined) return text;
      if (next !== undefined && !(isScalar(next) && next.value === null)) {
        throw new AppError(422, 'not_a_section', `"${key}" is not a section, so nothing can be set inside it.`);
      }
      next = doc.createNode({});
      put(doc, parent, key, next);
    }
    parent = next as YAMLMap;
  }
  const last = path.at(-1)!;
  if (value === undefined) {
    if (!parent.has(last)) return text;
    parent.delete(last);
  } else {
    put(doc, parent, last, merge(doc, parent.get(last, true), value));
  }
  return splice(text, pristine, doc, path, value === undefined) ?? doc.toString(FORMAT);
}

const FORMAT = { lineWidth: 0, flowCollectionPadding: false } as const;

/**
 * Rewrites only the lines of the entry at `path`, so the rest of the file stays
 * byte for byte the same. Gives up (undefined) whenever that is not clearly safe.
 */
function splice(text: string, before: Document, after: Document, path: Path, remove: boolean): string | undefined {
  const key = path.at(-1)!;
  const oldMap = path.length === 1 ? before.contents : before.getIn(path.slice(0, -1), true);
  const newMap = path.length === 1 ? after.contents : after.getIn(path.slice(0, -1), true);
  if (!isMap(oldMap) || !isMap(newMap) || oldMap.flow || oldMap.items.length === 0) return undefined;
  const isKey = (p: { key: unknown }) => isScalar(p.key) && String(p.key.value) === key;
  const startOf = (p: { key: unknown }) => (isScalar(p.key) ? p.key.range?.[0] : undefined);
  const first = startOf(oldMap.items[0]!);
  if (first === undefined) return undefined;
  const indent = text.slice(text.lastIndexOf('\n', first - 1) + 1, first);
  if (/[^ ]/.test(indent)) return undefined;

  const old = oldMap.items.find(isKey);
  const anchor = old ?? oldMap.items.at(-1)!;
  const end = (anchor.value as { range?: [number, number, number] } | null)?.range?.[2];
  if (end === undefined) return undefined;
  // Leave blank lines and comments that follow the entry where they are.
  const start = old ? startOf(old)! : end;
  let stop = start + text.slice(start, end).trimEnd().length;
  if (!old) stop = text.slice(0, end).trimEnd().length;

  let block = '';
  if (!remove) {
    const pair = newMap.items.find(isKey)!;
    const holder = new Document({}, { version: '1.1' });
    (holder.contents as unknown as YAMLMap).flow = false;
    (holder.contents as unknown as YAMLMap).add(holder.createPair(key, pair.value));
    block = holder.toString(FORMAT).trimEnd().replace(/\n(?=[^\n])/g, `\n${indent}`);
  }
  let result: string;
  if (old && remove) {
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = text.indexOf('\n', stop);
    result = text.slice(0, lineStart) + (lineEnd < 0 ? '' : text.slice(lineEnd + 1));
  } else {
    result = old ? text.slice(0, start) + block + text.slice(stop) : `${text.slice(0, stop)}\n${indent}${block}${text.slice(stop)}`;
  }
  try {
    return isDeepStrictEqual(parseConfig(result).toJS(), after.toJS()) ? result : undefined;
  } catch {
    return undefined;
  }
}

function put(doc: Document, map: YAMLMap, key: string, node: unknown): void {
  // `mod_x: {}` is a one-line map; open it up once it holds something.
  if (map.items.length === 0) map.flow = false;
  if (map.has(key)) map.set(key, node);
  else map.add(doc.createPair(key, node));
}

/** Returns the old node, updated in place where possible, holding the new value. */
function merge(doc: Document, old: unknown, value: unknown): unknown {
  if (old === undefined) return doc.createNode(value);
  if (isAlias(old)) {
    if (isDeepStrictEqual(old.toJS(doc), value)) return old;
    throw aliasError();
  }
  const node = old as { toJS(doc: Document): unknown };
  if (isDeepStrictEqual(node.toJS(doc), value)) return old;
  if (isMap(old) && value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const wanted = value as Record<string, unknown>;
    if (old.items.some((p) => isScalar(p.key) && p.key.value === '<<')) throw aliasError();
    for (const pair of [...old.items]) {
      const key = isScalar(pair.key) ? pair.key.value : pair.key;
      if (!(String(key) in wanted)) old.delete(key);
      else pair.value = merge(doc, pair.value ?? undefined, wanted[String(key)]) as typeof pair.value;
    }
    const present = new Set(old.items.map((p) => String(isScalar(p.key) ? p.key.value : p.key)));
    for (const [key, v] of Object.entries(wanted)) {
      if (!present.has(key)) put(doc, old, key, doc.createNode(v));
    }
    return old;
  }
  if (isSeq(old) && Array.isArray(value)) {
    const items = old.items as unknown[];
    if (items.length === 0) old.flow = false;
    const pool = items.map((n) => ({ n, js: isAlias(n) || isScalar(n) || isMap(n) || isSeq(n) ? n.toJS(doc) : n, used: false }));
    // Unchanged items keep their node (and comments) wherever they moved to.
    const kept = value.map((v) => {
      const hit = pool.find((p) => !p.used && isDeepStrictEqual(p.js, v));
      if (hit) hit.used = true;
      return hit?.n;
    });
    old.items = value.map((v, i) => {
      if (kept[i] !== undefined) return kept[i];
      const same = value.length === pool.length ? pool[i] : undefined;
      if (same && !same.used) {
        same.used = true;
        return merge(doc, same.n, v);
      }
      return doc.createNode(v);
    }) as typeof old.items;
    return old;
  }
  if (isScalar(old) && (value === null || typeof value !== 'object')) {
    const fresh = doc.createNode(value) as { value: unknown };
    old.value = fresh.value;
    delete old.source;
    delete old.format;
    if (typeof value !== 'string') delete old.type;
    return old;
  }
  const fresh = doc.createNode(value) as { commentBefore?: string | null; comment?: string | null };
  const previous = old as typeof fresh;
  fresh.commentBefore = previous.commentBefore;
  return fresh;
}

const aliasError = () => new AppError(422, 'uses_alias', 'This part of the file uses YAML anchors or merges. Change it in the full configuration file instead.');
