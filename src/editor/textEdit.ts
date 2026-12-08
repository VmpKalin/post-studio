/**
 * In-place text editing. The working copy lives in the canvas store; the document changes once, on commit.
 */
import { addLayer, removeLayers, updateLayer } from '@/core/ops';
import { useEditor } from '@/core/store';
import type { Id, TextLayer } from '@/core/types';
import { t } from '@/i18n';
import { canvasUi, setCanvasUi } from './canvasStore';
import { layoutText } from '@/render/text';
import { shiftSpans } from '@/render/textSpans';

/** Start editing a new (not yet added) text layer. */
export function beginNewText(layer: TextLayer, thenSelect = true): void {
  commitTextEdit();
  setCanvasUi({ textEdit: { layer, isNew: true, thenSelect } });
  useEditor.getState().setUi({ editingLayerId: layer.id });
}

/** Start editing an existing text layer. */
export function beginTextEdit(id: Id): boolean {
  const l = useEditor.getState().doc.layers[id];
  if (!l || l.type !== 'text' || l.locked) return false;
  commitTextEdit();
  setCanvasUi({ textEdit: { layer: structuredClone(l), isNew: false, thenSelect: false } });
  const s = useEditor.getState();
  s.select([id]);
  s.setUi({ editingLayerId: id });
  return true;
}

/** Update the working text while typing. */
export function setEditingText(text: string): void {
  const te = canvasUi().textEdit;
  if (!te) return;
  setCanvasUi({ textEdit: { ...te, layer: { ...te.layer, text } } });
}

/** Height a text layer should get for its text (unless it auto-fits a fixed box). */
export function fittedHeight(l: TextLayer): number {
  if (l.autoFit) return l.transform.height;
  // Same wrapping as the renderer, so the box always matches what is drawn.
  return Math.max(Math.ceil(layoutText(l).height), Math.ceil(l.fontSize * l.lineHeight));
}

let committing = false;

/** Finish editing: write the text into the document (or drop an empty new layer). */
export function commitTextEdit(): void {
  const te = canvasUi().textEdit;
  if (!te || committing) return;
  committing = true;
  try {
    setCanvasUi({ textEdit: null });
    const s = useEditor.getState();
    if (s.ui.editingLayerId === te.layer.id) s.setUi({ editingLayerId: null });
    const text = te.layer.text;
    const empty = !text.trim();
    if (te.isNew) {
      if (!empty) {
        const layer: TextLayer = {
          ...te.layer,
          name: text.trim().slice(0, 24),
          transform: { ...te.layer.transform, height: fittedHeight(te.layer) },
        };
        s.apply(t('editor.history.addText'), (d) => addLayer(d, layer));
        s.select([layer.id]);
      }
      if (te.thenSelect && s.activeToolId !== 'select') s.setTool('select');
      return;
    }
    const cur = s.doc.layers[te.layer.id];
    if (!cur || cur.type !== 'text') return;
    if (empty) {
      s.apply(t('editor.history.delete'), (d) => removeLayers(d, [cur.id]));
      return;
    }
    if (text === cur.text) return;
    const autoName = cur.name === cur.text.trim().slice(0, 24) || cur.name === t('names.text');
    // Color runs (code highlighting) follow the edit: spans after the change shift, a span around it grows.
    const spans = cur.spans?.length ? shiftSpans(cur.spans, cur.text, text) : undefined;
    const patch: Partial<TextLayer> = spans ? { text, spans } : { text };
    if (autoName) patch.name = text.trim().slice(0, 24);
    const next = { ...cur, ...patch };
    s.apply(t('editor.history.editText'), (d) => {
      updateLayer<TextLayer>(d, cur.id, patch);
      const l = d.layers[cur.id];
      if (l && l.type === 'text' && !l.autoFit) l.transform.height = fittedHeight(next);
    });
  } finally {
    committing = false;
  }
}

/** Abort editing without changes. */
export function cancelTextEdit(): void {
  const te = canvasUi().textEdit;
  if (!te) return;
  setCanvasUi({ textEdit: null });
  const s = useEditor.getState();
  if (s.ui.editingLayerId === te.layer.id) s.setUi({ editingLayerId: null });
}
