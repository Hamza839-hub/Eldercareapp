import { useEffect, useState } from 'react';
import { SmartBanner } from '../components/SmartBanner';
import { PortalShell, type Tab } from '../components/TabBar';
import { CaregiverHome, MedsScreen, TrendsScreen, FeedScreen, VaultScreen, TasksScreen, MoreScreen } from './caregiver/CaregiverScreens';
import { CalendarScreen } from './caregiver/CalendarScreen';
import { DoctorsScreen } from './caregiver/DoctorsScreen';
import { PaymentsScreen } from './caregiver/PaymentsScreen';
import { SosBanner } from './caregiver/SosBanner';
import { WellbeingScreen } from './shared/WellbeingScreen';
import { MessagesScreen } from './shared/MessagesScreen';
import { useChatTabState } from '../state/dm';
import { LiveScreen } from './shared/LiveScreen';
import { CaregiverSharer } from '../state/location';
import { View } from 'react-native';

const TABS: Tab[] = [
  { key: 'home', label: 'Hub', icon: 'dashboard' },
  { key: 'meds', label: 'Meds', icon: 'medication' },
  { key: 'chat', label: 'Chat', icon: 'chat' },
  { key: 'more', label: 'More', icon: 'more-horiz' },
];

/** Screens reached from More. The More tab stays highlighted while one of them is open. */
const MORE_GROUP = ['wellbeing', 'tasks', 'live', 'trends', 'feed', 'vault', 'calendar', 'doctors', 'payments'];

/** The caregiver's phone app: four tabs (hub, medicines, chat, more). Wellbeing, tasks and the rest sit under More. */
export function CaregiverPortal() {
  const [screen, setScreen] = useState('home');
  const { badge, alert, chatNonce } = useChatTabState();
  useEffect(() => {
    if (chatNonce > 0) setScreen('chat');
  }, [chatNonce]);
  const tabs = TABS.map((tab) => (tab.key === 'chat' ? { ...tab, badge, alert } : tab));

  const body =
    {
      home: <CaregiverHome onNavigate={setScreen} />,
      wellbeing: <WellbeingScreen />,
      meds: <MedsScreen />,
      calendar: <CalendarScreen />,
      trends: <TrendsScreen />,
      feed: <FeedScreen />,
      vault: <VaultScreen />,
      tasks: <TasksScreen />,
      chat: <MessagesScreen />,
      live: <LiveScreen />,
      doctors: <DoctorsScreen />,
      payments: <PaymentsScreen />,
      more: <MoreScreen onNavigate={setScreen} />,
    }[screen] ?? <CaregiverHome onNavigate={setScreen} />;

  return (
    <PortalShell
      tabs={tabs}
      activeKey={screen}
      isActive={(tab) => tab.key === screen || (tab.key === 'more' && MORE_GROUP.includes(screen))}
      onSelect={setScreen}
      showSos
      center={{ icon: 'add-task', label: 'Log care', onPress: () => setScreen('tasks') }}
      banner={
        <View>
          <SosBanner />
          <CaregiverSharer />
          {screen === 'home' ? <SmartBanner onNavigate={setScreen} /> : null}
        </View>
      }
    >
      {body}
    </PortalShell>
  );
}
