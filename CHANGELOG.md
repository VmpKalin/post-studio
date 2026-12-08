# Changelog

## Unreleased

### Phase 6: Templates and brand kit

- Brand kit stored only in this browser, applied to new posts through a document initializer and used by all templates.
- Nine built-in templates with text and photo slots, adapting to square, 4:5, 9:16 and 16:9; gallery with live previews and a form that asks only for the content.
- Code snippet card: own tokenizer for 13 languages with auto-detect, rendered with colored text spans (new renderer support).
- Own templates saved locally with slots, rename, delete, export and import. Batch mode builds one design per photo off-screen and exports a zip.

### Phase 5: Animation and video

- Keyframes relative to the static layer, easing, and `animateDocument` that the unchanged renderer draws; preview in the editor canvas.
- Presets: fade, slides, pop, Ken Burns, typewriter, word reveal, counter, highlight sweep, collage cells one by one, carousel auto-slide.
- Timeline panel with draggable keyframes, scrubbing and play / pause.
- Export MP4 (H.264 + AAC via WebCodecs and mediabunny), WebM (VP9 / VP8, or MediaRecorder fallback), GIF (gifenc, shared palette); music track with volume and fades.

### Phase 4: AI with your own key

- Anthropic (official SDK in browser mode, Claude Opus 5.5 by default, structured JSON output, adaptive thinking, server-side fallback for refusals on Opus and Sonnet) and OpenAI-compatible endpoints.
- Send preview before every request; keys only in localStorage with delete buttons; emoji stripped from all model output.
- Caption assistant, title fitter checked against real text layout, alt text per artboard, "Make a post from these photos".
- Experimental local LLM (Qwen2.5 1.5B via web-llm on WebGPU), downloaded only after consent and kept out of the offline precache.

### Phase 3: Smart features

- Shared model loader with a one-time consent prompt showing the download size; models cached for offline use.
- Auto-redact assistant: tesseract.js OCR (Ukrainian + English), detectors tuned for code and terminal screenshots (prefixed `.env` keys, auth headers, passwords in URLs, OCR-lost underscores), MediaPipe face detection; accept / reject on the canvas, one undo step.
- Background removal (MediaPipe selfie multiclass), auto-enhance, palette with gradients, WCAG contrast check and fix, calm-region title placement, non-ML 2x upscale; all reversible.

### Phase 2: Collage engine

- Seven layout generators: grid, justified rows, hero, mosaic, masonry, film strip, scattered polaroids.
- Scoring (crop loss, aspect fit, balance, saliency, coverage, hero fit, overlap) with a diversity pick of the top 6.
- Collage panel: live variant previews, hero choice, lock, swap by drag, shuffle, gap / padding / radius / background.
- Carousel mode (cover, slides, call to action) and panorama carousel.
- Photo analysis worker (focus area, sharpness) and on-device face detection for smart crop and hero suggestion.
- Golden snapshots of every generator's best layout.
- Fix: layout generators were never registered in the app, so the panel showed no variants. They now register on first use.
- Fix: applying a collage replaces the plain copy of an imported photo instead of leaving it on top.
- Scoring now penalizes overlapping cells and empty canvas, so clean layouts rank above scattered ones.

### Phase 1: Editor core

- Canvas 2D renderer with effects (blur, pixelate, redact box), masks, image adjustments, text layout with Cyrillic fonts, stickers.
- Editor canvas: zoom, pan, selection with handles, snapping guides, rulers, safe zones, in-place text editing.
- 14 tools: select, hand, crop, rectangle, ellipse, line, arrow, pen, highlighter, numbered badge, blur, pixelate, redact, text, plus a sticker picker.
- Panels: toolbar, properties (common, text, image, effect, shape), layers tree (reorder, group, lock, hide, rename), artboard strip with thumbnails.
- Post frame feature with presets; the frame keeps existing annotations aligned when it refits the photo.
- Artboards with format presets, linked layers across artboards (sizes scale with the artboard).
- Projects in IndexedDB with autosave, thumbnails, duplicate, delete, `.poststudio` zip import and export; history survives reload.
- Export PNG / JPEG / WebP with live size estimate, clipboard copy, all artboards as zip.
- Every action has a shortcut (layout independent via `KeyboardEvent.code`); cheat sheet on `?`.
- Ukrainian UI with localized default layer names; English dictionary.
- PWA with an update prompt instead of a silent reload.
- Tests: 263 unit tests; Playwright E2E for "open, redact, text, frame, export PNG" and "5 photos, collage, export zip", with golden images per platform.
- Initial JS: 158 KB gzipped after Phase 1, 178 KB after Phase 6 (budget 300 KB).

### Phase 0: Foundation

- Vite 8 + React 19 + TypeScript 6 (strict) project with ESLint, Prettier, Vitest and Playwright.
- Scene graph types, document helpers, Immer-patch command history (merge, seal, memory cap, serialization), Zustand store.
- Plugin registry for tools, smart features, layout generators and templates.
- Tiny i18n with Ukrainian as the default language.
- GitHub Actions workflow: lint, typecheck, unit tests, E2E, deploy to GitHub Pages.
