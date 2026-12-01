import { describe, expect, it, vi } from 'vitest';
import {
  collectionStorageKey, collectionResourcesMatchScope, decodeCollectionStore, encodeCollectionFile, parseCollectionFile,
  replaceCollection, removeCollection, commitCollectionStore, MAX_COLLECTION_JSON, MAX_COLLECTION_FILE_BYTES,
  type ResourceCollection,
} from './resourceCollections';

const overview = { configDir: '/fixture/config', source: '/fixture/skills', agentsSource: '/fixture/agents', isProjectMode: false };
const writing: ResourceCollection = { name: 'Writing', members: ['docs/report', 'shared/review'] };
const review: ResourceCollection = { name: 'Review', members: ['shared/review'] };

describe('collection scope', () => {
  it('separates projects, services, resource kinds and source directories', () => {
    const key = collectionStorageKey('https://fixture.example', overview, 'skill');
    expect(key).toBeTruthy();
    expect(collectionStorageKey('https://another.example', overview, 'skill')).not.toBe(key);
    expect(collectionStorageKey('https://fixture.example', overview, 'agent')).not.toBe(key);
    expect(collectionStorageKey('https://fixture.example', { ...overview, isProjectMode: true, projectRoot: '/fixture/project' }, 'skill')).not.toBe(key);
    expect(collectionStorageKey('https://fixture.example', { ...overview, source: '/fixture/other-skills' }, 'skill')).not.toBe(key);
  });

  it('refuses cached items from the previous source but accepts the matching logical path', () => {
    const item = { kind: 'skill' as const, relPath: 'nested/report', sourcePath: '/fixture/skills/nested/report' };
    expect(collectionResourcesMatchScope(overview, 'skill', [item])).toBe(true);
    expect(collectionResourcesMatchScope({ ...overview, source: '/fixture/new' }, 'skill', [item])).toBe(false);
    expect(collectionResourcesMatchScope({ ...overview, source: '/fixture/archive/../skills/' }, 'skill', [item])).toBe(true);
    expect(collectionResourcesMatchScope(overview, 'skill', [])).toBe(true);
    expect(collectionResourcesMatchScope({ ...overview, source: 'C:/fixture/skills' }, 'skill', [{ ...item, sourcePath: 'C:\\fixture\\skills\\nested\\report' }])).toBe(true);
  });

  it('does not permit an ambiguous or unconfirmed scope', () => {
    expect(collectionStorageKey('', undefined, 'skill')).toBeNull();
    expect(collectionStorageKey('', { ...overview, isProjectMode: true }, 'skill')).toBeNull();
    expect(collectionStorageKey('', { ...overview, agentsSource: undefined }, 'agent')).toBeNull();
  });
});

describe('collection storage and editing', () => {
  it('allows the same skill in more than one collection and preserves unrelated collections', () => {
    expect(replaceCollection([writing], null, review)).toEqual([writing, review]);
    expect(replaceCollection([writing, review], 'Writing', { name: 'Drafts', members: ['docs/report'] }))
      .toEqual([{ name: 'Drafts', members: ['docs/report'] }, review]);
    expect(removeCollection([writing, review], 'Writing')).toEqual([review]);
  });

  it('rejects duplicate names, invalid names, duplicate members, and an unknown original', () => {
    expect(replaceCollection([writing], null, { ...review, name: 'WRITING' })).toBeNull();
    expect(replaceCollection([writing], null, { ...review, name: '' })).toBeNull();
    expect(replaceCollection([writing], null, { ...review, members: ['x', 'x'] })).toBeNull();
    expect(replaceCollection([writing], 'Missing', review)).toBeNull();
    expect(removeCollection([writing], 'Missing')).toBeNull();
  });

  it('does not treat corrupt or unsupported data as an empty collection list', () => {
    expect(decodeCollectionStore(null)).toEqual([]);
    expect(decodeCollectionStore(undefined)).toBeNull();
    expect(decodeCollectionStore('broken json')).toBeNull();
    expect(decodeCollectionStore(JSON.stringify({ version: 2, collections: [writing] }))).toBeNull();
    expect(decodeCollectionStore(JSON.stringify({ version: 1, collections: [writing, { ...review, name: 'writing' }] }))).toBeNull();
  });

  it('persists a valid list and rejects a stale editor without overwriting newer data', () => {
    let raw: string | null = null;
    const storage = { getItem: vi.fn(() => raw), setItem: vi.fn((_key: string, value: string) => { raw = value; }) };
    expect(commitCollectionStore(storage, 'fixture', null, [writing])).toBe('saved');
    const first = raw;
    expect(decodeCollectionStore(raw)).toEqual([writing]);
    expect(commitCollectionStore(storage, 'fixture', first, [writing, review])).toBe('saved');
    expect(commitCollectionStore(storage, 'fixture', first, [])).toBe('stale');
    expect(decodeCollectionStore(raw)).toEqual([writing, review]);
    expect(storage.setItem).toHaveBeenCalledTimes(2);
  });

  it('refuses to overwrite corrupt data and reports failed writes', () => {
    const storage = { getItem: () => 'invalid', setItem: vi.fn() };
    expect(commitCollectionStore(storage, 'fixture', 'invalid', [writing])).toBe('invalid');
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(commitCollectionStore({ getItem: () => null, setItem: () => { throw new Error('quota'); } }, 'fixture', null, [writing])).toBe('unavailable');
  });
});

describe('portable collection files', () => {
  it('exports only the format, kind, name and relative member references', () => {
    const raw = encodeCollectionFile('skill', writing);
    expect(JSON.parse(raw)).toEqual({ format: 'skillshare-collection', version: 1, kind: 'skill', ...writing });
    expect(parseCollectionFile(raw, 'skill')).toEqual(writing);
    expect(parseCollectionFile(raw, 'agent')).toBeNull();
  });

  it('rejects arbitrary input, unsupported versions and invalid references', () => {
    const file = JSON.parse(encodeCollectionFile('skill', writing));
    expect(parseCollectionFile('not JSON', 'skill')).toBeNull();
    expect(parseCollectionFile(JSON.stringify({ ...file, version: 2 }), 'skill')).toBeNull();
    expect(parseCollectionFile(JSON.stringify({ ...file, members: ['/fixture/private'] }), 'skill')).toBeNull();
    expect(parseCollectionFile(JSON.stringify({ ...file, members: ['a', 'a'] }), 'skill')).toBeNull();
    for (const invalid of ['../outside', 'foo/../bar', 'https://example.com/repo', 'C:relative', 'foo//bar', 'foo/./bar']) {
      expect(parseCollectionFile(JSON.stringify({ ...file, members: [invalid] }), 'skill')).toBeNull();
    }
  });

  it('round-trips a saved multilingual collection near the storage limit', () => {
    const large = {
      name: 'Large collection',
      members: Array.from({ length: 5000 }, (_, i) => `${String(i).padStart(4, '0')}-${'界'.repeat(390)}`),
    };
    const stored = JSON.stringify({ version: 1, collections: [large] });
    expect(stored.length).toBeLessThan(MAX_COLLECTION_JSON);
    const exported = encodeCollectionFile('skill', large);
    expect(new TextEncoder().encode(exported).byteLength).toBeLessThanOrEqual(MAX_COLLECTION_FILE_BYTES);
    expect(parseCollectionFile(exported, 'skill')).toEqual(large);
  });

  it('keeps references not currently installed so they can be reviewed instead of silently dropped', () => {
    const draft = { name: 'Portable', members: ['missing/skill'] };
    expect(parseCollectionFile(encodeCollectionFile('skill', draft), 'skill')).toEqual(draft);
  });
});
