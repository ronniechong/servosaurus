import { useEffect, useState } from 'react';
import { loadSiteData, type SiteData } from '../data/load';

export function useSiteData(): { siteData: SiteData | null; loadError: string | null } {
  const [siteData, setSiteData] = useState<SiteData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    loadSiteData()
      .then(setSiteData)
      .catch((error: unknown) =>
        setLoadError(error instanceof Error ? error.message : 'Could not load data'),
      );
  }, []);

  return { siteData, loadError };
}
