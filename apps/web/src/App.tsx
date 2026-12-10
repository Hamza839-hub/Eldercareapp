import { Navigate, Route, Routes } from 'react-router-dom';
import { lazy, Suspense, type ReactElement } from 'react';
import { useApp } from './state/AppProvider';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { CaregiverPortal } from './portal/CaregiverPortal';
import { SeniorPortal } from './portal/SeniorPortal';
import { RiderPortal } from './portal/RiderPortal';
import { AdminHome } from './portal/AdminHome';
import { ActiveSeniorProvider } from './state/useMobile';
import { DmProvider } from './state/dm';
const AdminPortal = lazy(() => import('./admin/AdminPortal').then((module) => ({ default: module.AdminPortal })));

/** Pages need a signed-in person. Otherwise send them to sign in. */
function RequireAdmin({ children }: { children: ReactElement }) {
  const { session, restoring } = useApp();
  if (restoring) return null;
  if (!session) return <Navigate to="/login" replace />;
  if (session.role !== 'admin') return <Navigate to="/circle" replace />;
  return children;
}

function RequireSession({ children }: { children: ReactElement }) {
  const { session, restoring } = useApp();
  if (restoring) return null;
  if (!session) return <Navigate to="/login" replace />;
  return children;
}

/** A caregiver, the person being cared for, and a rider each get their own portal. */
function Home() {
  const { session } = useApp();
  if (session?.role === 'admin') return <AdminHome />;
  return (
    <ActiveSeniorProvider>
      <DmProvider>
        {session?.role === 'senior' ? <SeniorPortal /> : session?.role === 'rider' ? <RiderPortal /> : <CaregiverPortal />}
      </DmProvider>
    </ActiveSeniorProvider>
  );
}

/**
 * Four roles: the caregiver, the senior they care for, the rider caregivers send out, and the administrator
 * who manages all three from the operations console. Family-observer screens are not routed here.
 */
export function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/circle/*" element={<RequireSession><Home /></RequireSession>} />
      <Route path="/admin/*" element={<RequireAdmin><Suspense fallback={null}><AdminPortal /></Suspense></RequireAdmin>} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
