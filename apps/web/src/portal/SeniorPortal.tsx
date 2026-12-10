import { useState } from 'react';
import { AlertTriangle, Home, ListChecks, MessageCircle, Monitor } from 'lucide-react';
import { PortalShell, type Tab } from '../components/PortalShell';
import { LocationSharer } from '../state/location';
import { SeniorActivityScreen, SeniorHomeScreen, SeniorSosScreen } from './senior/SeniorScreens';
import { WellbeingScreen } from './shared/WellbeingScreen';
import { MessagesScreen } from './shared/MessagesScreen';
import { useDm, useShowChatOnOpen } from '../state/dm';

const TABS: Tab[] = [
  { key: 'home', label: 'Home', icon: <Home size={18} /> },
  { key: 'wellbeing', label: 'Wellbeing', icon: <Monitor size={18} /> },
  { key: 'activity', label: 'Requests', icon: <ListChecks size={18} /> },
  { key: 'chat', label: 'Chat', icon: <MessageCircle size={18} /> },
  { key: 'sos', label: 'SOS', icon: <AlertTriangle size={18} /> },
];

/** The senior's app: big buttons for help, check-in and requests. */
export function SeniorPortal() {
  const [tab, setTab] = useState('home');
  const dm = useDm();
  useShowChatOnOpen(() => setTab('chat'));
  const tabs = TABS.map((item) => (item.key === 'chat' ? { ...item, count: dm.unreadCount, alert: dm.pendingRequestCount > 0 } : item));

  const body =
    {
      home: <SeniorHomeScreen />,
      wellbeing: <WellbeingScreen />,
      activity: <SeniorActivityScreen />,
      chat: <MessagesScreen />,
      sos: <SeniorSosScreen />,
    }[tab] ?? <SeniorHomeScreen />;

  return (
    <PortalShell roleLabel="Senior" tabs={tabs} activeKey={tab} onSelect={setTab} banner={<LocationSharer role="senior" />}>
      {tab === 'wellbeing' || tab === 'chat' ? body : <div className="m-senior">{body}</div>}
    </PortalShell>
  );
}
