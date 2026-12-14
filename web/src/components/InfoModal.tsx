import { X } from 'lucide-react';
import { useEffect, useRef, type RefObject } from 'react';
import { Button } from './Button';
import { ColourLegend } from './ColourLegend';
import { Footer } from './Footer';

interface InfoModalProps {
  open: boolean;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}

export function InfoModal({ open, onClose, returnFocusRef }: InfoModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const focusableElements = () =>
      dialog
        ? [
            ...dialog.querySelectorAll<HTMLElement>('button, [href], input, select, textarea'),
          ].filter((element) => !element.hasAttribute('disabled'))
        : [];
    focusableElements()[0]?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = focusableElements();
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    const returnFocus = returnFocusRef.current;
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      returnFocus?.focus();
    };
  }, [open, returnFocusRef]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="attribution-title"
        className="max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-4 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="attribution-title" className="text-lg font-bold text-slate-950">
            Data attribution and licences
          </h2>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close attribution"
            data-goatcounter-click="cta-info-close"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        <ColourLegend />
        <Footer />
      </div>
    </div>
  );
}
