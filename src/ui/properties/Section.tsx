import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

interface SectionProps {
  title: string;
  children: ReactNode;
  /** Persisted open state key; when set the section can collapse. */
  id?: string;
  defaultOpen?: boolean;
  actions?: ReactNode;
}

function readOpen(id: string, def: boolean): boolean {
  try {
    const v = localStorage.getItem(`ps.section.${id}`);
    return v === null ? def : v === '1';
  } catch {
    return def;
  }
}

/** Properties section with an optional collapse toggle. */
export function Section({ title, children, id, defaultOpen = true, actions }: SectionProps) {
  const [open, setOpen] = useState(() => (id ? readOpen(id, defaultOpen) : true));
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(`ps.section.${id}`, next ? '1' : '0');
    } catch {
      /* ignore */
    }
  };
  return (
    <section className="ps-section ps-ui-props__section">
      <div className="ps-ui-props__head">
        {id ? (
          <button type="button" className="ps-ui-props__toggle" aria-expanded={open} onClick={toggle}>
            {open ? (
              <ChevronDown size={14} aria-hidden="true" />
            ) : (
              <ChevronRight size={14} aria-hidden="true" />
            )}
            <h3 className="ps-section__title">{title}</h3>
          </button>
        ) : (
          <h3 className="ps-section__title">{title}</h3>
        )}
        {actions && <div className="ps-ui-props__actions">{actions}</div>}
      </div>
      {open && <div className="ps-ui-props__body">{children}</div>}
    </section>
  );
}

/** Label + control row. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ps-row ps-ui-props__field">
      <span className="ps-label ps-ui-props__flabel">{label}</span>
      <div className="ps-ui-props__fctl">{children}</div>
    </div>
  );
}
