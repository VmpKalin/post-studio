# PostStudio plan

Each phase ends with a working, deployed app. Work is split into modules with one owner each; the lead owns `src/core`, `src/plugins`, integration and docs.

## Phase 0: Foundation (lead)

- [x] Library research, ARCHITECTURE.md, PLAN.md
- [x] Vite + React + TS strict, ESLint, Prettier, Vitest, Playwright
- [x] Core types, document helpers, PatchCommand history, Zustand store
- [x] Plugin registry, i18n, theme tokens, app shell layout (tools / canvas / properties / top bar)
- [x] Minimal renderer contract so all modules can work in parallel

## Phase 1: Editor core (MVP)

Parallel modules:

| Module                        | Owner   | Scope                                                                                                                                                                                                                                               |
| ----------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Render + imaging              | agent A | Full renderer: fills, images with crop/radius/shadow/adjustments, text (outline, pill, shadow, auto-fit), shapes, arrows, badges, highlighter, stickers, effect layers (blur, pixelate, redact), masks, blend modes. Adjustment worker.             |
| Canvas + tools                | agent B | Viewport zoom/pan, selection, transform handles (move, scale, rotate), snapping guides, crop tool with aspect presets, annotation tools, redaction tools, text tool, keyboard nudging.                                                              |
| Panels + UI                   | agent C | Layers panel, properties panels per layer type, top bar, format picker + safe zones, post frame feature, image adjust presets, export dialog, shortcut sheet, theme toggle, empty state.                                                            |
| Persistence + assets + export | agent D | Asset ingest (picker, drop, paste, multi), proxy decode worker, IndexedDB projects, autosave, project list, duplicate/delete, `.poststudio` import/export, history persistence, export pipeline (PNG/JPEG/WebP, size preview, clipboard, zip), PWA. |
| Quality                       | lead    | Unit tests (history, serialization, export sizing), Playwright E2E, CI, GitHub Pages deploy.                                                                                                                                                        |

Status: done. Deploy workflow is ready; the GitHub repository is not created yet.

## Phase 2: Collage engine

Status: done (generators, scoring, panel, face-aware smart crop, carousel, panorama, golden layouts).

- Layout generators: grid, justified rows, hero + thumbs, BSP mosaic, masonry, scattered polaroid, filmstrip / before-after.
- Scoring (crop loss, aspect match, balance, saliency containment), top 6 distinct variants.
- Smart crop (face + saliency, lazy model in worker), hero suggestion.
- Controls: gap, padding, radius, background, shuffle, swap by drag, lock cell, regenerate.
- Carousel mode (K slides, cover + CTA), panorama carousel.
- Golden tests for layouts.

## Phase 3: Smart features (in-browser ML)

Status: done. Background removal quality on real portraits still needs a manual check.

- Auto-redact assistant (OCR + regex detectors + faces), accept/reject suggestions.
- Background removal, auto-enhance, palette + WCAG contrast, calm-region title placement, optional 2x upscale.

## Phase 4: AI text and vision (BYO key)

Status: done. Verified with a mocked provider; a real call with your key is the remaining manual check.

- Key settings (local storage only, delete button), send preview.
- Caption assistant, title fitter, alt text, "make a post from these photos", optional WebGPU local LLM.

## Phase 5: Animation and video

Status: done. MP4 depends on the browser having an H.264 encoder (Chrome, Edge, Safari); otherwise WebM.

- Per-artboard timeline, keyframes, presets, preview.
- MP4 via WebCodecs + mediabunny, WebM fallback, GIF, audio track.

## Phase 6: Templates and brand kit

Status: done.

- Brand kit, built-in templates, user templates with slots, batch mode.
