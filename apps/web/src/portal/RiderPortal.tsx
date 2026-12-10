import { useState } from 'react';
import { AlertTriangle, Briefcase, MessageCircle, Navigation, UserRound, Wallet } from 'lucide-react';
import { PortalShell, type Tab } from '../components/PortalShell';
import { LocationSharer } from '../state/location';
import { RiderEarningsScreen, RiderJobsScreen, RiderMapScreen, RiderProfileScreen } from './rider/RiderScreens';
import { RiderAlertsScreen } from './rider/RiderAlertsScreen';
import { MessagesScreen } from './shared/MessagesScreen';
import { useDm, useShowChatOnOpen } from '../state/dm';

const TABS: Tab[] = [
  { key: 'alerts', label: 'Alerts', icon: <AlertTriangle size={18} /> },
  { key: 'jobs', label: 'Jobs', icon: <Briefcase size={18} /> },
  { key: 'chat', label: 'Chat', icon: <MessageCircle size={18} /> },
  { key: 'map', label: 'Map', icon: <Navigation size={18} /> },
  { key: 'earnings', label: 'Earnings', icon: <Wallet size={18} /> },
  { key: 'profile', label: 'Profile', icon: <UserRound size={18} /> },
];

/**
 * The rider's app: emergency checks a caregiver sent them to, errand jobs, map, earnings and status.
 */
export function RiderPortal() {
  const [tab, setTab] = useState('alerts');
  const dm = useDm();
  useShowChatOnOpen(() => setTab('chat'));
  const tabs = TABS.map((item) => (item.key === 'chat' ? { ...item, count: dm.unreadCount, alert: dm.pendingRequestCount > 0 } : item));

  const body =
    {
      alerts: <RiderAlertsScreen />,
      jobs: <RiderJobsScreen />,
      chat: <MessagesScreen />,
      map: <RiderMapScreen />,
      earnings: <RiderEarningsScreen />,
      profile: <RiderProfileScreen />,
    }[tab] ?? <RiderAlertsScreen />;

  return (
    <PortalShell roleLabel="Rider" tabs={tabs} activeKey={tab} onSelect={setTab} banner={<LocationSharer role="rider" />}>
      {body}
    </PortalShell>
  );
}
