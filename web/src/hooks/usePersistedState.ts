import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { readStringStorage, removeStorage, writeStorage } from '../lib/storage';

export interface ValueCodec<T> {
  serialize(value: T): string;
  deserialize(raw: string): T | null;
}

export function jsonCodec<T>(): ValueCodec<T> {
  return {
    serialize: (value) => JSON.stringify(value),
    deserialize: (raw) => JSON.parse(raw) as T,
  };
}

export const stringSetCodec: ValueCodec<Set<string>> = {
  serialize: (value) => JSON.stringify([...value]),
  deserialize: (raw) => new Set(JSON.parse(raw) as string[]),
};

export function usePersistedState<T>(
  key: string,
  initial: T,
  codec: ValueCodec<T>,
): [T, Dispatch<SetStateAction<T>>] {
  const codecRef = useRef(codec);
  useEffect(() => {
    codecRef.current = codec;
  }, [codec]);
  const [value, setValue] = useState<T>(() => {
    const raw = readStringStorage(key);
    if (raw == null) return initial;
    try {
      return codec.deserialize(raw) ?? initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    if (value == null) removeStorage(key);
    else writeStorage(key, codecRef.current.serialize(value));
  }, [key, value]);
  return [value, setValue];
}

// Writes a value that is derived elsewhere (e.g. a validated fuel type) rather than owned
// by usePersistedState.
export function usePersistedValue(key: string, value: string | null): void {
  useEffect(() => {
    if (value == null) removeStorage(key);
    else writeStorage(key, value);
  }, [key, value]);
}
