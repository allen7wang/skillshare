import { describe, expect, it } from 'vitest';
import type { Skill } from '../api/client';
import { createResourceSearchMatcher } from './resourceSearch';

const resource = (extra: Partial<Skill> = {}): Skill => ({
  name: 'atlas',
  kind: 'skill',
  flatName: 'tools__atlas',
  relPath: 'tools/atlas',
  sourcePath: '',
  isInRepo: false,
  source: 'github.com/example/collection',
  description: 'Prepare PDF reports with C++ examples.',
  ...extra,
});

describe('createResourceSearchMatcher', () => {
  it('matches a description-only phrase case-insensitively for skills and agents', () => {
    const match = createResourceSearchMatcher('pdf REPORTS');
    expect(match(resource())).toBe(true);
    expect(match(resource({ kind: 'agent' }))).toBe(true);
    expect(match(resource({ description: 'Prepare slides' }))).toBe(false);
    expect(match(resource({ description: undefined }))).toBe(false);
  });

  it('treats punctuation in a plain description query literally', () => {
    const match = createResourceSearchMatcher('C++');
    expect(match(resource())).toBe(true);
    expect(match(resource({ description: 'C examples' }))).toBe(false);
  });

  it.each(['ATLAS', 'tools/atlas', 'tools__atlas', 'example/collection'])(
    'keeps matching existing searchable fields for %s',
    (query) => {
      expect(createResourceSearchMatcher(query)(resource({ description: undefined }))).toBe(true);
    },
  );

  it('preserves globs for names and paths only, not sources or descriptions', () => {
    expect(createResourceSearchMatcher('AT*')(resource())).toBe(true);
    expect(createResourceSearchMatcher('tools/?tlas')(resource())).toBe(true);
    expect(createResourceSearchMatcher('tools__*')(resource())).toBe(true);
    expect(createResourceSearchMatcher('*collection')(resource())).toBe(false);
    expect(createResourceSearchMatcher('*reports*')(resource())).toBe(false);
    expect(createResourceSearchMatcher('tlas*')(resource())).toBe(false);
  });

  it('matches every resource when the search is empty', () => {
    const match = createResourceSearchMatcher('');
    expect(match(resource())).toBe(true);
    expect(match(resource({ description: undefined, source: undefined }))).toBe(true);
  });
});
