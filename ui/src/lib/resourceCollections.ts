import type { Overview, Skill } from '../api/client';

/** A collection contains references to installed resources, never their contents. */
export interface ResourceCollection {
  name: string;
  members: string[];
}

type Kind = Skill['kind'];
type Scope = Pick<Overview, 'configDir' | 'source' | 'agentsSource' | 'projectRoot' | 'isProjectMode'>;
export type CollectionSnapshot = string | null | undefined;
export type CollectionWriteResult = 'saved' | 'stale' | 'invalid' | 'unavailable';

const STORAGE_VERSION = 1;
const FILE_FORMAT = 'skillshare-collection';
const MAX_COLLECTIONS = 100;
const MAX_MEMBERS = 5000;
export const MAX_COLLECTION_NAME = 80;
// Also bound imported files and localStorage parsing.
export const MAX_COLLECTION_JSON = 2_000_000;
// A saved compact store uses UTF-16 code units. Reserve pretty-print and
// envelope overhead, then allow the worst-case UTF-8 byte count of that file.
const MAX_COLLECTION_FILE_CHARS = MAX_COLLECTION_JSON + MAX_MEMBERS * 6 + 1024;
export const MAX_COLLECTION_FILE_BYTES = MAX_COLLECTION_FILE_CHARS * 3;

/** Never mix libraries from different services, project scopes, or source paths. */
export function collectionStorageKey(service: string, scope: Scope | undefined, kind: Kind): string | null {
  const source = kind === 'agent' ? scope?.agentsSource : scope?.source;
  if (!scope?.configDir || !source || (scope.isProjectMode && !scope.projectRoot)) return null;
  return 'skillshare:resource-collections:v1:' + JSON.stringify([
    service, scope.configDir, scope.isProjectMode ? scope.projectRoot : null, source, kind,
  ]);
}

function normalizedPath(value: string): string {
  const slash = value.replace(/\\/g, '/');
  const parts: string[] = [];
  for (const part of slash.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..' && parts.length && parts[parts.length - 1] !== '..') parts.pop();
    else parts.push(part);
  }
  return (slash.startsWith('/') ? '/' : '') + parts.join('/');
}

/** Refuse to bind a cached list from a different source to the current namespace. */
export function collectionResourcesMatchScope(scope: Scope | undefined, kind: Kind, resources: Pick<Skill, 'kind' | 'relPath' | 'sourcePath'>[]): boolean {
  const source = kind === 'agent' ? scope?.agentsSource : scope?.source;
  return !!source && resources.every((item) => item.kind !== kind ||
    (!!item.sourcePath && normalizedPath(item.sourcePath) === normalizedPath(source + '/' + item.relPath)));
}

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const hasControl = (value: string) => Array.from(value).some((char) => {
  const code = char.charCodeAt(0);
  return code < 32 || code === 127;
});
const validMember = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 1024 &&
  !hasControl(value) && !value.includes('\\') && !/^[a-z]:/i.test(value) &&
  value.split('/').every((part) => part !== '' && part !== '.' && part !== '..');

function parseCollection(value: unknown): ResourceCollection | null {
  if (!record(value)) return null;
  const { name, members } = value;
  if (typeof name !== 'string' || name !== name.trim() || !name || name.length > MAX_COLLECTION_NAME ||
      hasControl(name) || !Array.isArray(members) || members.length > MAX_MEMBERS ||
      !members.every(validMember) || new Set(members).size !== members.length) return null;
  return { name, members: [...members] };
}

function parseCollections(value: unknown): ResourceCollection[] | null {
  if (!Array.isArray(value) || value.length > MAX_COLLECTIONS) return null;
  const result: ResourceCollection[] = [];
  const names = new Set<string>();
  for (const entry of value) {
    const parsed = parseCollection(entry);
    if (!parsed || names.has(parsed.name.toLowerCase())) return null;
    names.add(parsed.name.toLowerCase());
    result.push(parsed);
  }
  return result;
}

function parseJSON(raw: string, limit = MAX_COLLECTION_JSON): unknown {
  if (raw.length > limit) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

/** Null means an empty, absent store; undefined or invalid JSON is not writable. */
export function decodeCollectionStore(raw: CollectionSnapshot): ResourceCollection[] | null {
  if (raw === null) return [];
  if (raw === undefined) return null;
  const doc = parseJSON(raw);
  return record(doc) && doc.version === STORAGE_VERSION ? parseCollections(doc.collections) : null;
}

/** Validate the complete next list, including duplicate (case-insensitive) names. */
export function replaceCollection(collections: ResourceCollection[], original: string | null, draft: ResourceCollection): ResourceCollection[] | null {
  if (original !== null && !collections.some((c) => c.name === original)) return null;
  const next = original === null
    ? [...collections, draft]
    : collections.map((c) => c.name === original ? draft : c);
  return parseCollections(next);
}

export function removeCollection(collections: ResourceCollection[], name: string): ResourceCollection[] | null {
  return collections.some((c) => c.name === name) ? collections.filter((c) => c.name !== name) : null;
}

/** A best-effort optimistic check prevents an already changed browser store from being overwritten. */
export function commitCollectionStore(
  storage: Pick<Storage, 'getItem' | 'setItem'>, key: string, expected: CollectionSnapshot, next: ResourceCollection[],
): CollectionWriteResult {
  if (expected === undefined) return 'unavailable';
  try {
    if (storage.getItem(key) !== expected) return 'stale';
    if (!decodeCollectionStore(expected)) return 'invalid';
    const parsed = parseCollections(next);
    if (!parsed) return 'invalid';
    const raw = JSON.stringify({ version: STORAGE_VERSION, collections: parsed });
    if (raw.length > MAX_COLLECTION_JSON) return 'invalid';
    storage.setItem(key, raw);
    return 'saved';
  } catch { return 'unavailable'; }
}

export function encodeCollectionFile(kind: Kind, collection: ResourceCollection): string {
  return JSON.stringify({
    format: FILE_FORMAT, version: STORAGE_VERSION, kind, name: collection.name, members: collection.members,
  }, null, 2) + '\n';
}

/** Imported data fills an editable draft; it is never committed or installed automatically. */
export function parseCollectionFile(raw: string, kind: Kind): ResourceCollection | null {
  const doc = parseJSON(raw, MAX_COLLECTION_FILE_CHARS);
  if (!record(doc) || doc.format !== FILE_FORMAT || doc.version !== STORAGE_VERSION || doc.kind !== kind) return null;
  const draft = parseCollection(doc);
  // A valid portable file must at least fit in an otherwise empty store.
  return draft && JSON.stringify({ version: STORAGE_VERSION, collections: [draft] }).length <= MAX_COLLECTION_JSON ? draft : null;
}
