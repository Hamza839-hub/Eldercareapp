import './lib/alertWeb';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { App } from './App';
import { ThemeBoundary } from './components/ThemeBoundary';
import { PlaceMapHost } from './components/PlaceMap';
import { MobileProvider } from './state/AppProvider';
import { DmProvider } from './state/dm';
import { TextScaleProvider } from './lib/textScale';

/** Entry point, like the web app's main.tsx: providers around the app. */
export default function Main() {
  return (
    <SafeAreaProvider>
      <TextScaleProvider>
      <MobileProvider>
        <DmProvider>
          <ThemeBoundary>
            <App />
            <PlaceMapHost />
          </ThemeBoundary>
        </DmProvider>
      </MobileProvider>
      </TextScaleProvider>
    </SafeAreaProvider>
  );
}
