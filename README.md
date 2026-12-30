<h1 align="center">vite-plugin-fvtt</h1>

<div align="center">

![NPM Version](https://img.shields.io/npm/v/vite-plugin-fvtt?style=for-the-badge&labelColor=1a1c23&color=a9cbae)
![GitHub License](https://img.shields.io/github/license/MatyeusM/vite-plugin-fvtt?style=for-the-badge&labelColor=1a1c23&color=97cdcc)
![GitHub last commit](https://img.shields.io/github/last-commit/MatyeusM/vite-plugin-fvtt?style=for-the-badge&labelColor=1a1c23&color=a1c6e1)
![GitHub repo size](https://img.shields.io/github/repo-size/MatyeusM/vite-plugin-fvtt?style=for-the-badge&labelColor=1a1c23&color=bdbde4)
![GitHub Actions Workflow Status](https://img.shields.io/github/actions/workflow/status/MatyeusM/vite-plugin-fvtt/ci.yml?style=for-the-badge&labelColor=1a1c23&color=d6b5d2)

</div>

Develop Foundry VTT modules and systems with [Vite](https://vite.dev/). Edit stylesheets, Handlebars
templates and translations while your world is open. The dev server serves your project files and
forwards the rest of the requests to Foundry.

**You can start developing without a build or a symlink.** Foundry needs to recognize the package.
Vite supplies the working code and styles when you connect through its port.

[Getting started](#getting-started) · [Development modes](#development-modes) ·
[Configuration](#configuration) · [Troubleshooting](#troubleshooting) · [Changelog](CHANGELOG.md)

## Getting started

Use Vite 8 and Node.js 22.12 or newer. The plugin is tested with Foundry v13 and v14.

### 1. Set up your project

From your module or system project directory, install Vite and the plugin.

```sh
pnpm add -D vite@^8 vite-plugin-fvtt
```

This example uses a module named `my-module`. For a system, use your existing `system.json` and
substitute `Data/systems/<id>/` for `Data/modules/my-module/` throughout.

Create `module.json` in the project root. The paths in this manifest are the files Foundry will
request. They can differ from your source filenames.

```json
{
  "id": "my-module",
  "title": "My Module",
  "version": "1.0.0",
  "compatibility": { "minimum": "13", "verified": "14" },
  "esmodules": ["scripts/main.js"],
  "styles": ["styles/main.css"]
}
```

Create `vite.config.js`. Set `build.lib.entry` to a single source file.

```js
import { defineConfig } from 'vite'
import foundryVTT from 'vite-plugin-fvtt'

export default defineConfig({
  plugins: [foundryVTT()],
  build: { lib: { entry: './src/main.js' }, sourcemap: true },
})
```

Import the stylesheet in `src/main.js` so Vite can update it when you save.

```js
import './style.css'

Hooks.once('ready', () => console.log('My Module is ready'))
```

For a quick visual check, put this rule in `src/style.css`.

```css
#sidebar {
  outline: 2px solid teal;
}
```

### 2. Register the package with Foundry

In Foundry’s **user data directory**, create `Data/modules/my-module/`. Copy your manifest there and
create two **empty files** at the paths it declares. Leave your actual source files in your project.

| File under `Data/modules/my-module/` | Contents                       |
| ------------------------------------ | ------------------------------ |
| `module.json`                        | A copy of the project manifest |
| `scripts/main.js`                    | Empty JavaScript file          |
| `styles/main.css`                    | Empty CSS file                 |

If the package is already installed, you can use its existing files. **Do not empty them.** Make
sure its ID and entry paths match your project. If you change the manifest later, update the
installed copy too and restart Foundry so it reads the changes.

### 3. Start developing

1. Start Foundry normally and launch a world. No `--hotReload` flag is required.
2. Run `pnpm exec vite` in your project.
3. Open [http://localhost:30001](http://localhost:30001), join the world and enable **My Module** in
   **Manage Modules**. For a system, launch a world that uses it.
4. Check the browser console for `My Module is ready`. Change `teal` in `src/style.css` and save.
   The sidebar outline should update without a page reload.

At the default Foundry address, `http://localhost:30000`, the browser receives the installed files.
With the placeholder setup those files are empty. **Use port 30001 for development.**

## Development modes

| Command                        | What it does                                               | Where to connect by default         |
| ------------------------------ | ---------------------------------------------------------- | ----------------------------------- |
| `pnpm exec vite`               | Serves source files with Vite HMR. Leaves `dist/` alone.   | `localhost:30001`                   |
| `pnpm exec vite build --watch` | Rebuilds into `dist/` and keeps existing files by default. | `localhost:30000`                   |
| `pnpm exec vite build`         | Creates a distributable package in `dist/`.                | Install the build in Foundry first. |

**Optional symlink setup.** If you want Foundry to serve the built package directly, build once and
link the package directory under `Data/modules/` or `Data/systems/` to your project’s `dist/`. Use
this setup in place of the placeholder directory. You can also copy the build into Foundry each time
you want to test it.

For native hot reload during watch builds, Foundry must see the updated output. Start the watch
build before launching the world and start Foundry with `--hotReload`. Foundry reads the manifest’s
watch settings when the world launches.

## Configuration

### Foundry host and port

The defaults work for a local Foundry instance. To change them, create `.env.foundryvtt.local` in
your project root.

```ini
FOUNDRY_URL=localhost
FOUNDRY_PORT=30000
```

Use a hostname or IP address for `FOUNDRY_URL`. Put the port in `FOUNDRY_PORT`. The plugin merges
files matching `.env.foundryvtt*` and sets Vite’s port to `FOUNDRY_PORT + 1`. Requests outside
`/modules/<id>/` or `/systems/<id>/` go to Foundry.

### Manifest location

| Location                   | Build behavior                                                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Project root (recommended) | A regular build removes `flags.hotReload`. A watch build preserves existing hot reload settings or adds them for detected template and language directories. |
| `public/`                  | Vite copies the manifest unchanged. You manage hot reload settings yourself.                                                                                 |

The examples assume Vite’s default `public/` directory. If you set `publicDir`, use that directory
instead. The plugin derives the source directory from the first folder of `build.lib.entry`. Both
`./src/main.js` and `./src/module/main.ts` use `src/`.

### JavaScript and styles

Declare exactly one nonempty list, `esmodules` for ES modules or `scripts` for a classic script
(UMD). The plugin builds one source entry. By default, the first JavaScript path and first `styles`
path name the outputs. Additional manifest entries do not create extra Vite entry points. Supply any
additional static files under `public/`.

Import CSS, SCSS or Less from your JavaScript entry. The dev server returns an empty stylesheet for
the manifest’s main CSS request so Vite can manage the imported styles. Builds use the `oxc`
minifier with identifier mangling disabled.

If code splitting produces multiple outputs, use `overwrite` with a **project-root manifest**.

```js
foundryVTT({ overwrite: ['css', 'js'] })
```

Pass `'css'`, `'js'` or both. A single output keeps its manifest name. For multiple outputs, Vite
chooses filenames and the plugin rewrites the selected manifest lists. Dynamically imported chunks
and their styles load on demand and stay out of those lists.

## Templates and translations

### Handlebars templates

For a request to `modules/my-module/templates/sheet.hbs`, the dev server looks for
`templates/sheet.hbs` under `public/`, then the source directory, then the project root. It forwards
missing templates and non-`.hbs` requests to Foundry.

Put templates in `public/templates/` to get both live updates in development and automatic copying
to `dist/templates/` during builds. The same copying rule applies to static assets such as images.

### Language files

For example, add this entry to your manifest’s `languages` array.

```json
{ "lang": "en", "name": "English", "path": "lang/en.json" }
```

- **Complete file.** If `public/lang/en.json` exists, it takes precedence and is served and copied
  unchanged. Dotted keys stay literal.
- **Partials.** Otherwise the plugin merges JSON files recursively under `src/lang/en/` into
  `lang/en.json`. For example, `{"Sheet.Title": "Inventory"}` becomes
  `{"Sheet": {"Title": "Inventory"}}`.

For partials, use the manifest path’s parent directory followed by the language code. If the
directory already ends in that code, use it directly. For example, `locale/en/strings.json` reads
from `src/locale/en/`.

## Compendium packs

Builds compile manifest packs with `@foundryvtt/foundryvtt-cli`. For `packs/items`, the plugin looks
in `src/packs/items/` first and then `packs/items/` at the project root. It detects YAML sources
automatically and warns if neither directory exists. To disable compilation, use
`foundryVTT({ buildPacks: false })`.

Pack edits alone do not trigger a watch rebuild. If Foundry holds a pack’s LevelDB lock, watch
builds skip that pack with a warning and continue rebuilding other assets. Stop Foundry and run a
regular build to refresh locked packs. Regular builds fail on locked packs.

## Troubleshooting

| Symptom                                                       | What to check                                                                                                         |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Foundry cannot find the package                               | Check the installed manifest, folder name and package ID. Restart Foundry after installing it.                        |
| The module is enabled but no code runs                        | Open the Vite port and check that the installed manifest requests the same entry path as the project manifest.        |
| Styles do not update                                          | Verify that your entry imports the stylesheet. An empty response for the manifest CSS URL is expected in development. |
| A template works in development but is missing from the build | Move the template into `public/` at the path Foundry requests, without the package prefix.                            |

## Contributing

See the [contributor guide](https://github.com/MatyeusM/vite-plugin-fvtt/blob/main/CONTRIBUTING.md)
for development commands, local Foundry setup and end-to-end tests.

## License

[MIT](LICENSE)
