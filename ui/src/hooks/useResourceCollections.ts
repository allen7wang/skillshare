import { useCallback, useMemo, useSyncExternalStore } from 'react';
import {
  commitCollectionStore, decodeCollectionStore,
  type CollectionSnapshot, type CollectionWriteResult, type ResourceCollection,
} from '../lib/resourceCollections';

const CHANGED = 'skillshare:resource-collections-changed';

export function useResourceCollections(key: string | null) {
  const getSnapshot = useCallback((): CollectionSnapshot => {
    if (!key) return null;
    try { return window.localStorage.getItem(key); } catch { return undefined; }
  }, [key]);
  const subscribe = useCallback((notify: () => void) => {
    const changed = (event: StorageEvent) => {
      if (event.key === key || event.key === null) notify();
    };
    window.addEventListener('storage', changed);
    window.addEventListener(CHANGED, notify);
    return () => {
      window.removeEventListener('storage', changed);
      window.removeEventListener(CHANGED, notify);
    };
  }, [key]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, () => null);
  const collections = useMemo(() => decodeCollectionStore(snapshot), [snapshot]);

  const save = useCallback((expected: CollectionSnapshot, next: ResourceCollection[]): CollectionWriteResult => {
    if (!key) return 'unavailable';
    try {
      const result = commitCollectionStore(window.localStorage, key, expected, next);
      // StorageEvent only fires in other documents, not in the one that wrote.
      if (result === 'saved') window.dispatchEvent(new Event(CHANGED));
      return result;
    } catch { return 'unavailable'; }
  }, [key]);

  return { snapshot, collections, save };
}
