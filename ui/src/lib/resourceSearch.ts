import type { Skill } from '../api/client';
import { globToRegex } from './glob';

/** Build the search predicate once for a trimmed resource-list query. */
export function createResourceSearchMatcher(query: string): (resource: Skill) => boolean {
  if (!query) return () => true;
  const re = globToRegex(query);
  const glob = /[*?]/.test(query);
  return (s) => re.test(s.name) || re.test(s.relPath) || re.test(s.flatName) ||
    (!glob && (re.test(s.source ?? '') || re.test(s.description ?? '')));
}
