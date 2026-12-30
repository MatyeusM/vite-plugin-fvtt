# Contributing

Use the pnpm version pinned in `package.json`. Run `pnpm install` and `pnpm run build` in the
repository root before working with the local fixtures.

| Script               | Purpose                     |
| -------------------- | --------------------------- |
| `pnpm run build`     | Build the plugin (`tsdown`) |
| `pnpm run test`      | Run the Vitest suite        |
| `pnpm run lint`      | Lint (`oxlint`)             |
| `pnpm run fmt`       | Format (`oxfmt`)            |
| `pnpm run typecheck` | Typecheck (`tsc`)           |

---

## Local Foundry test instances

Automated compatibility tests cover Foundry v13 and v14.

The local installs use separate data directories under `local/`:

```
local/foundry-v13/ + local/data-v13/ (port 30013, node 22)
local/foundry-v14/ + local/data-v14/ (port 30014, node 24)
```

The v13/v14 data dirs symlink their system (`data-v*/Data/systems/shadowrun5e`) to the compiled
output in `local/v13-system/dist` and `local/v14-system/dist`. Build the system before starting
Foundry or running e2e tests, e.g. `pnpm --dir local/v13-system run build` for v13. Without `dist`,
the e2e precheck skips with `missing local/v13-system/dist`.

Start one manually via `mise run -C local start-v13` or `mise run -C local start-v14`. The v13/v14
tasks boot their test world (`testv13` / `testv14`) directly.

> ⚠️ Single Foundry license key: run only **one** instance at a time. Keep the Foundry installations
> and license files out of Git.

### End-to-end tests

`pnpm run test` includes end-to-end suites (`tests/e2e/foundry-v13.test.ts`, `foundry-v14.test.ts`)
that drive a real instance (booted with `--hotReload`) through the dev server: log in, render a
sheet, assert hbs HMR, then overwrite one locale key with `hmr` and roll the file back. The same run
then covers watch mode against the same instance: `vite build --watch` must keep `dist/` contents, a
rebuilt language file must land in `dist/`, and a rebuilt template must reach the open sheet through
Foundry's own hot reload. Each suite checks its preconditions first and skips naming what is
missing. CI and publishing run only `pnpm run test --project unit`. Foundry runs locally:

- `local/foundry-v<n>`, `local/v<n>-system/dist`, `local/data-v<n>/Config/license.json`, and `mise`
  must all be present.
- When eligible, the suite starts its own instance (`mise run start-v<n>`) and stops it in teardown.
  An already-running instance is borrowed instead, and then left running.
- Force one version with `FVTT_E2E_VERSION=v13` (or `v14`); the other skips. Only one version runs
  at a time (single license key).

The harness restores the frozen world seed before booting and after stopping its own instance, so no
manual step is needed. `mise run -C local reset-data` (with Foundry stopped) remains the manual
escape hatch covering every version. It restores tracked data and deletes untracked files in the
local data directories. Save any fixture changes first.
