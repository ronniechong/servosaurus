import { X } from 'lucide-react';
import { Button } from './Button';
import { StationList, type StationListProps } from './StationList';

interface StationListOverlayProps {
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
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}

export function StationListOverlay({ listProps, onClose }: StationListOverlayProps) {
  return (
    <>
      <aside className="absolute bottom-4 left-4 top-4 z-30 hidden w-[400px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 shadow-2xl lg:flex">
        <OverlayHeader onClose={onClose} />
        <StationList {...listProps} />
      </aside>

      <section className="absolute inset-x-0 bottom-0 z-30 flex h-[72dvh] flex-col rounded-t-2xl border-t border-slate-200 bg-slate-50 shadow-2xl lg:hidden">
        <OverlayHeader onClose={onClose} />
        <StationList {...listProps} />
      </section>
    </>
  );
}
