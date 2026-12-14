declare global {
  interface Window {
    goatcounter?: {
      count(vars: { path: string; title?: string; referrer?: string; event?: boolean }): void;
    };
  }
}

// GoatCounter records events as paths; key=value metadata rides along as a query suffix,
// e.g. trackEvent('cta-fuel', 'Fuel changed', 'fuel=U91') → path "cta-fuel?fuel=U91".
export function trackEvent(path: string, title?: string, query?: string): void {
  window.goatcounter?.count({
    path: query ? `${path}?${query}` : path,
    title,
    event: true,
  });
}
