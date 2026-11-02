'use client';

import { useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { Icon } from '../Icon';

interface Props {
  title: string;
  eyebrow?: string;
  onClose: () => void;
  /** When given, the body is a form and Enter submits it. */
  onSubmit?: (e: FormEvent<HTMLFormElement>) => void;
  footer?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}

/** A modal on the browser's own <dialog>, which keeps focus inside it and closes on Escape. */
export function Modal({ title, eyebrow, onClose, onSubmit, footer, wide = false, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    // showModal() focuses the first button (the close button), and React's autoFocus cannot reach into a
    // dialog that was closed when it ran. A field marked data-autofocus takes the focus instead.
    dialog?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => dialog?.close();
  }, []);

  const inner = (
    <>
      <div className="dialogHead">
        <div>
          {eyebrow && <span className="label">{eyebrow}</span>}
          <h2>{title}</h2>
        </div>
        <button type="button" className="iconButton close" onClick={onClose}>
          <Icon name="close" label="Close" />
        </button>
      </div>
      <div className="dialogBody">{children}</div>
      {footer && <div className="dialogFoot">{footer}</div>}
    </>
  );

  return (
    <dialog
      ref={ref}
      className={`dialog${wide ? ' wide' : ''}`}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      {onSubmit ? (
        <form className="dialogInner" onSubmit={onSubmit} noValidate>
          {inner}
        </form>
      ) : (
        <div className="dialogInner">{inner}</div>
      )}
    </dialog>
  );
}

/** The error message every form shows when a change is refused. */
export function FormError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p className="formError" role="alert">
      {error}
    </p>
  );
}
