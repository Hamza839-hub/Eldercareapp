import { useSyncExternalStore } from 'react';
import '@fontsource-variable/manrope';
import '@fontsource-variable/nunito';
import '@fontsource-variable/source-serif-4';
import '@fontsource-variable/hanken-grotesk';

/**
 * Three complete looks for the operations console. The look is a data-design attribute on <html>; designs.css
 * turns it into colours, type, shape and depth. Light/Dark (lib/theme.ts) stays a separate choice.
 */
export type DesignId = 'premium' | 'playful' | 'editorial';
export const DESIGN_IDS: readonly DesignId[] = ['premium', 'playful', 'editorial'];
export const DEFAULT_DESIGN: DesignId = 'premium';

export const DESIGN_INFO: Record<DesignId, { label: string; tagline: string; goodFor: string; defaultMode: 'light' | 'dark' }> = {
  premium: { label: 'Modern Dark', tagline: 'Deep navy and champagne', goodFor: 'Calm and refined. Easy on the eyes through a long shift.', defaultMode: 'dark' },
  playful: { label: 'Playful', tagline: 'Bright, round and friendly', goodFor: 'Colourful and approachable, with generous rounded controls.', defaultMode: 'light' },
  editorial: { label: 'Editorial', tagline: 'Paper and ink', goodFor: 'Quiet, crisp and dense, like a printed report.', defaultMode: 'light' },
};

const KEY = 'eldercare.design';
const listeners = new Set<() => void>();

function readSaved(): DesignId | null {
  try {
    const saved = localStorage.getItem(KEY);
    return saved && (DESIGN_IDS as readonly string[]).includes(saved) ? (saved as DesignId) : null;
  } catch {
    return null;
  }
}

let current: DesignId = readSaved() ?? DEFAULT_DESIGN;

export const getDesign = (): DesignId => current;
export const hasChosenDesign = (): boolean => readSaved() !== null;

/** Puts data-design on <html>. Called once before the first paint, and again on every change. */
export function applyDesign(id: DesignId = current): void {
  document.documentElement.dataset.design = id;
}

/**
 * Switches at once. With `save` false it is only a preview (the picker uses this), and the saved choice is
 * left alone until the person keeps it.
 */
export function setDesign(id: DesignId, save = true): void {
  current = id;
  applyDesign(id);
  if (save) {
    try {
      localStorage.setItem(KEY, id);
    } catch {
      /* the choice still applies for this visit */
    }
  }
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const subscribeDesign = subscribe;

export function useDesign(): DesignId {
  return useSyncExternalStore(subscribe, getDesign, getDesign);
}

/** Open/closed state of the picker sheet, shared so any button can open it. */
let pickerOpen = false;
let before: DesignId | null = null;
export const openDesignPicker = () => { before = current; pickerOpen = true; listeners.forEach((l) => l()); };
export const closeDesignPicker = () => { pickerOpen = false; listeners.forEach((l) => l()); };
export const designBeforePicker = () => before;
export const usePickerOpen = () => useSyncExternalStore(subscribe, () => pickerOpen, () => pickerOpen);
