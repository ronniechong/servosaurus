import flagsmith from '@flagsmith/flagsmith';

const TRENDS_FLAG = 'servosaurus-trends';

let pending: Promise<boolean> | null = null;

// Fail closed: no environment key baked in, or any SDK failure, keeps the
// feature hidden rather than half-enabled.
export function trendsEnabled(): Promise<boolean> {
  const environmentID = import.meta.env.VITE_FLAGSMITH_ENV_KEY as string | undefined;
  if (!environmentID) return Promise.resolve(false);
  pending ??= flagsmith
    .init({ environmentID, cacheFlags: true })
    .then(() => flagsmith.hasFeature(TRENDS_FLAG))
    .catch(() => false);
  return pending;
}
