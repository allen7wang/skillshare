import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Download, Upload } from 'lucide-react';
import type { Skill } from '../../api/client';
import { useT } from '../../i18n';
import {
  encodeCollectionFile, parseCollectionFile, MAX_COLLECTION_FILE_BYTES, MAX_COLLECTION_NAME,
  type ResourceCollection, type CollectionWriteResult,
} from '../../lib/resourceCollections';
import { createResourceSearchMatcher } from '../../lib/resourceSearch';
import { globToRegex } from '../../lib/glob';
import Button from '../Button';
import { Checkbox } from '../Checkbox';
import ConfirmDialog from '../ConfirmDialog';
import DialogShell from '../DialogShell';
import { Input } from '../Input';

type ErrorKey = Exclude<CollectionWriteResult, 'saved'> | 'importInvalid' | 'exportFailed';

const errorKeys: Record<ErrorKey, string> = {
  invalid: 'resources.collections.error.invalid',
  stale: 'resources.collections.error.stale',
  unavailable: 'resources.collections.error.unavailable',
  importInvalid: 'resources.collections.error.importInvalid',
  exportFailed: 'resources.collections.error.exportFailed',
};

interface Props {
  kind: Skill['kind'];
  collection: ResourceCollection | null;
  seed: string[];
  items: Skill[];
  onSave: (draft: ResourceCollection) => CollectionWriteResult;
  onDelete: () => CollectionWriteResult;
  onClose: () => void;
}

const STEP = 100;

function checkedPaths(paths: string[]): Map<string, boolean> {
  return new Map(paths.map((path) => [path, true]));
}

/** The dialog edits a draft; no resource operation is performed by importing or saving. */
export default function ResourceCollectionDialog({ kind, collection, seed, items, onSave, onDelete, onClose }: Props) {
  const t = useT();
  const [name, setName] = useState(collection?.name ?? '');
  // Keep unchecked paths in the draft so an uninstalled member can be reselected.
  const [selection, setSelection] = useState(() => checkedPaths(collection?.members ?? seed));
  const [search, setSearch] = useState('');
  const [onlySelected, setOnlySelected] = useState(false);
  const [limit, setLimit] = useState(STEP);
  const [error, setError] = useState<ErrorKey | null>(null);
  const [importing, setImporting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const installed = useMemo(() => new Set(items.map((s) => s.relPath)), [items]);
  const members = useMemo(() => [...selection.keys()].filter((path) => selection.get(path)), [selection]);
  const missingCount = members.filter((path) => !installed.has(path)).length;
  const sorted = useMemo(() => [...items].sort((a, b) => a.relPath.localeCompare(b.relPath)), [items]);
  const visible = useMemo(() => {
    const matches = createResourceSearchMatcher(search.trim());
    return sorted.filter((s) => (!onlySelected || selection.get(s.relPath)) && matches(s));
  }, [sorted, search, onlySelected, selection]);
  const missingVisible = useMemo(() => {
    const query = search.trim();
    const re = query ? globToRegex(query) : null;
    return [...selection.keys()].filter((path) => !installed.has(path) &&
      (!onlySelected || selection.get(path)) && (!re || re.test(path)));
  }, [selection, installed, search, onlySelected]);

  const toggle = (path: string, checked: boolean) => setSelection((prev) => new Map(prev).set(path, checked));
  const finish = (result: CollectionWriteResult) => {
    if (result === 'saved') onClose();
    else setError(result);
  };

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    setImporting(true);
    try {
      const draft = file.size <= MAX_COLLECTION_FILE_BYTES ? parseCollectionFile(await file.text(), kind) : null;
      if (!draft) { setError('importInvalid'); return; }
      setName(draft.name);
      setSelection(checkedPaths(draft.members));
      setSearch('');
      setOnlySelected(true);
      setLimit(STEP);
    } catch { setError('importInvalid'); }
    finally { setImporting(false); }
  };

  const exportFile = () => {
    if (!collection) return;
    try {
      const url = URL.createObjectURL(new Blob([encodeCollectionFile(kind, collection)], { type: 'application/json' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'skillshare-collection.json';
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setError('exportFailed'); }
  };

  const title = t(collection ? 'resources.collections.edit' : 'resources.collections.new');
  if (confirmDelete && collection) return (
    <ConfirmDialog
      open
      title={t('resources.collections.delete')}
      message={t('resources.collections.deleteConfirm', { name: collection.name })}
      variant="danger"
      confirmText={t('resources.collections.delete')}
      onCancel={() => setConfirmDelete(false)}
      onConfirm={() => { setConfirmDelete(false); finish(onDelete()); }}
    />
  );

  return (
    <DialogShell open onClose={onClose} maxWidth="2xl" padding="none" ariaLabel={title}>
      <form className="flex flex-col min-h-0" onSubmit={(event) => {
        event.preventDefault();
        if (!importing && name.trim()) finish(onSave({ name: name.trim(), members }));
      }}>
        <div className="dh">
          <h2 className="ss-h2">{title}</h2>
        </div>
        <div className="db overflow-y-auto flex flex-col gap-4">
          <p className="text-sm text-ink-2">{t('resources.collections.browserOnly')}</p>
          {!collection && (
            <div>
              <Button variant="secondary" size="sm" loading={importing} onClick={() => input.current?.click()}>
                <Upload size={15} /> {t('resources.collections.import')}
              </Button>
              <input ref={input} type="file" accept=".json,application/json" hidden onChange={importFile} />
              <p className="text-xs text-ink-3 mt-1">{t('resources.collections.importHelp')}</p>
            </div>
          )}
          <Input label={t('resources.collections.name')} required maxLength={MAX_COLLECTION_NAME} value={name} onChange={(event) => setName(event.target.value)} disabled={importing} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium">{t('resources.collections.selected', { count: members.length })}</span>
            {missingCount > 0 && <span className="text-sm text-warn">{t('resources.collections.missingCount', { count: missingCount })}</span>}
          </div>
          <Input value={search} onChange={(event) => { setSearch(event.target.value); setLimit(STEP); }} placeholder={t('resources.collections.search')} aria-label={t('resources.collections.search')} disabled={importing} />
          <Checkbox label={t('resources.collections.onlySelected')} checked={onlySelected} onChange={(checked) => { setOnlySelected(checked); setLimit(STEP); }} disabled={importing} />
          <div className="max-h-64 overflow-y-auto flex flex-col gap-2">
            {missingVisible.length > 0 && (
              <div className="font-medium text-xs text-warn">{t('resources.collections.missing')}</div>
            )}
            {missingVisible.slice(0, limit).map((path) => (
              <Checkbox key={path} label={path} checked={selection.get(path) ?? false} onChange={(checked) => toggle(path, checked)} disabled={importing} />
            ))}
            {visible.slice(0, Math.max(0, limit - missingVisible.length)).map((item) => (
              <Checkbox key={item.relPath} label={item.relPath} checked={selection.get(item.relPath) ?? false} onChange={(checked) => toggle(item.relPath, checked)} disabled={importing} />
            ))}
            {missingVisible.length + visible.length === 0 && <p className="text-sm text-ink-3">{t('resources.collections.empty')}</p>}
            {missingVisible.length + visible.length > limit && (
              <Button variant="ghost" size="sm" onClick={() => setLimit((n) => n + STEP)}>{t('resources.showMore')}</Button>
            )}
          </div>
          {error && <p className="ss-note bad" role="alert">{t(errorKeys[error])}</p>}
        </div>
        <div className="df flex-wrap">
          {collection && (
            <div className="flex gap-2 mr-auto flex-wrap">
              <Button variant="danger" size="sm" onClick={() => setConfirmDelete(true)}>{t('resources.collections.delete')}</Button>
              <Button variant="secondary" size="sm" onClick={exportFile}><Download size={15} /> {t('resources.collections.export')}</Button>
            </div>
          )}
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" disabled={!name.trim() || importing}>{t('common.save')}</Button>
        </div>
      </form>
    </DialogShell>
  );
}
