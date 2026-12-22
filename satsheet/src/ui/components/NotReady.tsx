import { Loader2, AlertTriangle } from '../components/icons';
import { isNotImplemented } from '../lib/safe';

/** Inline state for "module not ready" / computation error. */
export function NotReady({ error, what }: { error?: string | null; what: string }) {
  if (error && !isNotImplemented(error)) {
    return (
      <div className="error-box" role="alert">
        <div className="row">
          <AlertTriangle size={15} />
          <strong>{what} could not be computed</strong>
        </div>
        <pre>{error}</pre>
      </div>
    );
  }
  return (
    <div className="notready">
      <Loader2 size={15} className="spin" />
      {what} {error ? 'module is not available yet.' : 'is computing…'}
    </div>
  );
}
