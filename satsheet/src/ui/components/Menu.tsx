import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Click-to-open dropdown menu. `children` receives a close() callback. */
export function MenuButton({
  label,
  children,
  align = 'left',
  className = 'btn',
  title,
  testId,
}: {
  label: ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
  className?: string;
  title?: string;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-flex' }}>
      <button className={className} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} title={title} data-testid={testId}>
        {label}
      </button>
      {open && (
        <div className="menu" role="menu" style={{ top: 'calc(100% + 4px)', [align]: 0 }}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MenuItem({ icon, children, onClick, kbd, testId }: { icon?: ReactNode; children: ReactNode; onClick: () => void; kbd?: string; testId?: string }) {
  return (
    <button className="menu-item" role="menuitem" onClick={onClick} data-testid={testId}>
      {icon}
      <span>{children}</span>
      {kbd && <span className="kbd">{kbd}</span>}
    </button>
  );
}
