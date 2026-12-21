import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { subscribeTheme, themeVersion } from '../theme';

/** Redraws everything under it when the theme changes. Sign-in and data live above it, so nothing is lost. */
export function ThemeBoundary({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState(themeVersion());
  useEffect(() => subscribeTheme(() => setVersion(themeVersion())), []);
  return <Fragment key={version}>{children}</Fragment>;
}
