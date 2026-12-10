// Expo entry. The theme is read first, then the app loads, so every style is built with the right palette.
import { useEffect, useState, type ComponentType } from 'react';
import { View } from 'react-native';
import { loadThemeMode } from './src/theme';

export default function Root() {
  const [Main, setMain] = useState<ComponentType | null>(null);
  useEffect(() => {
    void loadThemeMode().then(() => {
      // Loaded after the theme so StyleSheet colours are resolved with it.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const module = require('./src/main') as { default: ComponentType };
      setMain(() => module.default);
    });
  }, []);
  return Main ? <Main /> : <View style={{ flex: 1 }} />;
}
