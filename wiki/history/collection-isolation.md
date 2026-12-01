# Read-only collection views — local 0.28.1 candidate

## Why this came first

The [product analysis](../../product-strategy/product-analysis.md) identifies browsing and organizing resources across devices as the fork user's main workflow. Its roadmap favors a small dashboard delta. The [commercialization analysis](../../product-strategy/commercialization.md) prioritizes internal use and preserving the service's existing access restrictions.

The [0.28.0 candidate](resource-collections.md) at commit `9c9e3456` already implements named collections and portable, reference-only JSON. Description search is also present. Runtime acceptance of collections is still pending. The next priority is keeping an operation on a visible member from changing unseen resources. A workset audit summary or cross-project comparison can wait.

On the base commit, selecting one installed member in a partial tracked repository still exposes uninstall. `UninstallDialog` converts the selection to the repository name and includes its other members. Selecting a package root can include nested resources. The folder menu passes a physical path to `MoveDialog`, and source group actions update or unlink whole roots. A list of visible members cannot bound these operations.

## Candidate behavior

The Installed tab keeps selection, detail links, search and browser collection editing available in list, cards and tree views. It hides resource write actions, including context menus, selection actions, tree switches, folder and repository actions, install and sync. Clearing search filters stays within the collection. If another tab deletes the collection or the source no longer matches, the view shows no resources. Choosing **All resources** restores ordinary controls with a fresh selection. Opening a resource detail page or another tab is a separate workflow.

The storage keys and portable JSON format are unchanged. Existing collections and files require no migration.

## Acceptance

`ui/src/pages/ResourcesPage.test.tsx` exercises Installed with synthetic Skills and Agents, including a partial repository, a linked group, a nested package with an unlisted child, a physical folder with a hidden sibling, multi-selection, clearing filters, and deletion in a second tab. Existing tests also cover member editing, confirmation before deleting collection metadata, import review and ordinary resource mutations. The format and round-trip cases are in `ui/src/lib/resourceCollections.test.ts`.

The context router and Git whitespace checks passed. All 11 dashboard locales have the same 3,538 unique message keys and matching named placeholder sets. The candidate entries in the two changelogs match and the local history links resolve.

On Ubuntu, no running standard devcontainer or local container image was found. An offline build of the project's sandbox Dockerfile stopped at its first FROM instruction because the Node 24 base image was absent (Podman exit 125). The dashboard tests, lint, production build, website typecheck/build, `make check` and browser acceptance remain pending. Static checks and a source review cannot establish runtime acceptance.

With the standard devcontainer mounting this candidate, run `pnpm test src/pages/ResourcesPage.test.tsx src/lib/resourceCollections.test.ts`, `pnpm run lint` and `pnpm run build` from `ui/`, the website checks from `website/`, and `make check` from the root. In a disposable browser and synthetic source, select one resource from a multi-member repository in Installed, inspect it in each view, edit and export the collection, then choose **All resources** and verify the selection clears before resource actions return.
