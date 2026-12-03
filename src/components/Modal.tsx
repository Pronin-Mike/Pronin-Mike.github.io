import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, X } from 'lucide-react';
import { cn, IconButton } from './ui';
import { acquirePageScrollLock } from '../lib/scrollLock';

export interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'add';
  closeOnBackdrop?: boolean;
  /** Возврат к предыдущему экрану внутри того же модального сценария. */
  onBack?: () => void;
  backLabel?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  layer?: 'default' | 'cooking';
}

const SIZES = {
  sm: 'md:max-w-md',
  md: 'md:max-w-xl',
  add: 'md:max-w-[630px]',
  lg: 'md:max-w-3xl'
} as const;

export default function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  size = 'md',
  closeOnBackdrop = true,
  onBack,
  backLabel = 'Назад',
  initialFocusRef,
  layer = 'default'
}: ModalProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !boxRef.current) return;

      const focusable = [...boxRef.current.querySelectorAll<HTMLElement>(
        'summary, a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )].filter((element) => !element.hidden && element.getAttribute('aria-hidden') !== 'true' && ![...boxRef.current!.querySelectorAll('details:not([open])')].some(details => details.contains(element) && details.querySelector('summary') !== element));
      if (!focusable.length) {
        event.preventDefault();
        boxRef.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const releaseScrollLock = acquirePageScrollLock();
    document.addEventListener('keydown', onKeyDown);
    const focusTimer = window.setTimeout(() => {
      const firstFocusable = boxRef.current?.querySelector<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])'
      );
      (initialFocusRef?.current ?? firstFocusable ?? boxRef.current)?.focus();
    }, 0);

    return () => {
      window.clearTimeout(focusTimer);
      releaseScrollLock();
      document.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus({ preventScroll: true });
    };
  }, [initialFocusRef, open]);

  if (!open) return null;

  return createPortal(
    <div
      className={cn('fixed inset-0 flex animate-fade-in items-end justify-center bg-ink/40 backdrop-blur-sm md:items-center md:p-4', layer === 'cooking' ? 'z-[220]' : 'z-50')}
      onClick={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          'flex max-h-[calc(100dvh-env(safe-area-inset-top,0px))] w-full flex-col overflow-hidden rounded-t-2xl bg-cream-100 shadow-sheet outline-none md:max-h-[min(92dvh,56rem)] md:rounded-2xl',
          'animate-sheet-in',
          SIZES[size]
        )}
      >
        <header className="flex items-start gap-3 rounded-t-2xl border-b border-cream-300 bg-white p-4">
          {onBack ? (
            <IconButton label={backLabel} onClick={onBack} className="-ml-1">
              <ArrowLeft className="size-5" aria-hidden="true" />
            </IconButton>
          ) : null}
          <h2 id={titleId} className="flex-1 font-display text-xl font-bold leading-tight text-ink">{title}</h2>
          <IconButton label="Закрыть" onClick={onClose}>
            <X className="size-4" aria-hidden="true" />
          </IconButton>
        </header>

        <div className="flex-1 overscroll-contain overflow-y-auto p-4">{children}</div>

        {footer ? (
          <footer className="flex flex-wrap gap-2 border-t border-cream-300 bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>,
    document.body
  );
}
