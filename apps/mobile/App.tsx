// Expo entry. The theme and fonts are read first, then the app loads, so every style is built with the right look.
import { useEffect, useState, type ComponentType } from 'react';
import { View } from 'react-native';
import { loadThemeMode, colors } from './src/theme';
import { loadFonts } from './src/lib/typography';

export default function Root() {
  const [Main, setMain] = useState<ComponentType | null>(null);
  useEffect(() => {
    void Promise.all([loadThemeMode(), loadFonts()]).then(() => {
      // Loaded after the theme so StyleSheet colours are resolved with it.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const module = require('./src/main') as { default: ComponentType };
      setMain(() => module.default);
    });
  }, []);
  return Main ? <Main /> : <View style={{ flex: 1, backgroundColor: colors.bg }} />;
}
