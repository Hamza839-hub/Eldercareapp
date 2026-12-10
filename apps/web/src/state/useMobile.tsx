import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { useApp } from './AppProvider';
import type { AccountUser } from '../api/client';

/**
 * Gives the web screens the same hook the phone app's screens use, so a screen ported from
 * apps/mobile/src can keep its logic. It is a thin layer over useApp().
 */
export type MobileRole = 'senior' | 'caregiver' | 'rider';

interface ActiveSenior {
  selected: string;
  setSelected: (id: string) => void;
}
const ActiveSeniorContext = createContext<ActiveSenior>({ selected: '', setSelected: () => undefined });

/** Wrap each portal in this so the chosen senior carries across tabs. */
export function ActiveSeniorProvider({ children }: { children: ReactNode }) {
  const [selected, setSelected] = useState('');
  const value = useMemo(() => ({ selected, setSelected }), [selected]);
  return <ActiveSeniorContext.Provider value={value}>{children}</ActiveSeniorContext.Provider>;
}

export function useMobile() {
  const app = useApp();
  const { selected, setSelected } = useContext(ActiveSeniorContext);
  const session = app.session;
  const role: MobileRole | null = !session ? null : session.role === 'senior' ? 'senior' : session.role === 'rider' ? 'rider' : 'caregiver';
  const user: AccountUser | null = session
    ? {
        id: session.id,
        name: session.name,
        email: session.email,
        role: session.role,
        riderId: session.riderId,
        seniorIds: session.circles.map((circle) => circle.seniorId),
      }
    : null;
  const known = app.data.seniors.map((item) => item.id);
  const activeSeniorId =
    selected && known.includes(selected) ? selected : role === 'senior' ? user?.seniorIds[0] ?? '' : known[0] ?? '';
  return {
    data: app.data,
    user,
    role,
    activeSeniorId,
    setActiveSeniorId: setSelected,
    online: app.online,
    logout: app.logout,
    update: app.update,
    call: app.call,
    refresh: app.refresh,
  };
}

export function useActiveSenior(): [string, (id: string) => void] {
  const { activeSeniorId, setActiveSeniorId } = useMobile();
  return [activeSeniorId, setActiveSeniorId];
}

/** The fleet record this rider account acts as. Empty for other accounts. */
export function useRiderId(): string {
  return useMobile().user?.riderId ?? '';
}
