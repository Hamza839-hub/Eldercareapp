import { colors } from '../styles';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { SmartBanner } from '../components/SmartBanner';
import { PortalShell, type Tab } from '../components/TabBar';
import { useMobile } from '../state/AppProvider';
import { LocationSharer } from '../state/location';
import { SeniorActivityScreen, SeniorHomeScreen, SeniorSosScreen } from './senior/SeniorScreens';
import { WellbeingScreen } from './shared/WellbeingScreen';
import { MessagesScreen } from './shared/MessagesScreen';
import { useChatTabState } from '../state/dm';

const TABS: Tab[] = [
  { key: 'home', label: 'Home', icon: 'home' },
  { key: 'activity', label: 'Care', icon: 'list-alt' },
  { key: 'chat', label: 'Chats', icon: 'chat' },
  { key: 'wellbeing', label: 'Health', icon: 'favorite' },
];

/** The senior's phone app: four tabs (home, requests, chat, SOS). Wellbeing and sign-out are on Home. */
export function SeniorPortal() {
  const { logout } = useMobile();
  const [tab, setTab] = useState('home');
  const { badge, alert, chatNonce } = useChatTabState();
  useEffect(() => {
    if (chatNonce > 0) setTab('chat');
  }, [chatNonce]);
  const tabs = TABS.map((item) => (item.key === 'chat' ? { ...item, badge, alert } : item));

  const body =
    {
      home: <SeniorHomeScreen onNavigate={setTab} onSignOut={logout} />,
      wellbeing: <WellbeingScreen />,
      activity: <SeniorActivityScreen />,
      chat: <MessagesScreen />,
      sos: <SeniorSosScreen />,
    }[tab] ?? <SeniorHomeScreen onNavigate={setTab} onSignOut={logout} />;

  return (
    <PortalShell tabs={tabs} activeKey={tab} onSelect={setTab} showSos center={{ icon: 'warning', label: 'SOS', color: colors.red, onPress: () => setTab('sos') }} banner={<View><LocationSharer role="senior" />{tab === 'home' ? <SmartBanner onNavigate={setTab} /> : null}</View>}>
      {body}
    </PortalShell>
  );
}
