# Changelog

## Unreleased

### Phase 2: Collage engine (in progress)

- Seven layout generators: grid, justified rows, hero, mosaic, masonry, film strip, scattered polaroids.
- Scoring (crop loss, aspect fit, balance, saliency, coverage, hero fit, overlap) with a diversity pick of the top 6.
- Collage panel: live variant previews, hero choice, lock, swap by drag, shuffle, gap / padding / radius / background.
- Carousel mode (cover, slides, call to action) and panorama carousel.
- Photo analysis worker (focus area, sharpness) for smart crop and hero suggestion.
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
- Initial JS: 158 KB gzipped (budget 300 KB).

### Phase 0: Foundation

- Vite 8 + React 19 + TypeScript 6 (strict) project with ESLint, Prettier, Vitest and Playwright.
- Scene graph types, document helpers, Immer-patch command history (merge, seal, memory cap, serialization), Zustand store.
- Plugin registry for tools, smart features, layout generators and templates.
- Tiny i18n with Ukrainian as the default language.
- GitHub Actions workflow: lint, typecheck, unit tests, E2E, deploy to GitHub Pages.
