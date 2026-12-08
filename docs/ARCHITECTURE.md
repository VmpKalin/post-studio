# PostStudio architecture

PostStudio is a static, local-first web app. Everything (decode, edit, render, export, ML) runs in the browser. There is no backend. The only network calls after first load are (a) lazy chunks / ML models fetched once and cached by the service worker, and (b) AI text calls the user starts explicitly with his own API key.

## Library choices

| Concern               | Choice                                                                                   | Why                                                                                                                                         |
| --------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Build                 | Vite 8 (Rolldown)                                                                        | Fast dev server, code splitting, worker bundling, static output for Pages.                                                                  |
| UI                    | React 19 + TypeScript 6.0 (strict)                                                       | Familiar, typed. TS is pinned to 6.0.x because typescript-eslint 8.x supports `<6.1`; TS 7 (native) is not yet supported by the lint stack. |
| State                 | Zustand 5                                                                                | Tiny (~1 KB), works outside React (tools, workers glue, tests).                                                                             |
| Undo/redo             | Immer 11 `produceWithPatches`                                                            | Every change yields forward and inverse JSON patches, so each command is serializable and history can survive reload.                       |
| Canvas layer          | **Own Canvas 2D renderer** (no Konva/Fabric/Pixi)                                        | See below.                                                                                                                                  |
| Persistence           | `idb` 8 (IndexedDB)                                                                      | Small promise wrapper, typed stores. Projects, assets (Blobs), history, thumbnails.                                                         |
| Zip                   | fflate                                                                                   | Fast, small, sync and async zip, works in workers. Used for `.poststudio` files and "export all artboards".                                 |
| i18n                  | Own 1 KB `t()` with JSON dictionaries                                                    | i18next is ~40 KB; we only need lookup, interpolation and simple plurals. A new language is one JSON file in `src/i18n/locales/`.           |
| Icons / stickers      | lucide (vanilla icon nodes) + lucide-react                                               | Tree-shakeable. Vanilla nodes are drawn onto the canvas as stickers.                                                                        |
| Fonts                 | `@fontsource-variable/*` (Manrope, Inter, Montserrat, Unbounded, JetBrains Mono)         | Self-hosted woff2 with Cyrillic subsets, precached for offline.                                                                             |
| PWA                   | vite-plugin-pwa 2 (Workbox)                                                              | Precache app shell and fonts, runtime-cache lazy model files.                                                                               |
| Unit tests            | Vitest 5                                                                                 | Same transform pipeline as Vite.                                                                                                            |
| E2E + golden          | Playwright 1.65                                                                          | Real browsers; `toHaveScreenshot` gives pixel diff with tolerance for golden images.                                                        |
| ML (Phase 2-3, lazy)  | MediaPipe Tasks Vision (face detection), tesseract.js 7 (OCR), @imgly/background-removal | All run in workers, downloaded on first use only.                                                                                           |
| Video (Phase 5, lazy) | mediabunny (WebCodecs + MP4/WebM muxing), MediaRecorder fallback, gifenc                 | Modern, maintained, pure TS.                                                                                                                |

### Why our own Canvas 2D renderer

1. **Effect layers need what is below them.** Blur / pixelate / redact regions sample the already composited pixels under them. With our own compositing loop that is a `getImageData` of the current target. In Konva or Fabric this needs cache/filters hacks per node and breaks with groups and blend modes.
2. **One renderer for screen, export, thumbnails and golden tests.** `renderArtboard(ctx, doc, artboardId, opts)` is a pure function over the scene graph. It runs on a visible canvas (proxy bitmaps), an `OffscreenCanvas` at full resolution (export) or a tiny canvas (thumbnails). No framework scene to keep in sync.
3. **Bundle budget.** Konva is ~150 KB min, Fabric more. The editor shell must stay under 300 KB of JS before lazy chunks.
4. **Worker friendly.** The renderer only uses `CanvasRenderingContext2D` APIs that also exist on `OffscreenCanvasRenderingContext2D`, so it can move into a worker later.

The cost is that we write selection handles, snapping and hit testing ourselves. They are small and isolated in `src/editor/interaction`.

## Data model (non-destructive scene graph)

Defined in `src/core/types.ts`. Summary:

```
PostDocument
  id, name, version, createdAt, updatedAt
  settings: { handle }
  artboards: Artboard[]            // order = artboard strip order
  layers: Record<LayerId, Layer>   // normalized; tree via children/parentId
  assets: Record<AssetId, AssetMeta>

Artboard
  id, name, formatId, width, height
  background: Fill                 // solid | linear | radial | blurred image
  children: LayerId[]              // bottom -> top

Layer (common)
  id, type, name, artboardId, parentId (group id or null)
  visible, locked, opacity, blendMode
  transform: { x, y, width, height, rotation, flipX, flipY }   // artboard px, rotation about box center
  linkId?                          // same linkId on several artboards = linked layer
  role?                            // e.g. 'frame-title', used by tools that regenerate layers

Layer types
  image   assetId, crop (normalized source rect), adjustments, cornerRadius, shadow, stroke
  shape   kind: rect | ellipse | line | arrow | path | highlighter | badge, fill, stroke, points, badge number
  text    text, font, size, weight, color, align, lineHeight, letterSpacing, outline, pill, shadow, autoFit
  sticker iconId, color, strokeWidth
  group   children: LayerId[]
  effect  kind: blur | pixelate | redact, amount, color, shape: rect | ellipse
  mask    shape: rect | ellipse | path; clips the siblings above it inside its parent
```

Rules:

- Nothing is baked. Image layers keep `assetId` plus parameters; adjusted pixels live only in a runtime cache keyed by `(assetId, quality, adjustments)`.
- Transforms are in **artboard space** for every layer, also inside groups. A group is a logical container: its bounds are the union of its children. Moving or rotating a group transforms its children. This keeps the renderer and hit testing flat and simple.
- Linked layers: an update command on a layer with `linkId` also applies the same content props (not transform) to every layer with that `linkId`.
- Coordinates use artboard pixels at 1:1 export scale. Export at 2x just scales the context.

## Commands and history

`src/core/history.ts`

```ts
interface Command { label: string; do(doc): doc; undo(doc): doc; }
class PatchCommand implements Command   // forward + inverse Immer patches, JSON serializable
```

- All edits go through `store.apply(label, recipe, { mergeKey })`. The recipe mutates an Immer draft; Immer returns patches and inverse patches; a `PatchCommand` is pushed.
- `mergeKey` coalesces continuous gestures (drag, slider) into one undo step within 800 ms.
- History is capped by estimated memory (JSON size of patches, default 32 MB) and entry count; oldest entries drop first.
- History is saved with the project in IndexedDB and restored on reload.

## Runtime state (Zustand)

`src/core/store.ts` holds `doc`, `history`, `selection`, `activeArtboardId`, `activeToolId`, `viewport` (zoom, pan), and UI flags (theme, panels, dialogs). UI state is not in history.

## Assets and memory

`src/core/assets.ts`

- On import, each file is stored as a Blob in IndexedDB (`assets` store) and decoded in a worker into a **proxy** `ImageBitmap` (long side max 2048 px). The editor only ever draws proxies.
- Full resolution bitmaps are decoded on demand for export and closed right after.
- Object URLs are revoked, bitmaps are `close()`d when a project closes or an asset is unused.

## Rendering pipeline

`src/render/`

```
prepareArtboard(doc, artboardId, quality, { scale }?) : Promise<release: () => void>  // async: decode, fonts, adjusted images (worker); call release() in finally
renderToCanvas(doc, artboardId, { scale, quality }) : Promise<OffscreenCanvas | HTMLCanvasElement>  // prepare + render + release
renderArtboard(ctx, doc, artboardId, opts) : void          // sync: composite using caches
```

- Editor: render with proxies; if an adjusted image is not cached yet the plain image is drawn and a re-render is scheduled when the worker result arrives.
- Export: `await prepareArtboard(..., 'full')`, then render into an `OffscreenCanvas`, then `convertToBlob` (PNG / JPEG / WebP, quality).
- Compositing order per container: background, then children bottom to top. `effect` layers read the current target pixels in their region. `mask` layers start an offscreen sub-target for following siblings and clip it with `destination-in`. Groups with opacity < 1 or a non-normal blend mode render to an offscreen sub-target.

## Plugin-style extension points

`src/plugins/registry.ts`

```ts
registerTool(tool: EditorTool)                 // canvas tools: select, hand, crop, text, shapes, redaction, ...
registerFeature(feature: SmartFeature)         // one-shot features: frame, auto-enhance, auto-redact, palette, ...
registerLayoutGenerator(gen: LayoutGenerator)  // collage engine (Phase 2)
registerTemplate(tpl: TemplateDef)             // Phase 6
registerDialog({ id, Component })              // modal opened with setUi({ dialog: id })
registerMenuItem({ id, labelKey, section, run })   // top bar "Smart actions" menu: create / smart / ai / motion
registerBottomPanel({ id, Component })         // docked above the artboard strip (animation timeline)
registerDocInitializer(doc => doc)             // first launch and "new project" (brand kit defaults)
```

`SmartFeature.placement` decides where a panel appears: `artboard` (nothing selected), `image` / `text` (exactly one layer of that type selected), `global` (no panel: menu items, dialogs, shortcuts). Helper tools that a feature activates (for example the redaction assistant overlay) register with `hidden: true` and stay out of the tool rail.

Each module has one entry point `src/features/<module>/index.ts` with a `register<Module>()` function called from `src/features/index.ts`. Entry points import only icons, `React.lazy` panels and small definition objects; heavy code (ML runtimes, SDKs, encoders) loads with dynamic `import()` on first use.

### ML models

`src/smart/ml/models.ts` is the single gate for model downloads: `ensureModelConsent(spec)` shows the name, purpose and download size once per model, `fetchModelFile(url)` streams it into the Cache API (offline after first use; the service worker runtime cache covers production too). Models and wasm runtimes come from official CDNs straight into the browser; images are processed on the device and never uploaded.

### AI (bring your own key)

Keys live only in this browser's localStorage, with a delete button. Requests go straight from the browser to the provider (Anthropic SDK with browser mode, or an OpenAI-compatible endpoint that allows CORS). Every request that includes images or text first shows exactly what will be sent and waits for confirmation.

### Animation

Animation is data on layers (`LayerBase.anim`: keyframes with values relative to the static layer) and artboards (`Artboard.timeline`). `animateDocument(doc, artboardId, t)` derives a plain document for time `t`, which the unchanged renderer draws; the canvas uses it while `ui.previewTime` is set, and the video exporter renders frames the same way.

Each tool lives in `src/tools/<id>/` and exports a definition object (`id`, label key, icon, shortcut, pointer handlers, optional overlay and options panel). The core never imports a specific tool; `src/tools/index.ts` registers the built-in set. Adding a tool = one folder + one line in that index.

## Persistence

`src/persistence/`

- IndexedDB `poststudio` with stores: `projects` (document JSON + meta), `thumbs` (small JPEG Blob), `assets` (Blob + meta), `history` (serialized commands).
- Autosave: debounced 800 ms after the last change; thumbnail regenerated at most every 5 s.
- `.poststudio` file = zip: `project.json`, `history.json`, `assets/<assetId>` (original bytes).

## Export

`src/export/`

- `computeExportSize(artboard, { scale })` returns pixel size; tested.
- Formats: PNG, JPEG, WebP with quality, live file size preview (debounced trial encode), copy to clipboard (PNG), export all artboards as zip.

## Offline / PWA

Service worker precaches the app shell, lazy chunks and fonts. Model files (Phase 2+) are cached on first use with a CacheFirst runtime rule, after showing the download size.

## i18n

`src/i18n/` - `t(key, params)` with nested JSON dictionaries. Ukrainian (`uk.json`) is the default and the source of truth; `en.json` mirrors it and loads lazily. Plurals use `Intl.PluralRules` (`one` / `few` / `many` / `other`). During parallel work a module may keep strings in `src/i18n/parts/<module>.json` and `<module>.en.json`; they are deep-merged at runtime and folded into the locale files at integration.

## Directory map

```
src/
  core/        types, doc helpers, history, store, formats, assets, ids
  render/      renderer (fills, image, text, shapes, effects, masks, stickers)
  imaging/     pixel ops (adjustments, blur, pixelate), worker + RPC
  editor/      canvas view, viewport, interaction (selection, transform, snapping)
  tools/       one folder per tool
  features/    one folder per feature module (frame, collage, autoredact, imagetools, ai, animation, templates)
  collage/     layout generators, scoring, apply
  smart/       on-device analysis: detectors, color, ML model loader and models
  ai/          provider clients, prompts, key storage (Phase 4)
  animation/   keyframe evaluation, presets, video export (Phase 5)
  templates/   template library, brand kit, highlighter (Phase 6)
  ui/          React panels and dialogs
  persistence/ IndexedDB, autosave, .poststudio archive
  export/      export pipeline
  i18n/        t() and locale JSON
  plugins/     registry
tests/e2e/     Playwright flows and golden images
```
