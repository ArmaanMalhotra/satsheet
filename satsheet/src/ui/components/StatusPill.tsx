import type { CheckStatus } from '../../model/types';
import { CircleCheck, CircleAlert, CircleX, CircleDashed, CircleHelp } from '../components/icons';

const LABEL: Record<CheckStatus, string> = { pass: 'Pass', warn: 'Warn', fail: 'Fail', error: 'Error', unchecked: 'Unchecked' };

export function StatusPill({ status, compact }: { status: CheckStatus; compact?: boolean }) {
  const Icon = status === 'pass' ? CircleCheck : status === 'warn' ? CircleAlert : status === 'fail' ? CircleX : status === 'error' ? CircleHelp : CircleDashed;
  return (
    <span className={`pill pill-${status}`} data-status={status}>
      <Icon size={12} strokeWidth={2.4} />
      {!compact && LABEL[status]}
    </span>
  );
}

export const STATUS_COLOR: Record<CheckStatus, string> = {
  pass: 'var(--pass)',
  warn: 'var(--warn)',
  fail: 'var(--fail)',
  error: 'var(--error)',
  unchecked: 'var(--unchecked)',
};
