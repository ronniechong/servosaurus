import { Info, List, Menu } from 'lucide-react';
import { Button } from './Button';

interface MobileToolbarProps {
  panelOpen: boolean;
  listOpen: boolean;
  onOpenPanel: () => void;
  onToggleList: () => void;
  onOpenInfo: () => void;
}

export function MobileToolbar({
  panelOpen,
  listOpen,
  onOpenPanel,
  onToggleList,
  onOpenInfo,
}: MobileToolbarProps) {
  return (
    <div className="absolute left-3 top-3 z-40 flex gap-2 lg:hidden">
      <Button
        variant="outline"
        size="icon"
        className="h-10 w-10 bg-white/95 shadow-lg backdrop-blur"
        onClick={onOpenPanel}
        title="Search and filters"
        aria-label="Open search and filters"
        aria-expanded={panelOpen}
        data-goatcounter-click="cta-menu"
      >
        <Menu className="h-5 w-5" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        className="h-10 w-10 bg-white/95 shadow-lg backdrop-blur"
        onClick={onToggleList}
        title="Toggle station list"
        aria-label="Toggle station list"
        aria-expanded={listOpen}
        data-goatcounter-click="cta-list"
        data-goatcounter-query={`open=${!listOpen}`}
      >
        <List className="h-5 w-5" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        className="h-10 w-10 bg-white/95 shadow-lg backdrop-blur"
        onClick={onOpenInfo}
        title="Data attribution and licences"
        aria-label="Open data attribution and licences"
        data-goatcounter-click="cta-info"
      >
        <Info className="h-5 w-5" />
      </Button>
    </div>
  );
}
