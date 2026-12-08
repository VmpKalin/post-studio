/**
 * Auto-redact scan pipeline over a document target. ML calls are injected (OCR, faces), so the
 * whole flow from words and faces to merged artboard suggestions is unit tested without network.
 */
import type { Id, ImageLayer, Layer, PostDocument } from '@/core/types';
import { flattenArtboard } from '@/core/doc';
import type { FaceBox } from '@/smart/ml/vision';
import { detectInWords, type OcrWord } from './detectors';
import {
  dropCovered,
  existingCovers,
  facesToSuggestions,
  findingsToSuggestions,
  mergeSuggestions,
  type PixelFrame,
  type Suggestion,
} from './suggestions';

export interface ScanTarget {
  artboardId: Id;
  /** Image layer to scan, or null for the whole artboard. */
  layerId: Id | null;
}

export interface ScanOptions {
  text: boolean;
  faces: boolean;
  names: boolean;
}

export interface ScanDeps {
  /** OCR of the target: words in pixels of an image that fills `frame`. Null = nothing to read. */
  readText(): Promise<{ words: OcrWord[]; frame: PixelFrame } | null>;
  /** Faces of an asset, normalized to the full source image. */
  detectFaces(assetId: Id): Promise<FaceBox[]>;
  /** Called before face detection starts (progress UI). */
  onFaces?(): void;
}

export interface ScanResult {
  suggestions: Suggestion[];
  /** Face detection failed for at least one image (text results are still returned). */
  facesFailed: boolean;
}

function visibleInTree(doc: PostDocument, l: Layer): boolean {
  for (let cur: Layer | undefined = l; cur; cur = cur.parentId ? doc.layers[cur.parentId] : undefined) {
    if (!cur.visible) return false;
  }
  return true;
}

/** Image layers whose faces are scanned: the target layer, or every visible image on the artboard. */
export function imageLayersFor(doc: PostDocument, target: ScanTarget): ImageLayer[] {
  if (target.layerId) {
    const l = doc.layers[target.layerId];
    return l?.type === 'image' ? [l] : [];
  }
  return flattenArtboard(doc, target.artboardId)
    .map((id) => doc.layers[id])
    .filter((l): l is ImageLayer => !!l && l.type === 'image' && visibleInTree(doc, l));
}

/** OCR word box padding in analyzed pixels, so redaction fully covers glyphs. */
export const WORD_PAD = 4;

export async function scan(
  doc: PostDocument,
  target: ScanTarget,
  opts: ScanOptions,
  deps: ScanDeps,
): Promise<ScanResult> {
  const found: Suggestion[] = [];
  let facesFailed = false;
  if (opts.text) {
    const read = await deps.readText();
    if (read) {
      const findings = detectInWords(read.words, { names: opts.names, pad: WORD_PAD });
      found.push(...findingsToSuggestions(findings, read.frame));
    }
  }
  if (opts.faces) {
    const layers = imageLayersFor(doc, target);
    if (layers.length) deps.onFaces?.();
    for (const layer of layers) {
      try {
        const faces = await deps.detectFaces(layer.assetId);
        found.push(...facesToSuggestions(faces, layer));
      } catch {
        facesFailed = true;
        break;
      }
    }
  }
  const suggestions = dropCovered(mergeSuggestions(found), existingCovers(doc, target.artboardId));
  return { suggestions, facesFailed };
}
