import './lib/alertWeb';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { App } from './App';
import { ThemeBoundary } from './components/ThemeBoundary';
import { LiveBanner } from './components/LiveBanner';
import { PlaceMapHost } from './components/PlaceMap';
import { MobileProvider } from './state/AppProvider';
import { DmProvider } from './state/dm';
import { CallProvider } from './state/calls';
import { CallOverlay } from './components/CallOverlay';
import { OrderOfferHost } from './components/OrderOfferHost';
import { DesignPickerHost } from './components/DesignPicker';
import { ServerStatusBanner } from './components/ServerStatusBanner';
import { TextScaleProvider } from './lib/textScale';

/** Entry point, like the web app's main.tsx: providers around the app. */
export default function Main() {
  return (
    <SafeAreaProvider>
      <TextScaleProvider>
      <MobileProvider>
        <DmProvider>
          <CallProvider>
            <ThemeBoundary>
              <App />
              <LiveBanner />
              <ServerStatusBanner />
              <PlaceMapHost />
              <CallOverlay />
              <OrderOfferHost />
            </ThemeBoundary>
            <DesignPickerHost />
          </CallProvider>
        </DmProvider>
      </MobileProvider>
      </TextScaleProvider>
    </SafeAreaProvider>
  );
}
