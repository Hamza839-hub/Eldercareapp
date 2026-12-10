import { useState } from 'react';
import { CalendarDays, FolderLock, HeartPulse, LayoutDashboard, ListChecks, MapPin, MessageCircle, Newspaper, Pill, Stethoscope, TrendingUp, Wallet } from 'lucide-react';
import { PortalShell, type Tab } from '../components/PortalShell';
import { useActiveSenior, useMobile } from '../state/useMobile';
import { CaregiverHome, MedsScreen, CalendarScreen, TrendsScreen, FeedScreen, VaultScreen, TasksScreen } from './caregiver/CaregiverScreens';
import { DoctorsScreen } from './caregiver/DoctorsScreen';
import { PaymentsScreen } from './caregiver/PaymentsScreen';
import { SosBanner } from './caregiver/SosBanner';
import { WellbeingScreen } from './shared/WellbeingScreen';
import { MessagesScreen } from './shared/MessagesScreen';
import { useDm, useShowChatOnOpen } from '../state/dm';
import { LiveScreen } from './shared/LiveScreen';
import { CaregiverSharer } from '../state/location';

const ICON = 18;

/** The caregiver's phone app on the web: every screen is a top-level tab (the phone keeps seven of them under More). */
export function CaregiverPortal() {
  const [screen, setScreen] = useState('home');
  const { data } = useMobile();
  const [seniorId] = useActiveSenior();
  const dm = useDm();
  useShowChatOnOpen(() => setScreen('chat'));

  const medsDue = data.medications.filter((item) => item.seniorId === seniorId && (item.lifecycle ?? 'active') === 'active' && (item.status === 'pending' || item.status === 'missed')).length;
  const waiting = data.requests.filter((item) => item.seniorId === seniorId && item.status === 'DRAFT_PENDING_APPROVAL').length;

  const tabs: Tab[] = [
    { key: 'home', label: 'Hub', icon: <LayoutDashboard size={ICON} aria-hidden="true" />, count: waiting },
    { key: 'wellbeing', label: 'Wellbeing', icon: <HeartPulse size={ICON} aria-hidden="true" /> },
    { key: 'meds', label: 'Meds', icon: <Pill size={ICON} aria-hidden="true" />, count: medsDue },
    { key: 'tasks', label: 'Tasks', icon: <ListChecks size={ICON} aria-hidden="true" /> },
    { key: 'chat', label: 'Chat', icon: <MessageCircle size={ICON} aria-hidden="true" />, count: dm.unreadCount, alert: dm.pendingRequestCount > 0 },
    { key: 'live', label: 'Live map', icon: <MapPin size={ICON} aria-hidden="true" /> },
    { key: 'trends', label: 'Trends', icon: <TrendingUp size={ICON} aria-hidden="true" /> },
    { key: 'feed', label: 'Feed', icon: <Newspaper size={ICON} aria-hidden="true" /> },
    { key: 'vault', label: 'Vault', icon: <FolderLock size={ICON} aria-hidden="true" /> },
    { key: 'calendar', label: 'Calendar', icon: <CalendarDays size={ICON} aria-hidden="true" /> },
    { key: 'doctors', label: 'Doctors', icon: <Stethoscope size={ICON} aria-hidden="true" /> },
    { key: 'payments', label: 'Payments', icon: <Wallet size={ICON} aria-hidden="true" /> },
  ];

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
    }[screen] ?? <CaregiverHome onNavigate={setScreen} />;

  return (
    <PortalShell
      roleLabel="Caregiver"
      tabs={tabs}
      activeKey={screen}
      onSelect={setScreen}
      banner={
        <>
          <SosBanner />
          <CaregiverSharer />
        </>
      }
    >
      {body}
    </PortalShell>
  );
}
