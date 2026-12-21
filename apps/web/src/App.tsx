import { Navigate, Route, Routes } from 'react-router-dom';
import { lazy, Suspense, type ReactElement } from 'react';
import { useApp } from './state/AppProvider';
import { Login } from './pages/Login';
const AdminPortal = lazy(() => import('./admin/AdminPortal').then((module) => ({ default: module.AdminPortal })));

/** The console needs a signed-in administrator. Anyone else goes back to sign in. */
function RequireAdmin({ children }: { children: ReactElement }) {
  const { session, restoring } = useApp();
  if (restoring) return null;
  if (!session || session.role !== 'admin') return <Navigate to="/login" replace />;
  return children;
}

/**
 * The web app is the administrators' operations console and nothing else. Caregivers, seniors and riders use
 * the mobile app; their web portals were moved out of this app (see removed-web-portals-backup).
 */
export function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<Login />} />
      <Route path="/admin/*" element={<RequireAdmin><Suspense fallback={null}><AdminPortal /></Suspense></RequireAdmin>} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
