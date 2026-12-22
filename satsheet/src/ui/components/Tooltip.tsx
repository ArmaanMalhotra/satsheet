import { useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Info } from '../components/icons';

/** Hover tooltip (portal, fixed position). `text` may contain newlines. */
export function Tip({ text, children, className, block }: { text: ReactNode; children: ReactNode; className?: string; block?: boolean }) {
  const [pos, setPos] = useState<{ x: number; y: number; below: boolean } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  if (text === null || text === undefined || text === '') return <>{children}</>;
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const below = r.top < 90;
    setPos({ x: Math.min(Math.max(r.left + r.width / 2, 190), window.innerWidth - 190), y: below ? r.bottom + 6 : r.top - 6, below });
  };
  const Tag = block ? 'div' : 'span';
  return (
    <Tag ref={ref as never} className={className} onMouseEnter={show} onMouseLeave={() => setPos(null)} onFocus={show} onBlur={() => setPos(null)}>
      {children}
      {pos &&
        createPortal(
          <div className="tip" style={{ left: pos.x, top: pos.y, transform: `translate(-50%, ${pos.below ? '0' : '-100%'})` }}>
            {text}
          </div>,
          document.body,
        )}
    </Tag>
  );
}

export function InfoTip({ text, size = 13 }: { text: ReactNode; size?: number }) {
  return (
    <Tip text={text} className="info-dot">
      <Info size={size} aria-label="More info" />
    </Tip>
  );
}
