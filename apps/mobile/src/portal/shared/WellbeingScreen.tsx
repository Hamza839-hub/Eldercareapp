import { themed } from '../../theme';
import { Alert } from 'react-native';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { apiCall } from '../../api/client';
import { useMobile, useActiveSenior } from '../../state/AppProvider';
import { Badge, Button, Card, Field, Screen, SectionTitle, Tabs } from '../../components/ui';
import { colors, rd, inkOn } from '../../styles';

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

export function WellbeingScreen() {
  const { data } = useMobile();
  const [tab, setTab] = useState<SubTab>('Activity');
  const [seniorId, setSeniorId] = useActiveSenior();

  return (
    <Screen title="Wellbeing & Safety" subtitle="Sensors, daily care and family connection">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips}>
        {data.seniors.map((senior) => (
          <TouchableOpacity key={senior.id} onPress={() => setSeniorId(senior.id)} style={[styles.chip, seniorId === senior.id && styles.chipActive]}>
            <Text style={[styles.chipText, seniorId === senior.id && styles.chipTextActive]}>{senior.name.split(' ')[0]}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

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
    <>
      <Card>
        <SectionTitle title="Automatic sensors" hint="Passive monitoring · no buttons to press" />
        <View style={styles.wakeRow}>
          <MaterialIcons name="wb-sunny" size={28} color={colors.amber} />
          <View style={{ flex: 1 }}>
            <Text style={styles.strong}>When did they wake up?</Text>
            <Text style={styles.hint}>{wakeUp ? `First motion at ${wakeUp.at} · ${wakeUp.date}` : 'No motion recorded yet today'}</Text>
          </View>
        </View>
      </Card>
      <Card>
        <SectionTitle title="Today's activity" hint={`${events.length} automatic events`} />
        {events.map((event) => (
          <View key={event.id} style={styles.timelineRow}>
            <View style={[styles.eventIcon, event.priority === 'critical' ? styles.iconCritical : event.priority === 'warning' ? styles.iconWarning : styles.iconInfo]}>
              <MaterialIcons name={event.icon as 'info'} size={17} color={inkOn(event.priority === 'critical' ? colors.red : event.priority === 'warning' ? colors.amber : colors.blue)} />
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.rowBetween}>
                <Text style={styles.strong}>{event.title}</Text>
                <Text style={styles.time}>{event.at}</Text>
              </View>
              <Text style={styles.hint}>{event.detail}</Text>
            </View>
          </View>
        ))}
      </Card>
    </>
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
        <View key={reminder.id} style={styles.reminder}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={styles.strong}>{reminder.title}</Text>
              <Text style={styles.hint}>{reminder.detail}</Text>
              <Text style={styles.time}>{reminder.date} · {reminder.time}</Text>
            </View>
            {reminder.confirmedAt ? (
              <Badge label="confirmed" tone="green" />
            ) : (
              <Button title="Confirm" onPress={() => confirm(reminder.id)} />
            )}
          </View>
          {reminder.confirmedAt ? <Text style={styles.hint}>Done at {reminder.confirmedAt}</Text> : null}
        </View>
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
    <>
      <Card>
        <SectionTitle title="My tasks today" hint={`${tasks.length + reminders.length} things to do`} />
        {reminders.map((reminder) => (
          <View key={reminder.id} style={styles.taskRow}>
            <Text style={styles.time}>{reminder.time}</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.strong}>{reminder.title}</Text>
              <Text style={styles.hint}>{reminder.detail}</Text>
            </View>
            <TouchableOpacity onPress={() => share(reminder.title, '✅')}>
              <MaterialIcons name="share" size={19} color={colors.blue} />
            </TouchableOpacity>
          </View>
        ))}
        {tasks.map((task) => (
          <View key={task.id} style={styles.taskRow}>
            <Text style={styles.time}>{task.dueDate}</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.strong}>{task.title}</Text>
              <Text style={styles.hint}>{task.notes}</Text>
            </View>
            <TouchableOpacity onPress={() => share(task.title, '📝')}>
              <MaterialIcons name="share" size={19} color={colors.blue} />
            </TouchableOpacity>
          </View>
        ))}
      </Card>
      <Card>
        <Field label="Note to include when sharing" value={note} onChange={setNote} placeholder="Optional context for the family" />
        <Text style={styles.hint}>Tap the share icon on any task to send it to the family activity feed.</Text>
      </Card>
    </>
  );
}

function FeelingsPanel({ seniorId }: { seniorId: string }) {
  const { user } = useMobile();
  const { data, call } = useMobile();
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
    <>
      <Card>
        <SectionTitle title="Express feelings & care needs" hint={`${allIcons.length} special icons · simply tap one to share`} />
        <Field label="Optional message" value={note} onChange={setNote} placeholder="Add a few words for your family" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips}>
          {['All', ...iconCatalog.map((group) => group.category)].map((item) => (
            <TouchableOpacity key={item} onPress={() => setCategory(item)} style={[styles.chip, category === item && styles.chipActive]}>
              <Text style={[styles.chipText, category === item && styles.chipTextActive]}>{item}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <View style={styles.iconGrid}>
          {visible.map((item, index) => (
            <TouchableOpacity
              key={`${item.emoji}-${index}`}
              style={styles.iconButton}
              onPress={() => send(item.emoji, item.label, item.category)}
            >
              <Text style={styles.emoji}>{item.emoji}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {sent ? <Text style={styles.sent}>{sent}</Text> : null}
      </Card>
      <Card>
        <SectionTitle title="Recently shared" hint="Everyone in the care circle can see these" />
        {recent.map((message) => (
          <View key={message.id} style={styles.taskRow}>
            <Text style={styles.emoji}>{message.emoji}</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.strong}>{message.label}</Text>
              <Text style={styles.hint}>{message.note || message.category} · {message.at}</Text>
            </View>
          </View>
        ))}
      </Card>
    </>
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
    <>
      <Card>
        <SectionTitle title="Private family map" hint="Only your care circle can see these locations" />
        <View style={styles.map}>
          {data.familyLocations.map((person) => (
            <View key={person.id} style={[styles.mapPin, { left: `${person.x}%`, top: `${person.y}%` }]}>
              <View style={[styles.pin, { backgroundColor: person.sharing ? person.color : colors.muted }]}>
                <Text style={styles.pinText}>{person.name[0]}</Text>
              </View>
              <Text style={styles.pinLabel}>{person.place}</Text>
            </View>
          ))}
          <View style={styles.mapLegend}>
            <Text style={styles.hint}>Private · {data.familyLocations.filter((item) => item.sharing).length} sharing</Text>
          </View>
        </View>
      </Card>
      <Card>
        <SectionTitle title="Family members" hint="Location sharing is opt-in and can be paused" />
        {data.familyLocations.map((person) => (
          <View key={person.id} style={styles.taskRow}>
            <View style={[styles.avatar, { backgroundColor: person.sharing ? person.color : colors.muted }]}>
              <Text style={styles.pinText}>{person.name[0]}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.strong}>{person.name}</Text>
              <Text style={styles.hint}>{person.relation} · {person.place} · {person.lastSeen}</Text>
            </View>
            <TouchableOpacity onPress={() => toggle(person.id, !person.sharing)}>
              <Badge label={person.sharing ? 'sharing' : 'paused'} tone={person.sharing ? 'green' : 'neutral'} />
            </TouchableOpacity>
          </View>
        ))}
      </Card>
    </>
  );
}

function AlertsPanel({ seniorId }: { seniorId: string }) {
  const { data, call } = useMobile();
  const events = data.sensorEvents.filter((item) => item.seniorId === seniorId && item.priority !== 'info');
  const active = data.incidents.filter((item) => !item.resolvedAt);

  const panic = async () => {
    const result = await call('POST', '/sos/trigger', { seniorId, type: 'active', reason: 'Panic button · urgent' });
    if (!result) Alert.alert('Alert not sent', 'Check the connection, or call 911 directly.');
  };

  // The ride fare comes from the server's price list, so the app sends no amount.
  const hospital = async () => {
    const result = await apiCall('POST', '/concierge/requests', {
      title: 'Ride to hospital', description: 'Urgent transport requested from the safety screen',
      seniorId, type: 'ride',
    });
    if (result.error) Alert.alert('Request not sent', result.error);
  };

  return (
    <>
      <Card>
        <SectionTitle title="Protect your family" hint="Automatic notifications and one-tap help" />
        <Button title="PANIC · alert everyone" variant="emergency" onPress={panic} />
        <Button title="'Go to' hospital" variant="secondary" onPress={hospital} />
        {active.length > 0 ? <Badge label={`${active.length} active SOS`} tone="red" /> : null}
      </Card>
      {active.map((incident) => (
        <Card key={incident.id}>
          <View style={styles.rowBetween}>
            <Text style={styles.strong}>{incident.id} · {incident.reason ?? 'Emergency'}</Text>
            <Badge label={incident.riderStatus ?? 'alerted'} tone="amber" />
          </View>
          <Text style={styles.hint}>
            {incident.riderName ?? 'Nearest rider'} alerted directly · ETA {incident.etaMinutes ?? '?'} min · {incident.status.replaceAll('_', ' ')}
          </Text>
        </Card>
      ))}
      <Card>
        <SectionTitle title="Automatic notifications" hint="Sent to family and caregivers as events happen" />
        {events.map((event) => (
          <View key={event.id} style={styles.taskRow}>
            <MaterialIcons name={event.icon as 'warning'} size={20} color={event.priority === 'critical' ? colors.red : colors.amber} />
            <View style={{ flex: 1 }}>
              <Text style={styles.strong}>{event.title}</Text>
              <Text style={styles.hint}>{event.detail} · {event.at}</Text>
            </View>
          </View>
        ))}
      </Card>
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  chips: { flexGrow: 0, marginBottom: 12 },
  chip: { paddingVertical: 7, paddingHorizontal: 13, borderRadius: rd(999), backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, marginRight: 8 },
  chipActive: { borderColor: colors.blue, backgroundColor: colors.blueSoft },
  chipText: { fontSize: 14, fontWeight: '700', color: colors.muted },
  chipTextActive: { color: colors.blue },
  strong: { fontSize: 16, fontWeight: '800', color: colors.text },
  hint: { fontSize: 13, color: colors.muted, marginTop: 3 },
  time: { fontSize: 13, fontWeight: '800', color: colors.blue },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  wakeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  timelineRow: { flexDirection: 'row', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  eventIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  iconInfo: { backgroundColor: colors.blue },
  iconWarning: { backgroundColor: colors.amber },
  iconCritical: { backgroundColor: colors.red },
  reminder: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  taskRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  iconGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  iconButton: { width: 44, height: 44, borderRadius: rd(10), backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 22 },
  sent: { color: colors.green, fontSize: 14, fontWeight: '700', marginTop: 12 },
  map: { height: 260, borderRadius: rd(14), backgroundColor: colors.neutralSoft, marginTop: 12, position: 'relative', overflow: 'hidden' },
  mapPin: { position: 'absolute', alignItems: 'center' },
  pin: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  pinText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  pinLabel: { fontSize: 9, color: colors.text, backgroundColor: colors.card, paddingHorizontal: 5, paddingVertical: 2, borderRadius: rd(5), marginTop: 2 },
  mapLegend: { position: 'absolute', bottom: 10, left: 10, backgroundColor: 'rgba(255,255,255,0.92)', padding: 7, borderRadius: rd(7) },
  avatar: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
}));
