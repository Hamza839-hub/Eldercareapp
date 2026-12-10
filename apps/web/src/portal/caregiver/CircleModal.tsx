import { useCallback, useEffect, useState } from 'react';
import { apiCall } from '../../api/client';
import { useMobile } from '../../state/useMobile';
import { alertUser, askConfirm } from '../../lib/dialogs';
import { Badge, Button, Card, Field, Sheet } from '../../components/mui';

interface Member {
  id: string;
  name: string;
  email: string;
  circleRole: string | null;
  isBackupSos: boolean;
}

interface TeamRider {
  id: string;
  name: string;
  phone: string;
  status: string;
  rating: number;
  jobsCompleted: number;
}

interface CirclesResponse {
  circles: Array<{ seniorId: string; seniorName: string; myRole: string | null; members: Member[] }>;
}

const ROLE_LABEL: Record<string, string> = {
  primary: 'Primary caregiver',
  approver: 'Approver',
  active_caregiver: 'Active caregiver',
  family: 'Family observer',
  provider: 'Provider',
  senior: 'Senior',
};

/** Who is in a senior's care circle: backup SOS contacts, removal, and joining another circle with an invite code. */
export function CircleModal({
  visible,
  seniorId,
  seniorName,
  onClose,
}: {
  visible: boolean;
  seniorId: string;
  seniorName: string;
  onClose: () => void;
}) {
  const { refresh } = useMobile();
  const [members, setMembers] = useState<Member[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [teamRiders, setTeamRiders] = useState<TeamRider[]>([]);
  const [riderCode, setRiderCode] = useState('');

  const loadRiders = useCallback(async () => {
    const result = await apiCall<{ riders: TeamRider[] }>('GET', `/family-circles/riders?seniorId=${encodeURIComponent(seniorId)}`);
    if (!result.error) setTeamRiders(result.data?.riders ?? []);
  }, [seniorId]);

  const makeRiderCode = async () => {
    const result = await apiCall<{ code: string }>('POST', '/family-circles/rider-invite', { seniorId });
    if (result.error) return alertUser('No code made', result.error);
    setRiderCode(result.data?.code ?? '');
  };

  const removeRider = async (rider: TeamRider) => {
    if (!askConfirm('Take off the team?', `${rider.name} will stop getting ${seniorName}’s errands and alerts.`)) return;
    const result = await apiCall('DELETE', `/family-circles/riders/${rider.id}?seniorId=${encodeURIComponent(seniorId)}`);
    if (result.error) return alertUser('Not removed', result.error);
    await loadRiders();
  };

  const load = useCallback(async () => {
    const result = await apiCall<CirclesResponse>('GET', '/family-circles/circles');
    const circle = result.data?.circles.find((item) => item.seniorId === seniorId);
    setMembers(circle?.members ?? []);
    setCanManage(Boolean(circle && circle.members.length > 0));
  }, [seniorId]);

  useEffect(() => {
    if (visible) {
      void load();
      void loadRiders();
      setRiderCode('');
      // Someone can join while this is open, so the lists refresh on their own.
      const timer = setInterval(() => { void load(); void loadRiders(); }, 8000);
      return () => clearInterval(timer);
    }
  }, [visible, load, loadRiders]);

  const toggleBackup = async (member: Member) => {
    const result = await apiCall('POST', `/family-circles/members/${member.id}/backup`, { seniorId, isBackupSos: !member.isBackupSos });
    if (result.error) return alertUser('Not changed', result.error);
    await load();
  };

  const remove = async (member: Member) => {
    if (!askConfirm('Remove from circle?', `${member.name} will lose access to ${seniorName}’s care.`)) return;
    const result = await apiCall('DELETE', `/family-circles/members/${member.id}?seniorId=${encodeURIComponent(seniorId)}`);
    if (result.error) return alertUser('Not removed', result.error);
    await load();
  };

  const join = async () => {
    if (!code.trim()) return setProblem('Enter the invite code.');
    setBusy(true);
    setProblem('');
    setNotice('');
    const result = await apiCall('POST', '/family-circles/join', { code: code.trim() });
    setBusy(false);
    if (result.error) return setProblem(result.error);
    setCode('');
    setNotice('You joined the circle. Its senior now appears in your profiles.');
    await refresh();
    await load();
  };

  if (!visible) return null;
  return (
    <Sheet title="Care circle" onClose={onClose}>
      <p className="m-label" style={{ marginTop: 0 }}>Members for {seniorName}</p>
      {!canManage ? <p className="m-sub">Only the primary caregiver can see and manage the member list.</p> : null}
      {members.map((member) => (
        <Card key={member.id}>
          <div className="m-rowb">
            <div className="m-grow">
              <p className="m-strong" style={{ fontSize: 15 }}>{member.name}</p>
              <p className="m-sub">{member.email}</p>
            </div>
            <Badge label={ROLE_LABEL[member.circleRole ?? ''] ?? 'Member'} tone="blue" />
          </div>
          {member.circleRole && member.circleRole !== 'primary' && member.circleRole !== 'senior' ? (
            <div className="m-row">
              <Button title={member.isBackupSos ? 'Remove as SOS backup' : 'Make SOS backup'} variant="secondary" onPress={() => void toggleBackup(member)} />
              <Button title="Remove" variant="danger" onPress={() => void remove(member)} />
            </div>
          ) : null}
        </Card>
      ))}

      <p className="m-label">Riders on the team</p>
      {teamRiders.length === 0 ? <p className="m-sub">No riders yet. Make a rider code and give it to a rider you trust.</p> : null}
      {teamRiders.map((rider) => (
        <Card key={rider.id}>
          <div className="m-rowb">
            <div className="m-grow">
              <p className="m-strong" style={{ fontSize: 15 }}>{rider.name}</p>
              <p className="m-sub">{rider.jobsCompleted} jobs{rider.rating ? ` · rated ${rider.rating.toFixed(1)}` : ''}</p>
            </div>
            <Badge label={rider.status === 'on_job' ? 'On a job' : rider.status === 'online' ? 'Online' : 'Offline'} tone={rider.status === 'offline' ? 'neutral' : 'green'} />
          </div>
          <div className="m-row">
            {rider.phone ? <Button title="Call" variant="secondary" onPress={() => { window.location.href = `tel:${rider.phone.replace(/[^+0-9]/g, '')}`; }} /> : null}
            <Button title="Remove" variant="danger" onPress={() => void removeRider(rider)} />
          </div>
        </Card>
      ))}
      <Button title="Make a rider code" variant="secondary" onPress={() => void makeRiderCode()} />
      {riderCode ? <p className="m-strong" style={{ fontSize: 15, marginTop: 8 }}>Rider code: {riderCode} (valid for 7 days). The rider enters it in their app.</p> : null}

      <p className="m-label">Join another circle</p>
      <p className="m-sub" style={{ marginBottom: 10 }}>Got an invite code from a family member? Enter it to join their senior’s care circle.</p>
      <Field label="Invite code" value={code} onChange={(value) => setCode(value.toUpperCase())} placeholder="ABCD-2345" />
      {problem ? <p className="m-err">{problem}</p> : null}
      {notice ? <p className="m-sub">{notice}</p> : null}
      <Button title={busy ? 'Joining…' : 'Join circle'} onPress={() => void join()} disabled={busy} />
    </Sheet>
  );
}
