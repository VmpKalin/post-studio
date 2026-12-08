# PostStudio

A smart, browser-only editor for social media visuals. Go from a folder of photos, screenshots and code snippets to a ready post for LinkedIn, Telegram, Instagram, YouTube or Threads in minutes.

- **Local-first and private.** Images never leave your device. No accounts, no tracking, no analytics. The only network calls are lazy app chunks and ML models (cached after first use) and AI text features you start yourself with your own API key.
- **Works offline** after the first load (PWA).
- **Non-destructive.** Every layer keeps its source and parameters; nothing is baked until export. Unlimited undo that survives reload.
- Ukrainian UI by default; English is one JSON file away.

## Features

Phase 1 (editor core):

- Open images by file picker, drag and drop or paste; many at once.
- Canvas with zoom, pan, snapping guides, optional rulers, safe zones for Stories / Reels.
- Layers: reorder, hide, lock, rename, group, opacity, blend mode, linked layers across artboards.
- Transform: move, scale, rotate, flip, crop with aspect presets.
- Redaction as live layers: blur, pixelate, solid box.
- Annotation: arrow, rectangle, ellipse, line, highlighter, freehand pen, numbered step badges.
- Text with bundled Cyrillic fonts (Manrope, Inter, Montserrat, Unbounded, JetBrains Mono): outline, background pill, shadow, auto-fit.
- Image adjustments with presets. Post frame: background (solid, gradient, blurred copy), padding, radius, shadow, title, subtitle, handle.
- Format presets for Instagram, LinkedIn, YouTube, Telegram, Threads and custom sizes. Several artboards per document (carousels, same post in many sizes).
- Export PNG, JPEG, WebP with quality and live file size, copy to clipboard, all artboards as zip.
- Projects in IndexedDB with autosave, thumbnails, duplicate, delete, and `.poststudio` file import / export.

Phase 2 (collage engine):

- Seven layout generators (grid, masonry, justified rows, mosaic, hero, film strip, scattered polaroids) for 2 to 20 photos.
- Layouts are scored for crop loss, aspect fit, balance, saliency, coverage and overlap; the panel shows the 6 best distinct variants.
- Smart crop around the detected focus area, hero suggestion, lock a photo in place, swap photos by drag, gap / padding / radius / background.
- Carousel mode (cover, photo slides, call-to-action slide) and panorama carousel (one wide image split across slides).

- Faces (on-device model, after your consent) keep people inside cells and help pick the hero photo.

Phase 3 (smart features, on-device ML):

- Auto-redact assistant (Shift+K): OCR in Ukrainian and English plus detectors for emails, phones, API keys and tokens, `.env` secrets, IBANs, cards, URL tokens, IPs, names and faces. Suggestions appear as boxes you accept or reject one by one or all at once.
- Background removal for a photo (Shift+B), reversible. Auto-enhance (Shift+E). Palette of 5 colors with gradients, WCAG contrast check for every text layer with a one-click fix. Calm-region title placement. 2x upscale with improved scaling (not AI) when an export would be blurry (Shift+U).
- Models load only when you use a feature, after showing their size, and then work offline.

Phase 4 (AI with your own key):

- Settings (Cmd/Ctrl+,): Anthropic key and/or an OpenAI-compatible endpoint, stored only in this browser, with "Delete key". Requests go straight to the provider.
- Before every request you see the exact images and text that will be sent.
- Caption assistant (Cmd/Ctrl+J): 3 hook titles, post text per platform and tone, hashtags, in Ukrainian or simple English, no emoji. Title fitter, alt text, and "Make a post from these photos" (Shift+Cmd/Ctrl+J).
- Experimental local model on WebGPU for titles and hashtags without a key.

Phase 5 (animation and video):

- Timeline (Shift+T) with keyframes for position, scale, rotation and opacity; play with Shift+Space.
- Presets: fade, slide from each side, pop, Ken Burns, typewriter, word by word, counter, highlight sweep, collage cells one by one, carousel auto-slide.
- Export MP4 (H.264 via WebCodecs), WebM, GIF (Shift+Cmd/Ctrl+E) with Reels/Shorts and LinkedIn presets, size estimate and optional music with fades.

Phase 6 (templates and brand kit):

- Brand kit (Shift+Cmd/Ctrl+K): handle, logo, fonts, palette, frame style; applied to every new post.
- 9 built-in templates (Shift+Cmd/Ctrl+T): screenshot with title, event collage, quote card, code snippet card with syntax highlighting, before / after, stat card, meetup announcement, carousel of tips, YouTube thumbnail with cut-out.
- Save any design as your own template with text and photo slots. Batch mode (Shift+Cmd/Ctrl+B): one template, many photos, one zip.

Status and next steps per phase: [CHANGELOG.md](CHANGELOG.md) and [docs/PLAN.md](docs/PLAN.md).

## Run locally

Requires Node 22+.

```bash
npm install
```

```bash
npm run dev
```

Other scripts:

| Script                            | What it does                                                 |
| --------------------------------- | ------------------------------------------------------------ |
| `npm run build`                   | Typecheck and build the static site into `dist/`             |
| `npm run preview`                 | Serve the production build                                   |
| `npm test`                        | Unit tests (Vitest)                                          |
| `npm run e2e`                     | End-to-end and golden image tests (Playwright, builds first) |
| `npm run e2e:update`              | Refresh golden images after an intended visual change        |
| `npm run lint` / `npm run format` | ESLint / Prettier                                            |

First Playwright run needs a browser:

```bash
npx playwright install chromium
```

Golden images live in `tests/e2e/__screenshots__/<platform>/`, because font rendering differs between macOS and Linux. The CI run writes missing Linux goldens and uploads them as the `linux-goldens` artifact; commit that folder once to make CI compare against it.

## Deploy

The repository ships a GitHub Actions workflow (`.github/workflows/deploy.yml`) that lints, typechecks, runs unit and E2E tests, builds with the right base path and deploys to **GitHub Pages**.

1. Push the repository to GitHub.
2. In the repository settings, open Pages and set Source to "GitHub Actions".
3. Push to `main`. The site appears at `https://<user>.github.io/<repo>/`.

**Cloudflare Pages** works too: build command `npm run build`, output directory `dist`, environment variable `BASE_PATH=/`.

The app is a fully static site; any static host works. Set `BASE_PATH` to the sub-path it is served from.

## Architecture in one minute

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for details.

- `src/core` - scene graph types, document helpers, Immer-patch command history, Zustand store, formats, fonts, assets.
- `src/render` - own Canvas 2D renderer: one pure function for screen, export, thumbnails and golden tests.
- `src/editor`, `src/tools` - canvas view, viewport, selection, transform and one folder per tool.
- `src/ui` - panels and dialogs. `src/features` - smart features (post frame, ...).
- `src/collage`, `src/smart` - layout generators, scoring, photo analysis.
- `src/persistence`, `src/export` - IndexedDB projects, autosave, `.poststudio` archives, export pipeline.

Every change is a command: `useEditor.getState().apply(label, (draft) => { ... }, { mergeKey })`. Immer records forward and inverse patches, so undo / redo works for any change you can express as a mutation, and history is serializable.

## Extending

### Add a tool

1. Create `src/tools/<id>/index.ts` exporting an `EditorTool` (see `src/plugins/registry.ts`): `id`, `labelKey`, `icon`, `shortcut`, `group` and pointer handlers. Optional `Overlay` (SVG in artboard coordinates) and `OptionsPanel`.
2. Register it in `src/tools/index.ts`.
3. Add its Ukrainian label to the locale file.

Pointer handlers get artboard coordinates and a `ToolContext` (hit testing, coordinate conversion, cursor). Change the document only through `apply` so the action is undoable.

### Add a layout generator

1. Write a `LayoutGenerator` (see `src/collage/generators.ts`): `generate(input)` returns candidate layouts as cells (photo index + rect in artboard px, optional rotation).
2. Add it to `BUILTIN_GENERATORS`. The scorer ranks it against the others automatically and `suggestLayouts` returns the best distinct variants.
3. Add a test case in `src/collage/collage.test.ts` (the generic tests already check that every photo is placed once and stays inside the canvas).

### Add a smart feature

Create `src/features/<id>/` exporting a `SmartFeature` with a `Panel` or `run`, register it in `src/features/index.ts`. Lazy-load heavy code and models inside `run` or the panel (`import()`), and set `downloadBytes` so the UI can show the size before the first download.

### Add a template

Templates are `TemplateDef` objects registered with `registerTemplate`; `build()` adds layers with `role` slots (`photo-slot`, `title-slot`, ...) so "new from template" only asks for the content.

### Add a language

Copy `src/i18n/locales/uk.json` to `src/i18n/locales/<lang>.json` and translate the values. It appears in the language menu automatically.

## Privacy

- Photos are stored only in this browser's IndexedDB.
- ML models run in the browser. Model files are downloaded once from their official CDNs and cached.
- AI text features (Phase 4) send only what you confirm, directly from your browser to the provider you configure, with your own key stored in this browser's local storage.
