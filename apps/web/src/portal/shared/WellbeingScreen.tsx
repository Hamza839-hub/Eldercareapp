import { useState, type ReactNode } from 'react';
import { AlertTriangle, Bell, Footprints, Heart, Info, Pill, Share2, Sun, Activity as ActivityIcon } from 'lucide-react';
import { apiCall } from '../../api/client';
import { useMobile, useActiveSenior } from '../../state/useMobile';
import { Badge, Button, Card, Field, Screen, SectionTitle, Tabs, colors } from '../../components/mui';
import { alertUser } from '../../lib/dialogs';

const subTabs = ['Activity', 'Health', 'Tasks', 'Feelings', 'Family', 'Alerts'] as const;
type SubTab = (typeof subTabs)[number];

const iconCatalog = [
  {
    category: 'Feelings',
    items: [
      ['😊', 'Happy'], ['🙂', 'Content'], ['😄', 'Cheerful'], ['😃', 'Excited'], ['😀', 'Smiling'],
      ['😁', 'Grinning'], ['😂', 'Laughing'], ['🤣', 'Very funny'], ['😌', 'Calm'], ['😍', 'Loved'],
      ['🥰', 'Affectionate'], ['😘', 'Kisses'], ['😎', 'Cool'], ['🤩', 'Amazing'], ['😇', 'Innocent'],
      ['😉', 'Wink'], ['😋', 'Tasty'], ['😜', 'Playful'], ['🤗', 'Hug'], ['😔', 'Sad'],
      ['😢', 'Crying'], ['😭', 'Very upset'], ['😟', 'Worried'], ['😠', 'Annoyed'], ['😡', 'Angry'],
    ],
  },
  {
    category: 'Needs',
    items: [
      ['💊', 'Medicine'], ['💧', 'Water'], ['🍽️', 'Food'], ['🛏️', 'Rest'], ['🚽', 'Toilet'],
      ['🧼', 'Wash'], ['👕', 'Clothes'], ['🧦', 'Socks'], ['🦷', 'Teeth'], ['👓', 'Glasses'],
      ['👂', 'Hearing'], ['🧍', 'Help standing'], ['🚶', 'Walk'], ['🪑', 'Chair'], ['🧎', 'Sit down'],
      ['📞', 'Phone'], ['🆘', 'Help'], ['🏥', 'Hospital'], ['🚑', 'Ambulance'], ['💰', 'Money'],
      ['📝', 'Write'], ['🔑', 'Keys'], ['🧾', 'Bill'], ['✅', 'All good'], ['❌', 'Not now'],
    ],
  },
  {
    category: 'Activities',
    items: [
      ['🚶', 'Walk'], ['🏃', 'Exercise'], ['🧘', 'Meditation'], ['🚴', 'Cycling'], ['🚌', 'Bus'],
      ['🚗', 'Car ride'], ['🛒', 'Shopping'], ['🏦', 'Bank'], ['🏥', 'Clinic'], ['🏡', 'Home'],
      ['📚', 'Reading'], ['✍️', 'Writing'], ['🎨', 'Drawing'], ['🎵', 'Music'], ['🎧', 'Listening'],
      ['📺', 'TV'], ['🎬', 'Movie'], ['🧩', 'Puzzle'], ['🎳', 'Bowling'], ['⚽', 'Football'],
      ['🏌️', 'Golf'], ['🐕', 'Dog'], ['🐈', 'Cat'], ['🌱', 'Gardening'], ['🧹', 'Cleaning'],
    ],
  },
  {
    category: 'Food & drink',
    items: [
      ['☕', 'Coffee'], ['🍵', 'Tea'], ['🥛', 'Milk'], ['🍎', 'Apple'], ['🍌', 'Banana'],
      ['🍞', 'Bread'], ['🥚', 'Eggs'], ['🧀', 'Cheese'], ['🍲', 'Soup'], ['🥣', 'Cereal'],
      ['🍗', 'Chicken'], ['🐟', 'Fish'], ['🥦', 'Broccoli'], ['🥕', 'Carrot'], ['🍪', 'Biscuit'],
      ['🍰', 'Cake'], ['🍫', 'Chocolate'], ['🍯', 'Honey'], ['🧂', 'Salt'], ['🍊', 'Orange'],
      ['🍇', 'Grapes'], ['🥗', 'Salad'], ['🍕', 'Pizza'], ['🍜', 'Noodles'], ['🍺', 'Drink'],
    ],
  },
  {
    category: 'Health',
    items: [
      ['❤️', 'Heart'], ['🩺', 'Doctor'], ['💓', 'Pulse'], ['🩸', 'Blood'], ['🌡️', 'Temperature'],
      ['🩹', 'Plaster'], ['🧠', 'Mind'], ['🫁', 'Breathing'], ['🦵', 'Legs'], ['🦶', 'Feet'],
      ['👀', 'Eyes'], ['👄', 'Mouth'], ['🦷', 'Teeth'], ['💤', 'Sleep'], ['🧘', 'Relax'],
      ['💪', 'Strength'], ['🩻', 'X-ray'], ['🔬', 'Test'], ['💉', 'Injection'], ['🧬', 'Health'],
      ['🫀', 'Cardio'], ['😷', 'Mask'], ['🤒', 'Fever'], ['🤕', 'Pain'], ['🛌', 'Bed'],
    ],
  },
  {
    category: 'People',
    items: [
      ['👵', 'Grandma'], ['👴', 'Grandad'], ['👨', 'Man'], ['👩', 'Woman'], ['👧', 'Girl'],
      ['👦', 'Boy'], ['🧓', 'Elder'], ['👶', 'Baby'], ['🦸', 'Hero'], ['🧙', 'Wizard'],
      ['👨‍⚕️', 'Doctor'], ['👩‍⚕️', 'Nurse'], ['👮', 'Police'], ['🧑‍🍳', 'Cook'], ['👨‍🏫', 'Teacher'],
      ['👩‍🎨', 'Artist'], ['👷', 'Worker'], ['🧑‍🔧', 'Repair'], ['👨‍💼', 'Manager'], ['👩‍💼', 'Officer'],
      ['🧑‍🎓', 'Student'], ['🧔', 'Beard'], ['👱‍♀️', 'Blonde'], ['👳', 'Hat'], ['🤝', 'Friends'],
    ],
  },
  {
    category: 'Places',
    items: [
      ['🏠', 'House'], ['🏡', 'Home'], ['🏥', 'Hospital'], ['🏦', 'Bank'], ['🏫', 'School'],
      ['⛪', 'Church'], ['🛒', 'Store'], ['🏞️', 'Park'], ['🌊', 'Sea'], ['🏖️', 'Beach'],
      ['🚏', 'Bus stop'], ['🚉', 'Station'], ['✈️', 'Airport'], ['🚢', 'Port'], ['🗺️', 'Map'],
      ['📍', 'Location'], ['🛣️', 'Road'], ['🌳', 'Trees'], ['🏢', 'Office'], ['🏭', 'Factory'],
      ['🏛️', 'Museum'], ['🎪', 'Circus'], ['🎡', 'Fair'], ['⛲', 'Fountain'], ['🗻', 'Mountain'],
    ],
  },
  {
    category: 'Safety & time',
    items: [
      ['⏰', 'Alarm'], ['📅', 'Calendar'], ['🌅', 'Sunrise'], ['🌇', 'Sunset'], ['🌙', 'Night'],
      ['⭐', 'Star'], ['☀️', 'Sun'], ['🌧️', 'Rain'], ['❄️', 'Snow'], ['⚡', 'Storm'],
      ['🔔', 'Bell'], ['🚨', 'Siren'], ['🚸', 'Crossing'], ['🛑', 'Stop'], ['⚠️', 'Warning'],
      ['🔒', 'Locked'], ['🔓', 'Unlocked'], ['👁️', 'Watch'], ['📹', 'Camera'], ['📡', 'Signal'],
      ['🔋', 'Battery'], ['📶', 'Network'], ['🆗', 'Okay'], ['🆘', 'SOS'], ['🕊️', 'Peace'],
    ],
  },
] as const;

const allIcons = iconCatalog.flatMap((group) =>
  group.items.map(([emoji, label]) => ({ emoji, label, category: group.category })),
);


/** The phone uses Material icon names from the server; map the common ones, fall back by priority. */
function EventIcon({ name, size, color }: { name?: string; size: number; color: string }): ReactNode {
  const props = { size, color };
  switch (name) {
    case 'wb-sunny': return <Sun {...props} />;
    case 'warning': return <AlertTriangle {...props} />;
    case 'notifications': case 'notifications-active': return <Bell {...props} />;
    case 'directions-walk': case 'door-front': return <Footprints {...props} />;
    case 'favorite': case 'monitor-heart': return <Heart {...props} />;
    case 'medication': return <Pill {...props} />;
    case 'show-chart': return <ActivityIcon {...props} />;
    default: return <Info {...props} />;
  }
}

export function WellbeingScreen() {
  const { data } = useMobile();
  const [tab, setTab] = useState<SubTab>('Activity');
  const [seniorId, setSeniorId] = useActiveSenior();

  return (
    <Screen title="Wellbeing & Safety" subtitle="Sensors, daily care and family connection">
      <div className="m-chips">
        {data.seniors.map((senior) => (
          <button key={senior.id} type="button" onClick={() => setSeniorId(senior.id)} className={seniorId === senior.id ? 'm-chip active' : 'm-chip'}>
            {senior.name.split(' ')[0]}
          </button>
        ))}
      </div>

      <Tabs items={subTabs} value={tab} onChange={setTab} />

      {tab === 'Activity' && <ActivityPanel seniorId={seniorId} />}
      {tab === 'Health' && <HealthPanel seniorId={seniorId} />}
      {tab === 'Tasks' && <TasksPanel seniorId={seniorId} />}
      {tab === 'Feelings' && <FeelingsPanel seniorId={seniorId} />}
      {tab === 'Family' && <FamilyPanel />}
      {tab === 'Alerts' && <AlertsPanel seniorId={seniorId} />}
    </Screen>
  );
}

function ActivityPanel({ seniorId }: { seniorId: string }) {
  const { data } = useMobile();
  const events = data.sensorEvents.filter((item) => item.seniorId === seniorId);
  const wakeUp = events.find((item) => item.kind === 'first-motion' || item.kind === 'wake-up');

  return (
    <div className="m-grid">
      <Card>
        <SectionTitle title="Automatic sensors" hint="Passive monitoring · no buttons to press" />
        <div className="m-line">
          <Sun size={28} color={colors.amber} />
          <div className="m-grow">
            <p className="m-strong">When did they wake up?</p>
            <p className="m-hint">{wakeUp ? `First motion at ${wakeUp.at} · ${wakeUp.date}` : 'No motion recorded yet today'}</p>
          </div>
        </div>
      </Card>
      <Card>
        <SectionTitle title="Today's activity" hint={`${events.length} automatic events`} />
        {events.map((event) => (
          <div key={event.id} className="m-line m-line-top">
            <span className="m-event-icon" style={{ background: event.priority === 'critical' ? colors.red : event.priority === 'warning' ? colors.amber : colors.blue }}>
              <EventIcon name={event.icon} size={17} color="#fff" />
            </span>
            <div className="m-grow">
              <div className="m-row-between">
                <p className="m-strong">{event.title}</p>
                <span className="m-time">{event.at}</span>
              </div>
              <p className="m-hint">{event.detail}</p>
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}

function HealthPanel({ seniorId }: { seniorId: string }) {
  const { data, call } = useMobile();
  const reminders = data.reminders.filter((item) => item.seniorId === seniorId);

  const confirm = (id: string) =>
    void call('POST', `/monitoring/reminders/${id}/confirm`, {}, (draft) => {
      const reminder = draft.reminders.find((item) => item.id === id);
      if (reminder) reminder.confirmedAt = 'Today, just now';
    });

  return (
    <Card>
      <SectionTitle title="Daily health reminders" hint="Tap confirm so the family knows it happened" />
      {reminders.map((reminder) => (
        <div key={reminder.id} className="m-line m-line-top" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 0 }}>
          <div className="m-row-between">
            <div className="m-grow">
              <p className="m-strong">{reminder.title}</p>
              <p className="m-hint">{reminder.detail}</p>
              <span className="m-time">{reminder.date} · {reminder.time}</span>
            </div>
            {reminder.confirmedAt ? (
              <Badge label="confirmed" tone="green" />
            ) : (
              <Button title="Confirm" onPress={() => confirm(reminder.id)} style={{ marginTop: 0 }} />
            )}
          </div>
          {reminder.confirmedAt ? <p className="m-hint">Done at {reminder.confirmedAt}</p> : null}
        </div>
      ))}
    </Card>
  );
}

function TasksPanel({ seniorId }: { seniorId: string }) {
  const { data, call } = useMobile();
  const [note, setNote] = useState('');
  const tasks = data.tasks.filter((item) => item.seniorId === seniorId && item.status === 'upcoming');
  const reminders = data.reminders.filter((item) => item.seniorId === seniorId && !item.confirmedAt);

  const share = (label: string, emoji: string) => {
    void call('POST', '/monitoring/messages', {
      seniorId, emoji, label, category: 'Tasks', note: note || 'Shared from daily tasks',
    }, (draft) => {
      draft.careMessages.unshift({
        id: `cm-${Date.now()}`, seniorId, emoji, label, category: 'Tasks',
        note, at: 'Just now', sender: 'Care circle', sharedWithFamily: true,
      });
      draft.feed.unshift({
        id: `f-${Date.now()}`, seniorId, category: 'care-needs',
        title: `${emoji} ${label}`, description: note || 'Shared from daily tasks',
        timestamp: 'Just now', actor: 'Care circle',
      });
    });
    setNote('');
  };

  return (
    <div className="m-grid">
      <Card>
        <SectionTitle title="My tasks today" hint={`${tasks.length + reminders.length} things to do`} />
        {reminders.map((reminder) => (
          <div key={reminder.id} className="m-line">
            <span className="m-time">{reminder.time}</span>
            <div className="m-grow">
              <p className="m-strong">{reminder.title}</p>
              <p className="m-hint">{reminder.detail}</p>
            </div>
            <button type="button" className="m-link-btn" onClick={() => share(reminder.title, '✅')} aria-label={`Share ${reminder.title}`}><Share2 size={19} /></button>
          </div>
        ))}
        {tasks.map((task) => (
          <div key={task.id} className="m-line">
            <span className="m-time">{task.dueDate}</span>
            <div className="m-grow">
              <p className="m-strong">{task.title}</p>
              <p className="m-hint">{task.notes}</p>
            </div>
            <button type="button" className="m-link-btn" onClick={() => share(task.title, '📝')} aria-label={`Share ${task.title}`}><Share2 size={19} /></button>
          </div>
        ))}
      </Card>
      <Card>
        <Field label="Note to include when sharing" value={note} onChange={setNote} placeholder="Optional context for the family" />
        <p className="m-hint">Tap the share icon on any task to send it to the family activity feed.</p>
      </Card>
    </div>
  );
}

function FeelingsPanel({ seniorId }: { seniorId: string }) {
  const { data, call, user } = useMobile();
  const [category, setCategory] = useState<string>('All');
  const [note, setNote] = useState('');
  const [sent, setSent] = useState('');
  const visible = category === 'All' ? allIcons : allIcons.filter((item) => item.category === category);
  const recent = data.careMessages.filter((item) => item.seniorId === seniorId).slice(0, 5);

  const send = (emoji: string, label: string, itemCategory: string) => {
    void call('POST', '/monitoring/messages', {
      seniorId, emoji, label, category: itemCategory, note, sender: user?.name ?? 'Senior',
    }, (draft) => {
      draft.careMessages.unshift({
        id: `cm-${Date.now()}`, seniorId, emoji, label, category: itemCategory,
        note, at: 'Just now', sender: user?.name ?? 'Senior', sharedWithFamily: true,
      });
      draft.feed.unshift({
        id: `f-${Date.now()}`, seniorId, category: 'care-needs',
        title: `${emoji} ${label}`, description: note || `Shared from ${itemCategory} icons`,
        timestamp: 'Just now', actor: user?.name ?? 'Senior',
      });
    });
    setSent(`${emoji} ${label} shared with your family`);
    setNote('');
  };

  return (
    <div className="m-grid">
      <Card>
        <SectionTitle title="Express feelings & care needs" hint={`${allIcons.length} special icons · simply tap one to share`} />
        <Field label="Optional message" value={note} onChange={setNote} placeholder="Add a few words for your family" />
        <div className="m-chips">
          {['All', ...iconCatalog.map((group) => group.category)].map((item) => (
            <button key={item} type="button" onClick={() => setCategory(item)} className={category === item ? 'm-chip active' : 'm-chip'}>{item}</button>
          ))}
        </div>
        <div className="m-icon-grid">
          {visible.map((item, index) => (
            <button key={`${item.emoji}-${index}`} type="button" className="m-icon-cell" title={item.label} aria-label={item.label} onClick={() => send(item.emoji, item.label, item.category)}>
              {item.emoji}
            </button>
          ))}
        </div>
        {sent ? <p className="m-sent">{sent}</p> : null}
      </Card>
      <Card>
        <SectionTitle title="Recently shared" hint="Everyone in the care circle can see these" />
        {recent.map((message) => (
          <div key={message.id} className="m-line">
            <span style={{ fontSize: 22 }}>{message.emoji}</span>
            <div className="m-grow">
              <p className="m-strong">{message.label}</p>
              <p className="m-hint">{message.note || message.category} · {message.at}</p>
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}

function FamilyPanel() {
  const { data, call } = useMobile();

  const toggle = (id: string, sharing: boolean) =>
    void call('PATCH', `/monitoring/family-map/${id}`, { sharing }, (draft) => {
      const location = draft.familyLocations.find((item) => item.id === id);
      if (location) { location.sharing = sharing; location.lastSeen = 'Just now'; }
    });

  return (
    <div className="m-grid">
      <Card>
        <SectionTitle title="Private family map" hint="Only your care circle can see these locations" />
        <div className="m-fmap">
          {data.familyLocations.map((person) => (
            <div key={person.id} className="m-fmap-pin" style={{ left: `${person.x}%`, top: `${person.y}%` }}>
              <span className="m-fmap-dot" style={{ background: person.sharing ? person.color : colors.muted }}>{person.name[0]}</span>
              <span className="m-fmap-label">{person.place}</span>
            </div>
          ))}
          <div className="m-fmap-legend">
            <p className="m-hint" style={{ margin: 0 }}>Private · {data.familyLocations.filter((item) => item.sharing).length} sharing</p>
          </div>
        </div>
      </Card>
      <Card>
        <SectionTitle title="Family members" hint="Location sharing is opt-in and can be paused" />
        {data.familyLocations.map((person) => (
          <div key={person.id} className="m-line">
            <span className="m-fmap-dot" style={{ background: person.sharing ? person.color : colors.muted }}>{person.name[0]}</span>
            <div className="m-grow">
              <p className="m-strong">{person.name}</p>
              <p className="m-hint">{person.relation} · {person.place} · {person.lastSeen}</p>
            </div>
            <button type="button" className="m-link-btn" onClick={() => toggle(person.id, !person.sharing)}>
              <Badge label={person.sharing ? 'sharing' : 'paused'} tone={person.sharing ? 'green' : 'neutral'} />
            </button>
          </div>
        ))}
      </Card>
    </div>
  );
}

function AlertsPanel({ seniorId }: { seniorId: string }) {
  const { data, call } = useMobile();
  const events = data.sensorEvents.filter((item) => item.seniorId === seniorId && item.priority !== 'info');
  const active = data.incidents.filter((item) => !item.resolvedAt);

  const panic = async () => {
    const result = await call('POST', '/sos/trigger', { seniorId, type: 'active', reason: 'Panic button · urgent' });
    if (!result) alertUser('Alert not sent', 'Check the connection, or call 911 directly.');
  };

  // The ride fare comes from the server's price list, so the app sends no amount.
  const hospital = async () => {
    const result = await apiCall('POST', '/concierge/requests', {
      title: 'Ride to hospital', description: 'Urgent transport requested from the safety screen',
      seniorId, type: 'ride',
    });
    if (result.error) alertUser('Request not sent', result.error);
  };

  return (
    <div className="m-grid">
      <Card>
        <SectionTitle title="Protect your family" hint="Automatic notifications and one-tap help" />
        <Button title="PANIC · alert everyone" variant="danger" onPress={() => void panic()} />
        <Button title="'Go to' hospital" variant="secondary" onPress={() => void hospital()} />
        {active.length > 0 ? <p style={{ marginTop: 10 }}><Badge label={`${active.length} active SOS`} tone="red" /></p> : null}
      </Card>
      {active.map((incident) => (
        <Card key={incident.id}>
          <div className="m-row-between">
            <p className="m-strong">{incident.id} · {incident.reason ?? 'Emergency'}</p>
            <Badge label={incident.riderStatus ?? 'alerted'} tone="amber" />
          </div>
          <p className="m-hint">
            {incident.riderName ?? 'Nearest rider'} alerted directly · ETA {incident.etaMinutes ?? '?'} min · {incident.status.replaceAll('_', ' ')}
          </p>
        </Card>
      ))}
      <Card>
        <SectionTitle title="Automatic notifications" hint="Sent to family and caregivers as events happen" />
        {events.map((event) => (
          <div key={event.id} className="m-line">
            <EventIcon name={event.icon} size={20} color={event.priority === 'critical' ? colors.red : colors.amber} />
            <div className="m-grow">
              <p className="m-strong">{event.title}</p>
              <p className="m-hint">{event.detail} · {event.at}</p>
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}
