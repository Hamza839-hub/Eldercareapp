import { View } from 'react-native';
import { useMobile } from './state/AppProvider';
import { colors } from './styles';
import { Loading } from './components/ui';
import { Login } from './pages/Login';
import { CaregiverPortal } from './portal/CaregiverPortal';
import { SeniorPortal } from './portal/SeniorPortal';
import { RiderPortal } from './portal/RiderPortal';

/**
 * Three roles for now: the caregiver, the senior they care for, and the rider caregivers send out.
 */
export function App() {
  const { role, restoring } = useMobile();
  if (restoring) return <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center' }}><Loading label="Signing you in…" /></View>;
  if (role === 'caregiver') return <CaregiverPortal />;
  if (role === 'senior') return <SeniorPortal />;
  if (role === 'rider') return <RiderPortal />;
  return <Login />;
}
