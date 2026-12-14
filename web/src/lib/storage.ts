export function readStringStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable in hardened browsing modes.
  }
}

export function removeStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage can be unavailable in hardened browsing modes.
  }
}

export function readJsonStorage<T>(key: string): T | null {
  try {
    const value = readStringStorage(key);
    return value ? (JSON.parse(value) as T) : null;
  } catch {
    return null;
  }
}
