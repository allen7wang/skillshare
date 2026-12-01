# Dashboard resource collections — local 0.28.0 candidate

## Evidence and priorities

The fork-specific input is [Product analysis](../../product-strategy/product-analysis.md), especially Sections 2, 3.2, 4, 5 and 6, and [Commercialization analysis](../../product-strategy/commercialization.md), especially Sections 1, 3 and 6. The analyses date to 2026-11-28; their external market figures were not independently rechecked for this local iteration. They identify an internal multi-device browser user who wants to browse and organize skills, a declining differentiation from synchronization alone, high fork maintenance cost, and a requirement to preserve local security restrictions. The roadmap recommends a small fork delta, not extending remote privilege or creating a hosted business.

The following are product inferences verified against the local candidate base (1bb0adf8), not claims that the upstream project still lacks these capabilities.

| Priority | Gap | Current source evidence | User value | Differentiation | Cost |
| --- | --- | --- | --- | --- | --- |
| 1 | Named virtual worksets across different organizational contexts | ResourcesPage and resourceGrouping provide filters and physical hierarchy; the move feature changes resource paths; neither persists manual membership in more than one workset. | High | High | Medium |
| 2 | Portable, reviewable local workset references | Hub drafts and export publish catalog entries with install sources; installed Skills/Agents have no reference-only local collection file. | High | Medium-high | Low incremental |
| 3 | Per-workset audit / sync-coverage summary | AuditPage has scan and severity filters, and ResourcesPage already renders a live target matrix, but neither has a curated workset scope. | High | Medium | Medium-high |
| 4 | Cross-project availability comparison | ProjectDetailPage presents each project's resources, and resource grouping indexes projects individually; no multi-project comparison was found in those views. | Medium | Medium | Medium-high |
| 5 | Offline content snapshot | Pages mode needs a configured service; no offline browsing snapshot was found in the installed resource pages. Caching actual resource contents would require a separate privacy and staleness design. | Medium | Medium | High |

Priorities 1 and 2 form a complete browse/organize/portability loop without backend changes, while leaving the existing audit, sync and security features untouched. Browser storage is deliberately local, not a claim of cross-device synchronization; explicit JSON export/import carries references across devices.

## Design and scope

- A collection is a unique name and a set of exact relative paths, separated between Skills and Agents. The store is namespaced by actual API base, server configuration directory, project root, source and kind.
- An item can belong to multiple sets. A path no longer present stays in the collection as a missing reference until the user removes it or it becomes available again. Moves and uninstall do not silently reinterpret a reference.
- The installed page applies collections before its existing search, status, source, target and folder filters. All views, package context, and collection folder target changes stay within the workset. Selection resets when switching worksets or when the active set changes in another tab. Explicit whole-repo and whole-folder commands keep their existing scope and confirmation.
- The editor reads/writes browser metadata only. The user confirms collection deletion; no sync, install, update, uninstall, file movement or skill execution is performed by collection actions. A snapshot check refuses an already changed or corrupt store before the editor writes. A list whose logical paths do not match the currently reported source cannot write a collection.
- Portable JSON is versioned and contains only a name, kind and relative member paths. It is not a backup of skill contents. Import stages a draft for explicit review and save, refuses invalid files or the wrong resource kind, and preserves missing references.
- Scope excludes telemetry, marketplace publishing, audit policy changes, offline content caching and automatic execution.

## Acceptance

Synthetic unit tests cover namespace and source isolation, editing, multiple membership, corrupt/stale storage, write failures, canonical member paths and portable format round-trips near the size limit. Synthetic ResourcesPage interaction tests cover creation from selected rows, reopening persisted worksets, metadata-only deletion confirmation, stale-editor refusal, explicit import review with missing references, Agents isolation, source refresh, selection reset and collection-scoped target changes.

Local verification: the context router and whitespace checks passed; all 11 Dashboard locales have matching keys and placeholders. The standard container image build on the selected Ubuntu host failed before the first stage could start: Podman could not unpack Node 24 because the rootless user has no subordinate UID/GID mapping (requested 0:42 for /etc/gshadow, lchown invalid argument). No permission, ownership, or isolation workaround was used. The focused UI tests, build/lint, make check and actual browser interaction were therefore not executed. They remain acceptance gates for an environment with a working devcontainer. No real user library was opened or changed.
