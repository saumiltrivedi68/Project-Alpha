'use client';

import { type ReactNode, useEffect, useId, useRef, useState } from 'react';

interface Props {
  /** What the trigger button shows. */
  trigger: ReactNode;
  /** Accessible name for the trigger, needed when it shows only an icon. */
  label: string;
  triggerClass?: string;
  /** Which edge of the trigger the panel lines up with. */
  align?: 'start' | 'end';
  /** `menu` for a list of actions, `text` for a short explanation. */
  kind?: 'menu' | 'text';
  /** The panel. A function gets `close`, so a menu item can shut the menu after it acts. */
  children: ReactNode | ((close: () => void) => ReactNode);
}

/**
 * A button that opens a small panel below it. Closes on a click outside, on
 * Escape (focus goes back to the button) and, for menus, after an item acts.
 */
export function Popover({ trigger, label, triggerClass = 'iconButton', align = 'end', kind = 'menu', children }: Props) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const close = () => setOpen(false);
  return (
    <div className="pop" ref={wrap}>
      <button
        ref={button}
        type="button"
        className={triggerClass}
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {trigger}
      </button>
      {open && (
        // A disclosure, not an ARIA menu: plain buttons that Tab reaches in order.
        <div id={id} className={`popPanel ${align} ${kind}`}>
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </div>
  );
}
