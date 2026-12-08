/**
 * In-place text editor: a <textarea> positioned over the text layer, matching font, size, zoom and rotation.
 * The layer itself is hidden from the canvas render while editing.
 */
import { useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { fontCss } from '@/core/fonts';
import { isMac } from '@/core/shortcuts';
import { useEditor } from '@/core/store';
import { useT } from '@/i18n';
import { useCanvasUi } from './canvasStore';
import { commitTextEdit, fittedHeight, setEditingText } from './textEdit';

export function TextEditor() {
  const t = useT();
  const te = useCanvasUi((s) => s.textEdit);
  const vp = useEditor((s) => s.viewport);
  const ref = useRef<HTMLTextAreaElement>(null);
  const editingId = te?.layer.id;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !editingId) return;
    el.focus({ preventScroll: true });
    const n = el.value.length;
    el.setSelectionRange(n, n);
  }, [editingId]);

  if (!te) return null;
  const l = te.layer;
  const tr = l.transform;
  const z = vp.zoom;
  const h = Math.max(fittedHeight(l), tr.height);
  const style: CSSProperties = {
    left: vp.panX + tr.x * z,
    top: vp.panY + tr.y * z,
    width: tr.width * z,
    height: h * z,
    transformOrigin: `${(tr.width * z) / 2}px ${(tr.height * z) / 2}px`,
    transform: `rotate(${tr.rotation}deg) scale(${tr.flipX ? -1 : 1}, ${tr.flipY ? -1 : 1})`,
    fontFamily: fontCss(l.fontFamily),
    fontSize: l.fontSize * z,
    fontWeight: l.fontWeight,
    fontStyle: l.italic ? 'italic' : 'normal',
    lineHeight: l.lineHeight,
    letterSpacing: l.letterSpacing * z,
    textAlign: l.align,
    textTransform: l.uppercase ? 'uppercase' : 'none',
    color: l.color,
    caretColor: l.color,
    opacity: l.opacity,
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation();
    const mod = isMac ? e.metaKey : e.ctrlKey;
    if (e.key === 'Escape' || (e.key === 'Enter' && mod)) {
      e.preventDefault();
      commitTextEdit();
    }
  };

  return (
    <textarea
      ref={ref}
      data-cv-ui=""
      className="ps-cv-text"
      style={style}
      value={l.text}
      placeholder={t('editor.text.placeholder')}
      aria-label={t('editor.text.label')}
      spellCheck={false}
      onChange={(e) => setEditingText(e.target.value)}
      onBlur={() => commitTextEdit()}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => e.stopPropagation()}
    />
  );
}
