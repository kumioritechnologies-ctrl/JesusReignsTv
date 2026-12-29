'use client';

import { useEffect, useState } from 'react';

export function useSearchParam(name: string): string | null {
  const [value, setValue] = useState<string | null>(null);
  useEffect(() => {
    setValue(new URLSearchParams(window.location.search).get(name));
  }, [name]);
  return value;
}

export function useHashParam(name: string): string | null {
  const [value, setValue] = useState<string | null>(null);
  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, '');
    setValue(new URLSearchParams(hash).get(name));
  }, [name]);
  return value;
}
