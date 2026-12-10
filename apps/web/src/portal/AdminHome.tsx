import { useNavigate } from 'react-router-dom';
import { Settings } from 'lucide-react';
import { PortalShell, type Tab } from '../components/PortalShell';
import { Button, Card, Screen } from '../components/mui';

const TABS: Tab[] = [{ key: 'admin', label: 'Admin console', icon: <Settings size={18} aria-hidden="true" /> }];

/** What an administrator sees under /circle: the same shell as the other roles, with a tab into the console. */
export function AdminHome() {
  const navigate = useNavigate();
  const open = () => navigate('/admin/people');
  return (
    <PortalShell roleLabel="Admin" tabs={TABS} activeKey="admin" onSelect={open}>
      <Screen title="Admin" subtitle="Operations console for people, riders and dispatch.">
        <Card>
          <p className="m-hint">Caregiver, senior and rider screens belong to those accounts. Sign in as one of them to see their view.</p>
          <Button title="Open the admin console" onPress={open} />
        </Card>
      </Screen>
    </PortalShell>
  );
}
