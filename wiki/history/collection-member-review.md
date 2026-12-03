# Reviewing missing collection members — local 0.28.2 candidate

## Priority and defect

The [product roadmap](../../product-strategy/product-analysis.md) prioritizes multi-device browsing and organization with a small fork delta. The [commercialization analysis](../../product-strategy/commercialization.md) identifies internal use as the highest-fit application. Description search, [portable collection files](resource-collections.md) and [read-only collection views](collection-isolation.md) were already implemented by the base commit `e5647859`. This iteration prioritizes acceptance and a correction to the portable-file review workflow.

An exported collection can reference a resource absent on the receiving device. In the base editor, unchecking that path removed it from the only set used to render missing rows. Clearing **Show selected only** could not bring it back. Restoring the path required restarting the edit or importing the file again, losing the other draft choices.

## Candidate and regression

The open editor remembers each path and its checkbox state. Removing a check updates the missing-member count immediately. Clearing **Show selected only** makes the path available to reselect. Save persists only checked paths. Cancel discards the draft. A later import replaces the draft with the new file's members.

The Installed-page regression in `ui/src/pages/ResourcesPage.test.tsx` covers Skills and Agents. It imports one installed and three missing synthetic references, leaves one untouched, unchecks two, restores one using the filter, verifies the saved browser data and checks that canceling a later edit preserves it.

## Acceptance status

On the selected Ubuntu machine, both `make devc-status` and `make devc-up` exited with status 2 because the Docker command was unavailable. The installed Podman runtime had no local images or Compose-labeled skillshare devcontainer to reuse. The standard environment stopped before any product command could run.

The context router and Git whitespace checks passed. Both candidate changelog entries match. The checkbox label in each of the five command manuals matches its dashboard translation.

Acceptance completed on 2026-12-03 in a new isolated rootless Podman container built from the repository sandbox Dockerfile, using synthetic data and no production credentials or user resource mounts.

- Focused UI tests: 55 passed; full UI suite: 101 files, 845 tests passed. ESLint: no errors (54 warnings); TypeScript and Vite build passed.
- The original parent reproduced the same six jsdom `scrollIntoView` failures. The browser-collections test fixture now supplies the missing browser layout method, following existing test-suite patterns; no product code or assertions were changed for those failures.
- Website typecheck and static build passed for all five locales (en, ja, ko, zh-Hans, zh-Hant).
- Standard `make check` completed successfully, including Go vet and tests.
- A fresh Chrome profile exercised both Skills and Agents: description-search match/exclusion; import and review of one installed and three missing paths; removal, restoration and save of exactly three retained paths; canceled editing preserves saved state; read-only List, Cards and Tree; portable JSON export; and import into a second fresh profile. All checks passed.

These results are local acceptance, not a production deployment.
