# Changelog

## [Unreleased]

### Changed

- The README now walks through development with an installed manifest and empty JavaScript and CSS
  files, and explains when to use a symlink for watch builds.
- The plugin now requires Vite 8 (`^8.0.0`). Vite 7 projects can stay on `vite-plugin-fvtt@0.3.4`
  until they upgrade.

## [0.3.4] - 2026-12-30

### Fixed

- Watch builds now skip locked compendium packs with a warning so other assets can rebuild while
  Foundry is running. Regular builds still fail on locked packs.
- The socket proxy now forwards every acknowledgement argument in both directions. Requests queued
  while Foundry is unavailable keep their callbacks through connection retries. Late replies from a
  previous connection are ignored.
- The official Socket.IO client detects missed heartbeats and reconnects to Foundry. The proxy
  buffers up to 256 events while disconnected. If another event arrives while the queue is full, the
  proxy closes the browser connection so the browser can reconnect.
- Language partials that share a nested namespace now retain sibling translations, including when
  one file uses dotted keys and another uses nested objects.
- The development server now serves complete public language files verbatim, preserving literal
  dotted keys just as production builds do.
- Manifests with multiple `esmodules` entries now produce an ES module at the first listed path by
  default.
- Updated the Socket.IO server and client dependency paths to use `engine.io` 6.6.13,
  `engine.io-client` 6.6.9 and `ws` 8.23.2 in the project lockfile (GHSA-c8pq-854x-25q2,
  GHSA-v775-f652-7rv6 and GHSA-37g9-w4hg-h9qr). If your lockfile retains older nested copies, update
  those dependencies as well.
- Plugin state is now replaced safely when a new dev server or build starts in the same process
  (Vite restart included): the manifest is re-read on every config resolution instead of serving the
  first server's copy forever, derived paths are recomputed for the new resolved config,
  `env`/`overwrite` are replaced without clearing the still-serving server's manifest/config, and
  the template/language trackers rebind to the newest dev server's watcher (detaching from the old
  one) instead of sending hot-reload events to the first server forever. Post-build i18n validation
  is now awaited, and is skipped with a warning for manifests that ship no English language.
- Malformed JSON in a manifest or language file now fails with a parse error naming the file,
  instead of being silently treated as missing. Dev-server CSS blocking and language serving now
  match request paths with query strings, and template interception only serves `.hbs` templates
  (all other paths forward to Foundry untouched).

## [0.3.3] - 2026-10-16

### Added

- New `overwrite` plugin option (`'css' | 'js'`, or a list of both): competing build outputs take
  Vite names instead of every file being forced onto the manifest-declared name, and the manifest is
  rewritten to match. A lone output keeps its manifest name. Only entry chunks and the entry's css
  are listed; dynamically imported children (and their css) load themselves and are emitted but not
  listed. Requires the manifest in the project root.

### Changed

- A plain `vite build` now removes `flags.hotReload` from the emitted manifest; `vite build --watch`
  adds flags watching the detected template and language directories when the manifest has none, so
  dev-only watching never ships.

### Fixed

- `FOUNDRY_URL` with a port (e.g. `https://host:30000`) now fails fast and points at `FOUNDRY_PORT`,
  instead of silently building a double-port proxy target. Surrounding quotes in `.env.foundryvtt*`
  values are stripped.
- Language files with `__proto__` keys no longer corrupt the merged output; the key is skipped with
  a warning.
- Template HMR errors from the dev server are logged instead of dropped.
- Watch mode (`vite build --watch`) now rebuilds when language files or templates change. Complete
  language files in `public/` and public templates were copied on the initial build but never
  watched, so editing them left a stale `dist/` behind; both are now registered with the watcher.
- The socket proxy no longer appends an acknowledgement callback when forwarding events that had
  none. Unacked broadcast events previously piled callbacks up on the sender for the whole dev
  session, and handed handlers an argument they never sent.

## [0.3.2] - 2026-10-06

### Fixed

- The published manifest no longer carries this repository's own `preinstall`/`postinstall` hooks.
  npm runs those inside the consumer's project, and reads them from the registry metadata rather
  than from the tarball's manifest. `0.3.0` therefore fetched `only-allow` from the registry
  mid-install and then failed outright, because `postinstall` invokes `simple-git-hooks`, a dev
  dependency that is not shipped. `0.3.1` corrected only the tarball and is still broken; the
  manifest now stays reduced for the whole publish, so tarball and metadata are both clean. Upgrade
  from `0.3.0` or `0.3.1`. The full script set still applies when working on the plugin itself.

## [0.3.1] - 2026-10-06

### Fixed

- The published manifest no longer carries this repository's own `preinstall`/`postinstall` hooks.
  In `0.3.0` those ran inside the consumer's project: `npx only-allow pnpm` fetched a package from
  the registry during install, and `postinstall` invoked `simple-git-hooks`, which is not shipped,
  so `npm install vite-plugin-fvtt` failed with exit code 127. Anyone who installed `0.3.0` should
  upgrade. The full script set is still used when working on the plugin itself; only what gets
  packed is reduced. Superseded by `0.3.2`, which also corrects the registry metadata.

## [0.3.0] - 2026-10-06

### Added

- Environment validation: invalid `FOUNDRY_URL`/`FOUNDRY_PORT` values in `.env.foundryvtt*` now fail
  fast with a clear message instead of starting a misconfigured dev server.
- Dev server warns (once per connection) when Foundry VTT is unreachable, instead of failing socket
  calls silently.

### Changed

- Widened `vite` peer range to `^7.0.0 || ^8.0.0` (was `^7.0.0`); Vite 8 was already supported via
  oxc minification.
- Refreshed README (requirements, env files, language/pack/template behavior, `buildPacks` option,
  minification, dev scripts).

### Fixed

- The upstream socket connection now forwards the browser's request headers, so the session cookie
  reaches Foundry VTT. Required since 14.366, which authenticates the socket via cookie rather than
  query parameter; without it the dev server never connects and templates cannot resolve. Thank you
  [IvanMathy](https://github.com/IvanMathy) for identifying the cause and sending the fix.
- Template interception falls back to Foundry when the local template cannot be read, instead of
  dropping the request with an unhandled error.
- Cleanup upstream connection on socket disconnect: Prevents resource leak by closing the upstream
  connection when the socket disconnects.

## [0.2.12] - 2026-07-06

### Changed

- Switch to oxc for minification when using Vite 8+, falling back to esbuild for older versions.

## [0.2.11] - 2026-01-16

### Changed

- Updated `package.json` for dependencies, for the correct semver ranges.

## [0.2.10] - 2026-01-01

### Fixed

- Middleware now returns an empty CSS asset instead of a 404, when Vite handles style injection.
- Added inline documentation to clarify Vite option interactions affecting CSS generation.

## [0.2.9] - 2025-11-27

### Fixed

- i18n validator should only, ever, run during build commands.
- fixed `package.json` pointing to the wrong files. Thank you
  [Daedalus11069](https://github.com/Daedalus11069).

## [0.2.8] - 2025-11-15

### Fixed

- GitHub Release creation in the publish workflow.

## [0.2.7] - 2025-11-07

### Added

- Publishing a release now also creates a GitHub Release.

## [0.2.6] - 2025-10-01

### Changed

- HMR logic updated to mirror Foundry V14's internal implementation, with a full fallback to V13
  behavior for templates and JSON language files. _(If Foundry doesn't end up relying on the new
  data shape in V14, this will have been an over-engineered no-op; but future-proofing beats
  regret.)_

## [0.2.5] - 2025-09-24

### Fixed

- `system.json` or `module.json` in root due to missing wait condition for the check not properly
  copying.

## [0.2.4] - 2025-09-23

### Changed

- Removed dependencies of `fs-extra` and `dotenv` to shrink the dependencies.
- Async file loading should improve the performance for a large number of language files
  significantly.

## [0.2.3] - 2025-09-20

### Fixed

- Return absolute paths from globbing.
- Refactor path-utils import and usage across codebase, for better Windows support.

## [0.2.2] - 2025-09-10

### Fixed

- Improve windows path resolution.

## [0.2.1] - 2025-09-09

### Fixed

- Fixed language generation to not error out on mixed entries.

## [0.2.0] - 2025-09-08

### Added

- Automatic compiling of packs for watch and build mode, when discovered.
- Option to skip the automatic compilation of packs `{ buildPacks: false }`.
- Documenting the changes in a `CHANGELOG.md` for the plugin.

## [0.1.4] - 2025-09-06

### Added

- In watch mode, the plugin now automatically avoids cleaning the output directory, if `emptyOutDir`
  is not set.

### Fixed

- By using rollupOptions, the output files are now correctly named as specified by the foundry vtt
  manifest, even in case `{ "type": "module" }` is not set in the `package.json`.

### Changed

- Defaults in case of unspecified `esmodules`, `scripts`, or `styles` in the foundry vtt manifest
  now default to the folder structure suggested by foundry vtt.

## [0.1.3] - 2025-09-04

### Added

- Manifest and language files not in the public directory are now watched during `--watch`.

### Changed

- Updated the documentation.

### Fixed

- HMR for language files only manually reloads all active translations for the current module.
- HMR for templates now manually reassigns them on successful compilation instead of using
  `getTemplate`. This prevents an missing template from appearing after a failed HMR compilation.

## [0.1.2] - 2025-09-03

### Changed

- Replaced glob with tinyglobby to match vite's dependencies and not add more unnecessary modules.
- Default to `bundle.css` if no style file is specified in the manifest, but one was found during
  compilation as an asset.

### Fixed

- Add typechecks to guard against missing manifest entries.

## [0.1.1] - 2025-09-02

### Added

- Initial Release

[unreleased]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.3.4...HEAD
[0.3.4]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.3.3...v0.3.4
[0.3.3]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.2.12...v0.3.0
[0.2.12]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.2.11...v0.2.12
[0.2.11]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.2.10...v0.2.11
[0.2.10]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.2.9...v0.2.10
[0.2.9]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.2.8...v0.2.9
[0.2.8]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.2.7...v0.2.8
[0.2.7]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.2.6...v0.2.7
[0.2.6]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.2.5...v0.2.6
[0.2.5]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.2.4...v0.2.5
[0.2.4]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.2.3...v0.2.4
[0.2.3]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.2.2...v0.2.3
[0.2.2]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.1.4...v0.2.0
[0.1.4]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/MatyeusM/vite-plugin-fvtt/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/MatyeusM/vite-plugin-fvtt/releases/tag/v0.1.1
