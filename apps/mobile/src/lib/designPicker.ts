import { useEffect, useState } from 'react';

/** Open/closed state of the look picker, kept outside React so any button in the app can open it. */
let open = false;
const listeners = new Set<() => void>();

export const isDesignPickerOpen = () => open;

export function setDesignPickerOpen(next: boolean): void {
  if (open === next) return;
  open = next;
  listeners.forEach((listener) => listener());
}

/** The look the person had when the sheet opened, so closing without keeping can put it back. */
let original: string | null = null;
export const originalDesign = () => original;
export const rememberOriginalDesign = (id: string | null) => { original = id; };

export const openDesignPicker = () => setDesignPickerOpen(true);

export function useDesignPickerOpen(): boolean {
  const [value, setValue] = useState(open);
  useEffect(() => {
    const listener = () => setValue(open);
    listeners.add(listener);
    listener();
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return value;
}
