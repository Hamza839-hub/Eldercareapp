import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { PortalShell, type Tab } from '../components/TabBar';
import { LocationSharer } from '../state/location';
import { RiderEarningsScreen, RiderJobsScreen, RiderMapScreen, RiderProfileScreen } from './rider/RiderScreens';
import { RiderAlertsScreen } from './rider/RiderAlertsScreen';
import { RiderMoreScreen } from './rider/RiderMoreScreen';
import { MessagesScreen } from './shared/MessagesScreen';
import { useChatTabState } from '../state/dm';
import { useMobile, useRiderId } from '../state/AppProvider';
import { colors } from '../styles';

const TABS: Tab[] = [
  { key: 'alerts', label: 'Alerts', icon: 'warning' },
  { key: 'jobs', label: 'Jobs', icon: 'work' },
  { key: 'chat', label: 'Chat', icon: 'chat' },
  { key: 'more', label: 'More', icon: 'more-horiz' },
];

/** Screens reached from More. The More tab stays highlighted while one of them is open. */
const MORE_GROUP = ['earnings', 'profile', 'map'];

/**
 * The rider's phone app: emergency checks a caregiver sent them to, errand jobs, map, earnings and status.
 */
export function RiderPortal() {
  const [tab, setTab] = useState('alerts');
  const { data, call } = useMobile();
  const riderId = useRiderId();
  const rider = data.riders.find((item) => item.id === riderId);
  const isOnline = !!rider && rider.status !== 'offline';
  const toggleOnline = () => {
    const status = isOnline ? 'offline' : 'online';
    void call('POST', `/dispatch/riders/${riderId}/status`, { status }, (draft) => {
      const found = draft.riders.find((item) => item.id === riderId);
      if (found) found.status = status;
    });
  };
  const { badge, alert, chatNonce } = useChatTabState();
  useEffect(() => {
    if (chatNonce > 0) setTab('chat');
  }, [chatNonce]);
  const tabs = TABS.map((item) => (item.key === 'chat' ? { ...item, badge, alert } : item));

  const body =
    {
      alerts: <RiderAlertsScreen />,
      jobs: <RiderJobsScreen />,
      chat: <MessagesScreen />,
      map: <RiderMapScreen />,
      earnings: <RiderEarningsScreen />,
      profile: <RiderProfileScreen />,
      more: <RiderMoreScreen onNavigate={setTab} />,
    }[tab] ?? <RiderAlertsScreen />;

  return (
    <PortalShell tabs={tabs} activeKey={tab} isActive={(item) => item.key === tab || (item.key === 'more' && MORE_GROUP.includes(tab))} onSelect={setTab} center={{ icon: 'power-settings-new', label: isOnline ? 'Online' : 'Offline', color: isOnline ? colors.rider : colors.inactive, onPress: toggleOnline }} banner={<View><LocationSharer role="rider" /></View>}>
      {body}
    </PortalShell>
  );
}
