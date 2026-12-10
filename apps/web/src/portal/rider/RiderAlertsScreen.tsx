import { AlertTriangle, Phone, ShieldAlert } from 'lucide-react';
import type { SosIncident, SosRiderStage } from '@eldercare/shared';
import { useMobile, useRiderId } from '../../state/useMobile';
import { Avatar, Badge, Button, Card, Screen, SectionTitle, colors } from '../../components/mui';
import { askConfirm } from '../../lib/dialogs';
import { Reach } from './Reach';

const stageTone = (stage?: SosRiderStage) =>
  stage === 'on_site' ? 'purple' : stage === 'en_route' ? 'blue' : 'amber';

const hint = { fontSize: 13, color: colors.muted, marginTop: 4, marginBottom: 0 } as const;

export function RiderAlertsScreen() {
  const RIDER_ID = useRiderId();
  const riderLabel = useMobile().user?.name ?? 'Your rider';
  const { data, call } = useMobile();
  const open = data.incidents.filter(
    (item) => !item.resolvedAt && !item.status.includes('ARCHIVED'),
  );
  const assigned = open.filter((item) => item.riderId === RIDER_ID);
  const offered = open.filter((item) => !item.riderId);
  const live = assigned.length > 0 || offered.length > 0;

  const accept = (incident: SosIncident) =>
    void call('POST', `/sos/${incident.id}/dispatch-rider`, { riderId: RIDER_ID }, (draft) => {
      const found = draft.incidents.find((item) => item.id === incident.id);
      if (found) {
        found.riderId = RIDER_ID;
        found.riderName = riderLabel;
        found.riderStatus = 'alerted';
        found.etaMinutes = 4;
        found.status = 'FIELD_CHECK_IN_PROGRESS';
        found.timeline.push({
          state: 'FIELD_CHECK_IN_PROGRESS',
          at: 'Just now',
          note: `${riderLabel} accepted the direct SOS alert.`,
        });
      }
    });

  const stage = (incident: SosIncident, next: SosRiderStage) =>
    void call(
      'POST',
      `/sos/${incident.id}/rider/${next === 'en_route' ? 'accept' : 'on-site'}`,
      { riderId: RIDER_ID },
      (draft) => {
        const found = draft.incidents.find((item) => item.id === incident.id);
        if (found) {
          found.riderStatus = next;
          found.timeline.push({
            state: next === 'en_route' ? 'RIDER_EN_ROUTE' : 'RIDER_ON_SITE',
            at: 'Just now',
            note: next === 'en_route' ? 'Accepted · heading to the senior.' : 'Arrived at the doorstep.',
          });
        }
      },
    );

  const safe = (incident: SosIncident) =>
    void call('POST', `/sos/${incident.id}/rider/safe`, { riderId: RIDER_ID }, (draft) => {
      const found = draft.incidents.find((item) => item.id === incident.id);
      if (found) {
        found.status = 'RESOLVED_SAFE';
        found.resolvedAt = 'Just now';
        found.timeline.push({
          state: 'RESOLVED_SAFE',
          at: 'Just now',
          note: 'Rider confirmed the senior is safe.',
        });
      }
    });

  /** Records the request on the server, then opens the dialer. Nothing is dialed without confirmation. */
  const emergency911 = (incident: SosIncident) => {
    if (!askConfirm('Call 911 now?', `Your device will dial 911 for ${incident.reason ?? 'this emergency'} at ${incident.location}.`)) return;
    void call('POST', `/sos/${incident.id}/911`, {});
    window.location.href = 'tel:911';
  };

  return (
    <Screen title="SOS Alerts" subtitle="Direct link from seniors in trouble">
      <Card style={live ? { background: colors.red, borderColor: colors.red } : undefined}>
        <div className="m-row">
          <AlertTriangle size={24} color={live ? '#fff' : colors.muted} />
          <div className="m-grow" style={{ flex: 1 }}>
            <p className="m-strong" style={live ? { color: '#fff' } : undefined}>Direct SOS link is active</p>
            <p style={{ ...hint, ...(live ? { color: '#fff' } : {}) }}>
              {assigned.length} assigned · {offered.length} waiting for a rider
            </p>
          </div>
        </div>
      </Card>

      <SectionTitle title="Assigned to me" hint="Senior SOS alerts routed straight to your phone" />
      {assigned.length === 0 ? (
        <Card><p style={{ ...hint, marginTop: 0 }}>No direct SOS assignments right now.</p></Card>
      ) : null}
      <div className="m-grid">
        {assigned.map((incident) => {
          const senior = data.seniors.find((item) => item.id === incident.seniorId);
          return (
            <Card key={incident.id} style={{ borderColor: colors.red }}>
              <div className="m-row-between">
                <div className="m-row" style={{ flexWrap: 'nowrap' }}>
                  <Avatar initials={senior?.initials ?? '?'} photo={senior?.photo} color={colors.red} size={42} />
                  <div>
                    <p className="m-strong">{senior?.name ?? incident.seniorId}</p>
                    <p style={hint}>{incident.id} · {incident.triggeredAt}</p>
                  </div>
                </div>
                <Badge label={incident.riderStatus ?? 'alerted'} tone={stageTone(incident.riderStatus)} />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#fde9ec', borderRadius: 9, padding: 10, marginTop: 12 }}>
                <ShieldAlert size={18} color={colors.red} />
                <span style={{ fontSize: 13, fontWeight: 800, color: colors.red }}>{incident.reason ?? 'Emergency SOS'}</span>
              </div>
              <p style={hint}>
                {incident.location}
                {incident.distanceKm !== undefined ? ` · ${incident.distanceKm} km away` : ' · distance unknown until GPS is shared'}
                {incident.etaMinutes !== undefined ? ` · ETA ${incident.etaMinutes} min` : ''}
              </p>

              {/* Medical details are withheld from riders by the server unless the senior's care team shares them. */}
              {senior && (senior.bloodType || senior.allergies.length > 0 || senior.conditions.length > 0) ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginTop: 12 }}>
                    <div style={{ flex: 1 }}>
                      <p className="m-label">Blood type</p>
                      <p className="m-strong">{senior.bloodType || '—'}</p>
                    </div>
                    <div style={{ flex: 2 }}>
                      <p className="m-label">Allergies</p>
                      <p className="m-strong">{senior.allergies.join(', ') || '—'}</p>
                    </div>
                  </div>
                  <p style={hint}>Conditions: {senior.conditions.join(', ') || '—'}</p>
                </>
              ) : (
                <p style={hint}>Medical details are not shown to riders.</p>
              )}

              <Reach senior={senior} />
              <div className="m-row">
                {(!incident.riderStatus || incident.riderStatus === 'alerted') && (
                  <Button title="Accept · I'm en route" onPress={() => stage(incident, 'en_route')} />
                )}
                {incident.riderStatus === 'en_route' && (
                  <Button title="Arrived on site" onPress={() => stage(incident, 'on_site')} />
                )}
                {incident.riderStatus === 'on_site' ? (
                  <>
                    <Button title="Confirm safe" variant="success" onPress={() => safe(incident)} />
                    <Button title="Call 911" variant="danger" onPress={() => emergency911(incident)} />
                  </>
                ) : null}
              </div>

              <div style={{ marginTop: 14 }}><SectionTitle title="Incident timeline" /></div>
              {incident.timeline.map((entry, index) => (
                <div key={`${entry.state}-${index}`} className="m-timeline">
                  <p className="m-strong">{entry.state.replaceAll('_', ' ')}</p>
                  <p style={hint}>{entry.note} · {entry.at}</p>
                </div>
              ))}
              {senior?.emergencyContacts.map((contact) => (
                <div key={contact.id} className="m-row" style={{ gap: 6, marginTop: 8 }}>
                  <Phone size={15} color={colors.green} />
                  <span style={{ fontSize: 13, color: colors.muted }}>{contact.name} · {contact.phone}</span>
                </div>
              ))}
            </Card>
          );
        })}
      </div>

      <SectionTitle title="Emergency jobs waiting" hint="Senior alerts without a rider yet" />
      {offered.length === 0 ? (
        <Card><p style={{ ...hint, marginTop: 0 }}>Every open SOS has a rider assigned.</p></Card>
      ) : null}
      <div className="m-grid">
        {offered.map((incident) => {
          const senior = data.seniors.find((item) => item.id === incident.seniorId);
          return (
            <Card key={incident.id}>
              <div className="m-row-between">
                <p className="m-strong">{senior?.name ?? incident.seniorId}</p>
                <Badge label={incident.status} tone="red" />
              </div>
              <p style={hint}>{incident.reason} · {incident.location}</p>
              <Button title="Accept emergency" onPress={() => accept(incident)} />
            </Card>
          );
        })}
      </div>
    </Screen>
  );
}
