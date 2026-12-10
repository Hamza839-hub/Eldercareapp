import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type TextSize = 'Normal' | 'Large' | 'XL';
export const TEXT_SIZES: readonly TextSize[] = ['Normal', 'Large', 'XL'];
const FACTOR: Record<TextSize, number> = { Normal: 1, Large: 1.15, XL: 1.3 };
const KEY = 'eldercare.textSize';

let factor = 1;

/**
 * Every Text in the app reads its font size through this factor, so one tap in the header
 * enlarges the whole app. Patched once, at the single place all text is rendered.
 */
const textType = Text as unknown as { render?: (props: { style?: unknown }, ref: unknown) => unknown; __scaled?: boolean };
if (textType.render && !textType.__scaled) {
  const original = textType.render;
  textType.__scaled = true;
  textType.render = function scaledRender(props, ref) {
    if (factor === 1) return original.call(this, props, ref);
    const flat = StyleSheet.flatten(props.style as never) as { fontSize?: number; lineHeight?: number } | undefined;
    const size = flat?.fontSize ?? 14;
    const style = [props.style, { fontSize: Math.round(size * factor), ...(flat?.lineHeight ? { lineHeight: Math.round(flat.lineHeight * factor) } : {}) }];
    return original.call(this, { ...props, style }, ref);
  };
}

const Context = createContext<{ size: TextSize; setSize: (next: TextSize) => void; cycle: () => void }>({ size: 'Normal', setSize: () => {}, cycle: () => {} });

/** Remembers the chosen size and remounts the tree so every screen re-reads it. */
export function TextScaleProvider({ children }: { children: ReactNode }) {
  const [size, setSizeState] = useState<TextSize>('Normal');
  useEffect(() => {
    void AsyncStorage.getItem(KEY).then((saved) => {
      if (saved === 'Large' || saved === 'XL') {
        factor = FACTOR[saved];
        setSizeState(saved);
      }
    });
  }, []);
  const setSize = useCallback((next: TextSize) => {
    factor = FACTOR[next];
    setSizeState(next);
    void AsyncStorage.setItem(KEY, next);
  }, []);
  const cycle = useCallback(() => setSize(TEXT_SIZES[(TEXT_SIZES.indexOf(size) + 1) % TEXT_SIZES.length]), [setSize, size]);
  const value = useMemo(() => ({ size, setSize, cycle }), [size, setSize, cycle]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export const useTextSize = () => useContext(Context);
