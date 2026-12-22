import { useEffect, type ReactNode } from 'react';
import { create } from 'zustand';
import { X } from '../components/icons';

/* ---------- Imperative confirm() ---------- */
interface ConfirmReq {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}
const useConfirmStore = create<{ req: ConfirmReq | null }>(() => ({ req: null }));

export function confirmDialog(opts: Omit<ConfirmReq, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => useConfirmStore.setState({ req: { ...opts, resolve } }));
}

export function ConfirmHost() {
  const req = useConfirmStore((s) => s.req);
  useEffect(() => {
    if (!req) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(false);
      if (e.key === 'Enter') close(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  if (!req) return null;
  function close(ok: boolean) {
    req?.resolve(ok);
    useConfirmStore.setState({ req: null });
  }
  return (
    <div className="overlay" onMouseDown={() => close(false)}>
      <div className="dialog" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-body">
          <h2>{req.title}</h2>
          {req.body && <p>{req.body}</p>}
        </div>
        <div className="dialog-actions">
          <button className="btn" onClick={() => close(false)}>
            Cancel
          </button>
          <button className={`btn ${req.danger ? 'btn-primary danger-bg' : 'btn-primary'}`} autoFocus onClick={() => close(true)}>
            {req.confirmLabel ?? 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Drawer ---------- */
export function Drawer({ title, onClose, children, footer, width }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <>
      <div className="overlay" style={{ background: 'rgba(15,23,42,0.18)' }} onMouseDown={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" style={width ? { width } : undefined}>
        <div className="drawer-header">
          <h2 className="grow">{title}</h2>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-footer">{footer}</div>}
      </aside>
    </>
  );
}
