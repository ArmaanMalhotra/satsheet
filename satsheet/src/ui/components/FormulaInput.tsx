/**
 * FormulaInput: an expression text field with live evaluation (via the engine's evaluateExpression)
 * and reference autocomplete from evaluation.references.
 *
 * - Enter / blur commits (onCommit), Escape reverts.
 * - Typing an identifier opens a dropdown of matching references; ↑/↓ to move, Tab/Enter to accept.
 *   If the text is already a valid formula ("9600 bit/s", "battery.mass") nothing is preselected, so
 *   Enter/Tab keep exactly what was typed instead of swapping in a suggestion.
 */
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { RefInfo } from '../../model/types';
import { evaluateExpression } from '../../engine';
import { useDerived } from '../state/derived';
import { fmtQ } from '../lib/format';

export type EvalResult = { si: number; unit: string } | { error: string } | null;

export function useExpressionPreview(expr: string): EvalResult {
  const { project, ext } = useDerived();
  const deferred = useDeferredValue(expr);
  return useMemo(() => {
    if (!deferred.trim()) return null;
    try {
      return evaluateExpression(deferred, project, ext);
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [deferred, project, ext]);
}

interface Props {
  value: string;
  onCommit: (v: string) => void;
  /** Called on every keystroke (for live previews in builders). */
  onDraft?: (v: string) => void;
  displayUnit?: string;
  placeholder?: string;
  variant?: 'field' | 'cell';
  autoFocus?: boolean;
  /** Initial text when entering edit mode by typing a character (cell variant). */
  initialDraft?: string;
  onCancel?: () => void;
  /** Called after commit with how the user left: Enter/Tab/blur. */
  onDone?: (how: 'enter' | 'tab' | 'shift-tab' | 'blur' | 'escape') => void;
  showResult?: boolean;
  testId?: string;
  ariaLabel?: string;
  hideErrorText?: boolean;
}

const IDENT_RE = /[A-Za-z_][A-Za-z0-9_.]*$/;

export function FormulaInput({
  value,
  onCommit,
  onDraft,
  displayUnit,
  placeholder,
  variant = 'field',
  autoFocus,
  initialDraft,
  onCancel,
  onDone,
  showResult = true,
  testId,
  ariaLabel,
  hideErrorText,
}: Props) {
  const { evaluation, project, ext } = useDerived();
  const [draft, setDraft] = useState(initialDraft ?? value);
  const [focused, setFocused] = useState(false);
  const [ac, setAc] = useState<{ token: string; start: number; items: RefInfo[]; index: number } | null>(null);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number; width: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const skipBlurCommit = useRef(false);

  // Re-sync with the stored value when it changes externally (undo, other editors) — never on mount,
  // so an initial draft typed into a cell is preserved.
  const lastValue = useRef(value);
  useEffect(() => {
    if (lastValue.current === value) return;
    lastValue.current = value;
    if (!focused) setDraft(value);
  }, [value, focused]);
  const wasFocused = useRef(false);
  useEffect(() => {
    if (wasFocused.current && !focused) setDraft(value);
    wasFocused.current = focused;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused]);

  useEffect(() => {
    if (autoFocus && inputRef.current) {
      inputRef.current.focus();
      const n = inputRef.current.value.length;
      inputRef.current.setSelectionRange(n, n);
    }
  }, [autoFocus]);

  const preview = useExpressionPreview(draft);
  const refs = evaluation?.references ?? [];

  useLayoutEffect(() => {
    if (!ac || !boxRef.current) return setMenuPos(null);
    const r = boxRef.current.getBoundingClientRect();
    const below = window.innerHeight - r.bottom > 220;
    setMenuPos({ left: r.left, top: below ? r.bottom + 4 : r.top - 4 - Math.min(260, ac.items.length * 27 + 10), width: Math.max(r.width, 300) });
  }, [ac]);

  function isValidExpr(text: string): boolean {
    try {
      return !('error' in evaluateExpression(text, project, ext));
    } catch {
      return false;
    }
  }

  function updateAc(text: string, caret: number) {
    const before = text.slice(0, caret);
    const m = before.match(IDENT_RE);
    // don't autocomplete unit names right after a number ("310 g")
    if (!m || /\d\s*$/.test(before.slice(0, before.length - m[0].length))) return setAc(null);
    const token = m[0];
    const lower = token.toLowerCase();
    const starts: RefInfo[] = [];
    const contains: RefInfo[] = [];
    for (const r of refs) {
      const rl = r.ref.toLowerCase();
      if (rl === lower) continue;
      if (rl.startsWith(lower)) starts.push(r);
      else if (lower.length >= 2 && (rl.includes(lower) || r.label.toLowerCase().includes(lower))) contains.push(r);
    }
    const items = [...starts.sort((a, b) => a.ref.length - b.ref.length), ...contains].slice(0, 40);
    setAc(items.length ? { token, start: caret - token.length, items, index: isValidExpr(text) ? -1 : 0 } : null);
  }

  function accept(item: RefInfo) {
    if (!ac || !inputRef.current) return;
    const caret = inputRef.current.selectionStart ?? draft.length;
    const next = draft.slice(0, ac.start) + item.ref + draft.slice(caret);
    setDraft(next);
    onDraft?.(next);
    setAc(null);
    const pos = ac.start + item.ref.length;
    requestAnimationFrame(() => inputRef.current?.setSelectionRange(pos, pos));
  }

  function commit(how: 'enter' | 'tab' | 'shift-tab' | 'blur') {
    setAc(null);
    if (draft !== value) onCommit(draft.trim());
    onDone?.(how);
  }

  const err = preview && 'error' in preview ? preview.error : null;
  const resultText = preview && !('error' in preview) ? fmtQ(preview.si, preview.unit, displayUnit) : null;

  return (
    <div className={`fi ${variant === 'cell' ? 'fi-cell' : ''}`}>
      <div ref={boxRef} className={`fi-box ${err ? 'err' : ''}`}>
        <input
          ref={inputRef}
          value={draft}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
          aria-label={ariaLabel}
          aria-invalid={!!err}
          data-testid={testId}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            setDraft(e.target.value);
            onDraft?.(e.target.value);
            updateAc(e.target.value, e.target.selectionStart ?? e.target.value.length);
          }}
          onBlur={() => {
            setFocused(false);
            if (skipBlurCommit.current) {
              skipBlurCommit.current = false;
              return;
            }
            commit('blur');
          }}
          onKeyDown={(e) => {
            if (ac) {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                return setAc({ ...ac, index: (ac.index + 1) % ac.items.length });
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                return setAc({ ...ac, index: ac.index <= 0 ? ac.items.length - 1 : ac.index - 1 });
              }
              if ((e.key === 'Enter' || e.key === 'Tab') && ac.index >= 0) {
                e.preventDefault();
                return accept(ac.items[ac.index]);
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                return setAc(null);
              }
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              skipBlurCommit.current = variant === 'cell';
              commit('enter');
              if (variant !== 'cell') inputRef.current?.blur();
            } else if (e.key === 'Tab' && variant === 'cell') {
              e.preventDefault();
              skipBlurCommit.current = true;
              commit(e.shiftKey ? 'shift-tab' : 'tab');
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              skipBlurCommit.current = true;
              setDraft(value);
              setAc(null);
              onCancel?.();
              onDone?.('escape');
              if (variant !== 'cell') {
                skipBlurCommit.current = true;
                inputRef.current?.blur();
              }
            }
          }}
        />
        {showResult && (resultText || err) && (
          <span className={`fi-result ${err ? 'err' : ''}`} title={err ?? resultText ?? ''}>
            {err ? 'error' : `= ${resultText}`}
          </span>
        )}
      </div>
      {err && !hideErrorText && variant === 'field' && <div className="fi-error">{err}</div>}
      {ac &&
        menuPos &&
        createPortal(
          <div className="ac-menu" style={{ left: menuPos.left, top: menuPos.top, minWidth: menuPos.width }} onMouseDown={(e) => e.preventDefault()}>
            {ac.items.map((it, i) => (
              <div key={it.ref} className={`ac-item ${i === ac.index ? 'active' : ''}`} onMouseEnter={() => setAc({ ...ac, index: i })} onClick={() => accept(it)}>
                <span className="ac-ref">{it.ref}</span>
                <span className="ac-label">{it.label}</span>
                <span className="ac-val">{fmtQ(it.si, it.unit)}</span>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
