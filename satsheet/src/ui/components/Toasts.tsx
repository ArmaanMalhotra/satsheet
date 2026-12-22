import { useUi } from '../state/ui';
import { CircleAlert, CircleCheck } from '../components/icons';

export function Toasts() {
  const toasts = useUi((s) => s.toasts);
  return (
    <div className="toast-wrap" aria-live="polite">
      {toasts.map((t) => (
        <div className="toast" key={t.id}>
          {t.kind === 'error' ? <CircleAlert size={14} color="#f87171" /> : <CircleCheck size={14} color="#4ade80" />}
          {t.text}
        </div>
      ))}
    </div>
  );
}
