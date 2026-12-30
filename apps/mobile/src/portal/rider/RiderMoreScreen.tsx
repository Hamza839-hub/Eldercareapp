import { useMobile } from '../../state/AppProvider';
import { useDm } from '../../state/dm';
import { MenuRow, Screen } from '../../components/ui';

/** The rider's fourth tab: the screens that do not need to be one tap from anywhere. */
export function RiderMoreScreen({ onNavigate }: { onNavigate: (screen: string) => void }) {
  const { logout, online } = useMobile();
  const { openFind } = useDm();
  return (
    <Screen title="More" subtitle={online ? 'Connected' : 'Offline · check the connection'}>
      <MenuRow icon="navigation" label="Map" hint="Where the senior and the team are" onPress={() => onNavigate('map')} />
      <MenuRow icon="person-search" label="Find & Connect" hint="Seniors and caregivers you can message" onPress={openFind} />
      <MenuRow icon="chat" label="Chat" hint="Your chats and requests" onPress={() => onNavigate('chat')} />
      <MenuRow icon="account-balance-wallet" label="Earnings" hint="Paid jobs and totals" onPress={() => onNavigate('earnings')} />
      <MenuRow icon="person" label="Profile" hint="Availability, clearance and care teams" onPress={() => onNavigate('profile')} />
      <MenuRow icon="logout" label="Sign out" hint="Return to the sign-in screen" tone="red" onPress={logout} />
    </Screen>
  );
}
