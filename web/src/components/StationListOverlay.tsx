import { X } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../lib/utils';
import { Button } from './Button';
import { StationList, type StationListProps } from './StationList';

interface StationListOverlayProps {
  open: boolean;
  listProps: StationListProps;
  onClose: () => void;
}

function OverlayHeader({ onClose }: { onClose: () => void }) {
  return (
    <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
      <h2 className="text-sm font-bold text-slate-900">Stations</h2>
      <Button
        variant="ghost"
        size="icon"
        onClick={onClose}
        aria-label="Close station list"
        data-goatcounter-click="cta-list-close"
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}

export function StationListOverlay({ open, listProps, onClose }: StationListOverlayProps) {
  // Once opened, the overlay stays mounted — the exit class keeps it slid off-screen —
  // so closing animates instead of unmounting instantly.
  const [everOpened, setEverOpened] = useState(open);
  if (open && !everOpened) setEverOpened(true);
  if (!everOpened) return null;

  const animationClass = open ? 'panel-enter' : 'panel-exit';
  return (
    <>
      <aside
        className={cn(
          'absolute bottom-4 left-4 top-4 z-30 hidden w-[400px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 shadow-2xl lg:flex',
          animationClass,
          !open && 'pointer-events-none',
        )}
      >
        <OverlayHeader onClose={onClose} />
        <StationList {...listProps} />
      </aside>

      <section
        className={cn(
          'absolute inset-x-0 bottom-0 z-30 flex h-[72dvh] flex-col rounded-t-2xl border-t border-slate-200 bg-slate-50 shadow-2xl lg:hidden',
          animationClass,
          !open && 'pointer-events-none',
        )}
      >
        <OverlayHeader onClose={onClose} />
        <StationList {...listProps} />
      </section>
    </>
  );
}
