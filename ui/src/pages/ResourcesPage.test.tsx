import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import type { Overview, Skill, SyncMatrixEntry } from '../api/client';
import { BASE } from '../api/http';
import { collectionStorageKey, decodeCollectionStore, encodeCollectionFile } from '../lib/resourceCollections';
import { I18nProvider } from '../i18n';
import { ToastProvider } from '../components/Toast';
import { byTargetOrProject, splitTargets, syncedByTarget } from '../lib/resourceGrouping';
import ResourcesPage from './ResourcesPage';

vi.mock('../context/AppContext', () => ({ useAppContext: () => ({ isProjectMode: false }) }));
vi.mock('../api/client', async (load) => {
  const actual = await load<typeof import('../api/client')>();
  // Anything the page asks for that a test does not set up answers with an empty object.
  const stubs: Record<string | symbol, unknown> = {};
  return { ...actual, api: new Proxy(stubs, { get: (t, k) => (t[k] ??= vi.fn().mockResolvedValue({})) }) };
});

const skill = (flatName: string): Skill => ({
  name: flatName, kind: 'skill', flatName, relPath: flatName, sourcePath: '', isInRepo: false,
});

const entry = (s: string, target: string, status: SyncMatrixEntry['status']): SyncMatrixEntry =>
  ({ skill: s, target, status, reason: '' });

describe('splitTargets', () => {
  it('groups project targets by project and keeps global tools apart', () => {
    expect(splitTargets(['blog@claude', 'claude', 'codex', 'myapp@claude', 'myapp@codex'])).toEqual({
      global: ['claude', 'codex'],
      projects: [['blog', ['claude']], ['myapp', ['claude', 'codex']]],
    });
  });
});

describe('byTargetOrProject', () => {
  it('merges a project\'s tools into one entry and keeps global targets apart', () => {
    const index = byTargetOrProject(new Map([
      ['claude', new Set(['a'])],
      ['blog@claude', new Set(['a'])],
      ['blog@codex', new Set(['b'])],
    ]));

    expect([...index].map(([k, v]) => [k, [...v]])).toEqual([['claude', ['a']], ['blog@', ['a', 'b']]]);
  });
});

describe('syncedByTarget', () => {
  it('indexes only entries that are synced and belong to the given items', () => {
    const index = syncedByTarget([skill('a'), skill('b')], [
      entry('a', 'claude', 'synced'),
      entry('b', 'claude', 'synced'),
      entry('a', 'cursor', 'not_included'),
      entry('gone', 'codex', 'synced'),
    ]);

    expect([...index.keys()]).toEqual(['claude']);
    expect([...index.get('claude')!]).toEqual(['a', 'b']);
  });
});

/* -- Tree view ----------------------------------- */

const at = (relPath: string, extra: Partial<Skill> = {}): Skill => ({
  name: relPath.split('/').pop()!, kind: 'skill', flatName: relPath.replace(/\//g, '__'), relPath, sourcePath: '',
  isInRepo: relPath.startsWith('_'), ...extra,
});

const SKILLS = [
  at('_repo/plugins/demo/skills/alpha'),
  at('_repo/plugins/demo/skills/beta'),
  at('_repo/skills/gamma'),
  at('local/one'),
  at('local/two', { disabled: true }),
];

function mount(kind: 'skill' | 'agent' = 'skill') {
  return render(
    <MemoryRouter initialEntries={[kind === 'skill' ? '/skills' : '/agents']}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <I18nProvider><ToastProvider><ResourcesPage kind={kind} /></ToastProvider></I18nProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** The tree row whose name reads `name` ("plugins/demo/skills" for a merged row). */
async function row(name: string) {
  await screen.findAllByRole('treeitem');
  const found = screen.getAllByRole('treeitem').find((el) => el.querySelector('.nm')?.textContent === name);
  if (!found) throw new Error(`no tree row ${name}`);
  return found;
}

describe('Skills tree view', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('skillshare:skills-view', 'tree');
    vi.clearAllMocks();
    vi.mocked(api.listSkills).mockResolvedValue({ resources: SKILLS } as Awaited<ReturnType<typeof api.listSkills>>);
    vi.mocked(api.diff).mockResolvedValue({ diffs: [] } as unknown as Awaited<ReturnType<typeof api.diff>>);
    vi.mocked(api.listTargets).mockResolvedValue({ targets: [], sourceSkillCount: 0 });
    vi.mocked(api.listTrash).mockResolvedValue({ items: [] } as unknown as Awaited<ReturnType<typeof api.listTrash>>);
    vi.mocked(api.getSyncMatrix).mockResolvedValue({ entries: [] } as unknown as Awaited<ReturnType<typeof api.getSyncMatrix>>);
    vi.mocked(api.batchToggleResources).mockResolvedValue({ results: [], summary: { updated: 1, unchanged: 0, failed: 0 } } as Awaited<ReturnType<typeof api.batchToggleResources>>);
    vi.mocked(api.batchSetTargets).mockResolvedValue({ updated: 2, skipped: 0, errors: [] });
    vi.mocked(api.availableTargets).mockResolvedValue({ targets: [{ name: 'claude', installed: true }] } as Awaited<ReturnType<typeof api.availableTargets>>);
  });

  it('turns every skill of a partly enabled folder on from its switch', async () => {
    mount();
    fireEvent.click(await row('local'));
    fireEvent.click(screen.getByRole('switch', { name: 'local' }));
    await waitFor(() => expect(api.batchToggleResources).toHaveBeenCalledWith(['local__one', 'local__two'], true, 'skill'));
  });

  it('turns every skill of a fully enabled folder off, without asking first', async () => {
    mount();
    fireEvent.click(await row('repo'));
    const sw = screen.getByRole('switch', { name: 'repo' });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(sw);
    await waitFor(() => expect(api.batchToggleResources).toHaveBeenCalledWith(
      ['_repo__plugins__demo__skills__alpha', '_repo__plugins__demo__skills__beta', '_repo__skills__gamma'], false, 'skill',
    ));
  });

  it('offers to move a plain folder whole, but not a tracked repo', async () => {
    mount();
    fireEvent.contextMenu(await row('local'));
    expect(await screen.findByRole('menuitem', { name: 'Move whole folder…' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.contextMenu(await row('repo'));
    expect(await screen.findByRole('menuitem', { name: 'Update repo' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Move whole folder…' })).toBeNull();
  });

  it('sets targets for a folder inside a tracked repo', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await row('plugins/demo/skills'));
    await user.click(screen.getByRole('button', { name: 'Set targets' }));
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'claude' }));
    await waitFor(() => expect(api.batchSetTargets).toHaveBeenCalledWith('_repo/plugins/demo/skills', 'claude'));
  });

});

describe('Move to folder', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(api.listSkills).mockResolvedValue({ resources: [at('local/one'), at('_repo/skills/gamma')] } as Awaited<ReturnType<typeof api.listSkills>>);
    vi.mocked(api.diff).mockResolvedValue({ diffs: [] } as unknown as Awaited<ReturnType<typeof api.diff>>);
    vi.mocked(api.listTargets).mockResolvedValue({ targets: [], sourceSkillCount: 0 });
    vi.mocked(api.getSyncMatrix).mockResolvedValue({ entries: [] } as unknown as Awaited<ReturnType<typeof api.getSyncMatrix>>);
  });

  it('opens from the selection bar with the skills that can move', async () => {
    mount();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'one' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'gamma' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move to folder…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Move to folder' });
    expect(within(dialog).getByText('one')).toBeInTheDocument();
    expect(within(dialog).queryByText('gamma')).toBeNull();
    expect(within(dialog).getByText(/1 selected items stay where they are/)).toBeInTheDocument();
  });

  it('stays disabled while only a tracked-repo skill is selected', async () => {
    mount();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'gamma' }));
    expect(screen.getByRole('button', { name: 'Move to folder…' })).toBeDisabled();
  });
});

describe('Uninstall a package', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(api.listSkills).mockResolvedValue({ resources: [at('pack'), at('pack/skills/child')] } as Awaited<ReturnType<typeof api.listSkills>>);
    vi.mocked(api.diff).mockResolvedValue({ diffs: [] } as unknown as Awaited<ReturnType<typeof api.diff>>);
    vi.mocked(api.listTargets).mockResolvedValue({ targets: [], sourceSkillCount: 0 });
    vi.mocked(api.getSyncMatrix).mockResolvedValue({ entries: [] } as unknown as Awaited<ReturnType<typeof api.getSyncMatrix>>);
    vi.mocked(api.batchUninstall).mockResolvedValue({ results: [], summary: { succeeded: 1, failed: 0 } });
  });

  it('sends only the package when its nested skill is selected too', async () => {
    mount();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Uninstall' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Uninstall' }));
    await waitFor(() => expect(api.batchUninstall).toHaveBeenCalledWith({ names: ['pack'], kind: 'skill', force: false }));
  });

  it('still sends the nested skills of a linked folder root, which only unlinks', async () => {
    const link = { linkName: 'team', linkTarget: '/elsewhere/team' };
    vi.mocked(api.listSkills).mockResolvedValue({ resources: [at('team', link), at('team/skills/child', link)] } as Awaited<ReturnType<typeof api.listSkills>>);
    mount();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Uninstall' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Uninstall' }));
    await waitFor(() => expect(api.batchUninstall).toHaveBeenCalledWith({ names: ['team', 'team__skills__child'], kind: 'skill', force: false }));
  });
});

/** Link folder sits in the menu beside Install. */
async function openLinkFolder() {
  fireEvent.click(await screen.findByRole('button', { name: 'More ways to add' }));
  fireEvent.mouseDown(await screen.findByRole('menuitem', { name: /^Link folder/ }));
}

describe('Link folder', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(api.listSkills).mockResolvedValue({ resources: [] });
    vi.mocked(api.getConfig).mockResolvedValue({ config: { FollowSourceLinks: false }, raw: '' });
    vi.mocked(api.createSourceLink).mockResolvedValue({ path: '/source/_team', target: '/work/team', kind: 'symlink', warning: '' });
  });

  it('posts the path, optional name and explicit enable flag and refreshes the list', async () => {
    mount();
    await openLinkFolder();
    fireEvent.change(screen.getByLabelText('Folder path'), { target: { value: '/work/team' } });
    fireEvent.change(screen.getByLabelText('Link name (optional)'), { target: { value: '_team' } });
    fireEvent.click(await screen.findByRole('checkbox', { name: /Enable follow_source_links/ }));
    const calls = vi.mocked(api.listSkills).mock.calls.length;
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Link folder' }));
    await waitFor(() => expect(api.createSourceLink).toHaveBeenCalledWith({ path: '/work/team', name: '_team', enable: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(vi.mocked(api.listSkills).mock.calls.length).toBeGreaterThan(calls);
  });

});

/* -- Folders ------------------------------------- */

describe('Unlink folder', () => {
  const LINKED = [
    at('team/plugins/skills/alpha', { isInRepo: false, linkName: 'team', linkTarget: '/work/team' }),
    at('plain/plugins/skills/beta', { isInRepo: false }),
  ];
  const linkedHeader = () => [...document.querySelectorAll<HTMLElement>('.ss-gh, .ss-gl')].find((g) => g.querySelector('b')?.textContent === 'team')!;
  const openUnlink = async () => {
    await screen.findByText('/work/team');
    const user = userEvent.setup();
    await user.click(within(linkedHeader()).getByRole('button', { name: 'Unlink' }));
    return screen.getByRole('dialog', { name: 'Unlink team?' });
  };

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(api.listSkills).mockResolvedValue({ resources: LINKED });
    vi.mocked(api.removeSourceLink).mockResolvedValue({ success: true, name: 'team' });
    vi.mocked(api.batchUninstall).mockResolvedValue({ results: [], summary: { succeeded: 1, failed: 0 } });
    vi.mocked(api.diff).mockResolvedValue({ diffs: [] } as unknown as Awaited<ReturnType<typeof api.diff>>);
    vi.mocked(api.listTargets).mockResolvedValue({ targets: [], sourceSkillCount: 0 });
    vi.mocked(api.listTrash).mockResolvedValue({ items: [] } as unknown as Awaited<ReturnType<typeof api.listTrash>>);
    vi.mocked(api.getSyncMatrix).mockResolvedValue({ entries: [] } as unknown as Awaited<ReturnType<typeof api.getSyncMatrix>>);
  });

  it.each(['list', 'cards', 'tree'])('unlinks an empty standalone link in %s view', async (view) => {
    localStorage.setItem('skillshare:skills-view', view);
    vi.mocked(api.listSkills).mockResolvedValue({ resources: [], sourceLinks: [{ name: 'team', target: '/work/team', available: true }] });
    mount();
    await screen.findByText('/work/team');
    const header = view === 'tree' ? await row('team') : linkedHeader();
    if (view === 'tree') fireEvent.click(header);
    expect(within(header).getByText('0 skills')).toBeInTheDocument();
    fireEvent.click(within(header).getByRole('button', { name: 'Unlink' }));
    const dialog = screen.getByRole('dialog', { name: 'Unlink team?' });
    expect(within(dialog).getByText('0 skills')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Unlink' }));
    await waitFor(() => expect(api.removeSourceLink).toHaveBeenCalledWith('team'));
    expect(api.batchUninstall).not.toHaveBeenCalled();
  });

  it('opens unlink confirmation from the icon and preserves plain repo actions', async () => {
    const user = userEvent.setup();
    vi.mocked(api.listSkills).mockResolvedValue({ resources: [{ ...LINKED[0], isInRepo: true }, at('_repo/skills/gamma')] });
    mount();
    await screen.findByText('/work/team');
    const unlink = within(linkedHeader()).getByRole('button', { name: 'Unlink' });
    await user.hover(unlink);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Unlink');
    await user.click(unlink);
    expect(screen.getByRole('dialog', { name: 'Unlink team?' })).toBeInTheDocument();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(api.removeSourceLink).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    const plain = [...document.querySelectorAll<HTMLElement>('.ss-gh')].find((g) => g.querySelector('b')?.textContent === 'repo')!;
    await user.click(within(plain).getByRole('button', { name: 'Repo actions' }));
    expect(screen.getByRole('menuitem', { name: 'Update repo' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Uninstall repo' })).toBeInTheDocument();
  });

  it('confirms the target, affected skills and trash recovery before deleting', async () => {
    mount();
    const dialog = await openUnlink();
    expect(within(dialog).getByText('Target')).toBeInTheDocument();
    expect(within(dialog).getByText('/work/team')).toBeInTheDocument();
    expect(within(dialog).getByText('Skills')).toBeInTheDocument();
    expect(within(dialog).getByText('alpha')).toBeInTheDocument();
    expect(within(dialog).getByText('These skills leave every target on the next sync.')).toBeInTheDocument();
    expect(within(dialog).getByText('The link is removed from the skills source, and the folder it points at is not touched.')).toBeInTheDocument();
    expect(within(dialog).getByText('The link goes to trash and can be restored from the Trash page.')).toBeInTheDocument();
    expect(api.removeSourceLink).not.toHaveBeenCalled();
    const calls = vi.mocked(api.listSkills).mock.calls.length;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Unlink' }));
    await waitFor(() => expect(api.removeSourceLink).toHaveBeenCalledWith('team'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(vi.mocked(api.listSkills).mock.calls.length).toBeGreaterThan(calls);
    expect(screen.getByText('Unlinked team')).toBeInTheDocument();
  });

  it.each(['actions', 'right-click', 'cards actions', 'cards right-click', 'tree right-click'])('confirms single linked skill uninstall from %s and sends only that skill name', async (action) => {
    const user = userEvent.setup();
    vi.mocked(api.listSkills).mockResolvedValue({ resources: [
      { ...LINKED[0], isInRepo: true },
      at('team/skills/second', { isInRepo: true, linkName: 'team', linkTarget: '/work/team' }),
    ] });
    if (action === 'tree right-click') localStorage.setItem('skillshare:skills-view', 'tree');
    else if (action.startsWith('cards')) localStorage.setItem('skillshare:skills-view', 'cards');
    mount();
    if (action === 'tree right-click') fireEvent.contextMenu(await row('alpha'));
    else {
      const item = (await screen.findByRole('link', { name: 'alpha' })).closest('.ss-r, .ss-tile')!;
      if (action.includes('right-click')) fireEvent.contextMenu(item);
      else await user.click(within(item as HTMLElement).getByRole('button', { name: 'Actions' }));
    }
    expect(screen.queryByRole('menuitem', { name: 'Uninstall repo' })).toBeNull();
    await user.click(screen.getByRole('menuitem', { name: 'Uninstall' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Selected skills are moved out of the linked folder to the trash.')).toBeInTheDocument();
    expect(within(dialog).getByText('alpha')).toBeInTheDocument();
    expect(within(dialog).queryByText('second')).toBeNull();
    expect(api.batchUninstall).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Uninstall' }));
    await waitFor(() => expect(api.batchUninstall).toHaveBeenCalledWith({ names: ['team__plugins__skills__alpha'], kind: 'skill', force: false }));
  });

  it('preserves whole-repo uninstall confirmation for a plain tracked skill', async () => {
    const user = userEvent.setup();
    vi.mocked(api.listSkills).mockResolvedValue({ resources: [at('_repo/skills/gamma'), at('_repo/skills/other')] });
    mount();
    const item = (await screen.findByRole('link', { name: 'gamma' })).closest('.ss-r')!;
    await user.click(within(item as HTMLElement).getByRole('button', { name: 'Actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Uninstall repo' }));
    expect(within(screen.getByRole('dialog')).getByText(/Whole repo/)).toBeInTheDocument();
    expect(api.batchUninstall).not.toHaveBeenCalled();
  });

});

describe('Browser collections', () => {
  const scope = { configDir: '/fixture/config', source: '/fixture/skills', agentsSource: '/fixture/agents', isProjectMode: false };
  const storeKey = collectionStorageKey(BASE, scope, 'skill')!;
  const stored = () => decodeCollectionStore(localStorage.getItem(storeKey));

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    // jsdom has no scrollIntoView, which the dropdown calls on its focused option.
    HTMLElement.prototype.scrollIntoView = vi.fn();
    vi.mocked(api.getOverview).mockResolvedValue({ ...scope, mode: 'merge', version: 'dev' } as Overview);
    vi.mocked(api.listSkills).mockResolvedValue({ resources: [
      at('local/one', { sourcePath: '/fixture/skills/local/one' }),
      at('local/two', { sourcePath: '/fixture/skills/local/two' }),
    ] } as Awaited<ReturnType<typeof api.listSkills>>);
    vi.mocked(api.diff).mockResolvedValue({ diffs: [] } as unknown as Awaited<ReturnType<typeof api.diff>>);
    vi.mocked(api.listTargets).mockResolvedValue({ targets: [], sourceSkillCount: 0 });
    vi.mocked(api.listTrash).mockResolvedValue({ items: [] } as unknown as Awaited<ReturnType<typeof api.listTrash>>);
    vi.mocked(api.getSyncMatrix).mockResolvedValue({ entries: [] } as unknown as Awaited<ReturnType<typeof api.getSyncMatrix>>);
  });

  it('saves selected resource references, reopens the collection after remount, and confirms metadata-only deletion', async () => {
    const view = mount();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'one' }));
    fireEvent.click(await screen.findByRole('button', { name: 'New collection' }));
    const create = await screen.findByRole('dialog', { name: 'New collection' });
    expect(within(create).getByRole('checkbox', { name: 'local/one' })).toBeChecked();
    fireEvent.change(within(create).getByLabelText('Collection name'), { target: { value: 'Review' } });
    fireEvent.click(within(create).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(stored()).toEqual([{ name: 'Review', members: ['local/one'] }]));
    expect(screen.queryByRole('link', { name: 'two' })).toBeNull();

    view.unmount();
    mount();
    fireEvent.click(await screen.findByRole('combobox', { name: 'Collection' }));
    fireEvent.mouseDown(await screen.findByRole('option', { name: 'Review (1/1)' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit collection' }));
    const edit = await screen.findByRole('dialog', { name: 'Edit collection' });
    fireEvent.click(within(edit).getByRole('button', { name: 'Delete collection' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete collection' });
    expect(stored()).toEqual([{ name: 'Review', members: ['local/one'] }]);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(stored()).toEqual([{ name: 'Review', members: ['local/one'] }]);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Edit collection' })).getByRole('button', { name: 'Delete collection' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Delete collection' })).getByRole('button', { name: 'Delete collection' }));
    await waitFor(() => expect(stored()).toEqual([]));
    expect(await screen.findByRole('link', { name: 'two' })).toBeInTheDocument();
    expect(api.batchUninstall).not.toHaveBeenCalled();
    expect(api.deleteResource).not.toHaveBeenCalled();
    expect(api.batchToggleResources).not.toHaveBeenCalled();
  });

  it('retains the latest saved collections and the draft when a stale editor tries to save', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'New collection' }));
    const dialog = await screen.findByRole('dialog', { name: 'New collection' });
    fireEvent.change(within(dialog).getByLabelText('Collection name'), { target: { value: 'My draft' } });
    const newer = [{ name: 'Another tab', members: ['local/two'] }];
    localStorage.setItem(storeKey, JSON.stringify({ version: 1, collections: newer }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/changed in another tab/);
    expect(within(dialog).getByLabelText('Collection name')).toHaveValue('My draft');
    expect(stored()).toEqual(newer);
  });

  it.each(['skill', 'agent'] as const)('saves the reviewed %s references after undoing a missing path removal', async (kind) => {
    const installedPath = kind === 'agent' ? 'review.md' : 'local/one';
    const source = kind === 'agent' ? scope.agentsSource : scope.source;
    vi.mocked(api.listSkills).mockResolvedValue({ resources: [at(installedPath, { kind, sourcePath: source + '/' + installedPath })] });
    const key = collectionStorageKey(BASE, scope, kind)!;
    const saved = () => decodeCollectionStore(localStorage.getItem(key));
    mount(kind);
    fireEvent.click(await screen.findByRole('button', { name: 'New collection' }));
    const editor = await screen.findByRole('dialog', { name: 'New collection' });
    const dialog = within(editor);
    const suffix = kind === 'agent' ? '.md' : '';
    const keep = 'missing/keep' + suffix;
    const drop = 'missing/drop' + suffix;
    const untouched = 'missing/untouched' + suffix;
    const draft = { name: 'Portable', members: [installedPath, keep, drop, untouched] };
    const raw = encodeCollectionFile(kind, draft);
    const file = new File([raw], 'collection.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => raw });
    const fileInput = editor.querySelector('input[type="file"]')!;
    fireEvent.change(fileInput, { target: { files: [file] } });
    await waitFor(() => expect(dialog.getByLabelText('Collection name')).toHaveValue('Portable'));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Search resources to add' }), { target: { value: 'missing/*' } });
    expect(dialog.getByRole('checkbox', { name: keep })).toBeChecked();
    expect(dialog.getByRole('checkbox', { name: drop })).toBeChecked();
    fireEvent.click(dialog.getByRole('checkbox', { name: keep }));
    fireEvent.click(dialog.getByRole('checkbox', { name: drop }));
    expect(dialog.queryByRole('checkbox', { name: keep })).toBeNull();

    fireEvent.click(dialog.getByRole('checkbox', { name: 'Show selected only' }));
    expect(dialog.getByRole('checkbox', { name: keep })).not.toBeChecked();
    fireEvent.click(dialog.getByRole('checkbox', { name: keep }));
    expect(dialog.getByRole('checkbox', { name: drop })).not.toBeChecked();
    expect(dialog.getByText('Missing: 2')).toBeInTheDocument();
    expect(saved()).toEqual([]);
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    const expected = [{ name: draft.name, members: [installedPath, keep, untouched] }];
    await waitFor(() => expect(saved()).toEqual(expected));

    fireEvent.click(screen.getByRole('button', { name: 'Edit collection' }));
    const edit = within(await screen.findByRole('dialog', { name: 'Edit collection' }));
    expect(edit.queryByRole('checkbox', { name: drop })).toBeNull();
    fireEvent.click(edit.getByRole('checkbox', { name: keep }));
    expect(edit.getByRole('checkbox', { name: keep })).not.toBeChecked();
    fireEvent.click(edit.getByRole('button', { name: 'Cancel' }));
    expect(saved()).toEqual(expected);
    expect(api.install).not.toHaveBeenCalled();
  });

  it('isolates Agents collections and references from Skills in the same service', async () => {
    vi.mocked(api.listSkills).mockResolvedValue({ resources: [
      at('local/one', { sourcePath: '/fixture/skills/local/one' }),
      at('review.md', { kind: 'agent', sourcePath: '/fixture/agents/review.md' }),
    ] } as Awaited<ReturnType<typeof api.listSkills>>);
    mount('agent');
    fireEvent.click(await screen.findByRole('button', { name: 'New collection' }));
    const dialog = await screen.findByRole('dialog', { name: 'New collection' });
    expect(within(dialog).queryByRole('checkbox', { name: 'local/one' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'review.md' }));
    fireEvent.change(within(dialog).getByLabelText('Collection name'), { target: { value: 'Review agents' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    const agentKey = collectionStorageKey(BASE, scope, 'agent')!;
    await waitFor(() => expect(decodeCollectionStore(localStorage.getItem(agentKey))).toEqual([{ name: 'Review agents', members: ['review.md'] }]));
    expect(stored()).toEqual([]);
  });

  it('does not allow collections to be saved under a new source while the list is from an old source', async () => {
    const nextScope = { ...scope, source: '/fixture/new-skills' };
    vi.mocked(api.getOverview).mockResolvedValue({ ...nextScope, mode: 'merge', version: 'dev' } as Overview);
    mount();
    const refresh = await screen.findByRole('button', { name: 'Refresh resources' });
    expect(screen.queryByRole('button', { name: 'New collection' })).toBeNull();
    expect(decodeCollectionStore(localStorage.getItem(collectionStorageKey(BASE, nextScope, 'skill')!))).toEqual([]);
    vi.mocked(api.listSkills).mockResolvedValue({ resources: [
      at('local/one', { sourcePath: '/fixture/new-skills/local/one' }),
    ] } as Awaited<ReturnType<typeof api.listSkills>>);
    fireEvent.click(refresh);
    expect(await screen.findByRole('button', { name: 'New collection' })).toBeInTheDocument();
  });

  it('keeps existing row selection when clearing non-collection filters', async () => {
    mount();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'one' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Search skills' }), { target: { value: 'nomatch987' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByRole('checkbox', { name: 'one' })).toBeChecked();
  });

  async function chooseReview(members: string[], view: 'tree' | 'list' | 'cards', kind: Skill['kind'] = 'skill') {
    localStorage.setItem('skillshare:skills-view', view);
    const key = collectionStorageKey(BASE, scope, kind)!;
    localStorage.setItem(key, JSON.stringify({ version: 1, collections: [{ name: 'Review', members }] }));
    mount(kind);
    fireEvent.click(await screen.findByRole('combobox', { name: 'Collection' }));
    fireEvent.mouseDown(await screen.findByRole('option', { name: `Review (${members.length}/${members.length})` }));
    await screen.findByRole('button', { name: 'Edit collection' });
  }

  it.each(['list', 'cards'] as const)('blocks row, group and bulk writes from a partial collection in %s view', async (view) => {
    const paths = [
      '_repo/alpha', '_repo/beta', 'local/one', 'local/two', 'team/shared', 'team/other',
      'pack', 'pack/child', 'pack/hidden',
    ];
    vi.mocked(api.listSkills).mockResolvedValue({ resources: paths.map(path => at(path, {
      sourcePath: scope.source + '/' + path,
      ...(path.startsWith('team/') ? { linkName: 'team', linkTarget: '/fixture/shared' } : {}),
    })) });
    await chooseReview(['_repo/alpha', 'local/one', 'team/shared', 'pack', 'pack/child'], view);
    expect(screen.queryByRole('link', { name: 'beta' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'hidden' })).toBeNull();
    for (const name of ['alpha', 'pack', 'child']) {
      fireEvent.contextMenu(screen.getByRole('link', { name }));
      expect(screen.queryByRole('menu')).toBeNull();
    }
    fireEvent.contextMenu(screen.getByText('repo', { selector: 'b' }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Actions|Repo actions|Unlink|Sync skills|Install)$/ })).toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: 'alpha' }));
    const bar = screen.getByRole('toolbar');
    expect(within(bar).getByRole('button', { name: 'Clear' })).toBeInTheDocument();
    expect(within(bar).queryByRole('button', { name: /Enable|Disable|Uninstall|Move|Set targets/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Group and sort' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Folder' }));
    fireEvent.contextMenu(screen.getByText('local', { selector: 'b' }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Actions|Unlink)$/ })).toBeNull();

    fireEvent.change(screen.getByRole('textbox', { name: 'Search skills' }), { target: { value: 'no-such-member' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('checkbox', { name: 'alpha' })).toBeChecked();
    expect(screen.queryByRole('checkbox', { name: 'beta' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear Collection' }));
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'beta' })).not.toBeChecked();
    expect(screen.getAllByRole('button', { name: 'Actions' }).length).toBeGreaterThan(0);
    expect(api.batchUninstall).not.toHaveBeenCalled();
    expect(api.removeSourceLink).not.toHaveBeenCalled();
  });

  it('keeps a partial repository and a physical folder read-only in the collection tree', async () => {
    const paths = ['_repo/alpha', '_repo/beta', 'local/one', 'local/two'];
    vi.mocked(api.listSkills).mockResolvedValue({ resources: paths.map(path => at(path, { sourcePath: scope.source + '/' + path })) });
    await chooseReview(['_repo/alpha', 'local/one'], 'tree');
    for (const name of ['repo', 'local', 'alpha']) {
      const node = await row(name);
      fireEvent.click(node);
      fireEvent.contextMenu(node);
      expect(screen.queryByRole('menu')).toBeNull();
      expect(screen.queryByRole('button', { name: /Uninstall|Move|Set targets|Update repo/ })).toBeNull();
      expect(screen.queryByRole('switch')).toBeNull();
    }
    expect(screen.getByRole('link', { name: 'Open skill' })).toHaveAttribute('href', '/skills/_repo__alpha');
    fireEvent.click(await row('one'), { ctrlKey: true });
    expect(screen.queryByRole('button', { name: /Uninstall|Move|Set targets/ })).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(api.setSkillTargets).not.toHaveBeenCalled();
    expect(api.batchSetTargets).not.toHaveBeenCalled();
    expect(api.update).not.toHaveBeenCalled();
  });

  it('protects a selected agent and restores the ordinary actions after leaving its collection', async () => {
    const paths = ['review.md', 'plan.md'];
    vi.mocked(api.listSkills).mockResolvedValue({ resources: paths.map(path => at(path, { kind: 'agent', sourcePath: scope.agentsSource + '/' + path })) });
    await chooseReview(['review.md'], 'list', 'agent');
    const member = screen.getByRole('checkbox', { name: 'review.md' });
    fireEvent.click(member);
    expect(screen.queryByRole('checkbox', { name: 'plan.md' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Actions|Enable|Disable|Uninstall|Sync agents|Install)$/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear Collection' }));
    expect(screen.getByRole('checkbox', { name: 'review.md' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'plan.md' }));
    expect(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Uninstall' })).toBeInTheDocument();
    expect(api.batchUninstall).not.toHaveBeenCalled();
  });

  it('requires leaving a collection deleted in another tab before showing the full folder', async () => {
    await chooseReview(['local/one'], 'tree');
    fireEvent.click(await row('local'));
    expect(screen.getByRole('link', { name: 'one' })).toBeInTheDocument();
    const next = JSON.stringify({ version: 1, collections: [] });
    localStorage.setItem(storeKey, next);
    fireEvent(window, new StorageEvent('storage', { key: storeKey, newValue: next }));
    const back = await screen.findByRole('button', { name: 'All resources' });
    expect(screen.queryByRole('treeitem')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sync skills' })).toBeNull();
    fireEvent.click(back);
    const folder = await row('local');
    expect(folder).toHaveAttribute('aria-selected', 'false');
    fireEvent.click(folder);
    expect(screen.getByRole('button', { name: 'Set targets' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'two' })).toBeInTheDocument();
    expect(api.batchToggleResources).not.toHaveBeenCalled();
  });
});
