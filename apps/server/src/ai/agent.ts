import type { Role } from '@eldercare/shared';
import type { SessionUser } from '../auth/middleware.js';
import { askGeminiTools, type Content, type ToolDeclaration } from '../integrations/gemini.js';
import { linkedSeniorIds } from '../auth/access.js';
import { assistantFacts } from '../routes/chat.js';

/**
 * Gemini as an agent. Each tool is one real API endpoint, called with the signed-in person's own token, so the
 * server applies exactly the same permission checks as when that person taps the button in the app.
 *
 *  - read:   runs at once and the answer goes back to Gemini.
 *  - write:  Gemini only proposes it. The person sees a plain sentence and taps Yes before anything runs.
 *  - urgent: runs at once (an SOS must never wait for a tap).
 */
type Effect = 'read' | 'write' | 'urgent';
type Args = Record<string, any>;
interface Ctx { user: SessionUser; token: string; seniorId: string }
interface Tool {
  decl: ToolDeclaration;
  roles: Role[];
  effect: Effect;
  /** A plain sentence for the confirmation card. */
  describe?: (args: Args) => string;
  run: (args: Args, ctx: Ctx) => Promise<unknown>;
}

const API = () => `http://127.0.0.1:${process.env.PORT ?? 4000}/api/v1`;

async function callApi(ctx: Ctx, method: string, path: string, body?: unknown): Promise<unknown> {
  const response = await fetch(`${API()}${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: ctx.token },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const error = json.error as { message?: string } | string | undefined;
    throw new Error((typeof error === 'string' ? error : error?.message) || `The server said ${response.status}`);
  }
  return json;
}

const str = (description: string) => ({ type: 'STRING', description });
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'OBJECT', properties, required });
const sid = (args: Args, ctx: Ctx) => String(args.seniorId || ctx.seniorId);
const SENIOR_ID = { seniorId: str('Which senior. Leave out unless the person looks after more than one.') };
const CARE: Role[] = ['payer', 'approver', 'admin'];

const TOOLS: Tool[] = [
  {
    decl: { name: 'get_care_facts', description: 'Reads the current care facts: errands and their status, riders, budget, alerts, medicines and appointments.', parameters: obj({ ...SENIOR_ID }) },
    roles: ['senior', 'payer', 'approver', 'rider', 'admin'],
    effect: 'read',
    run: async (args, ctx) => assistantFacts(sid(args, ctx), ctx.user.name, ctx.user.role === 'payer' ? 'caregiver' : (ctx.user.role as 'senior' | 'rider')),
  },
  {
    decl: { name: 'list_requests', description: 'Lists the person\'s requests and errands with id, title, status and rider. Use it to find a request id.', parameters: obj({}) },
    roles: ['senior', 'payer', 'approver', 'rider', 'admin'],
    effect: 'read',
    run: async (_args, ctx) => {
      const { requests } = (await callApi(ctx, 'GET', '/concierge/requests')) as { requests: Array<Record<string, any>> };
      return requests.slice(0, 15).map((r) => ({ id: r.id, title: r.title, status: r.status, riderAccepted: r.riderAccepted, etaMinutes: r.etaMinutes }));
    },
  },
  {
    decl: {
      name: 'send_request',
      description: 'Sends the senior\'s need to the care team. Use for anything they ask for: shopping, medicine, a ride, an errand, a repair, a visit or help. A rider is asked when route is "rider"; the caregiver is always told.',
      parameters: obj({
        ...SENIOR_ID,
        items: { type: 'ARRAY', items: obj({ name: str('Short English name, for shopping one item, otherwise what is needed'), quantity: str('For example "2 liters". Use "1" for a task.'), kind: { type: 'STRING', enum: ['grocery', 'medicine', 'task'] } }, ['name', 'quantity', 'kind']) },
        category: { type: 'STRING', enum: ['groceries', 'medicine', 'errand', 'bill', 'ride', 'repair', 'health', 'company', 'other'] },
        route: { type: 'STRING', enum: ['rider', 'caregiver'], description: 'rider: someone must fetch, deliver, pay or drive. caregiver: needs family.' },
        urgent: { type: 'BOOLEAN' },
        notes: str('Delivery notes, or empty.'),
        payment: { type: 'STRING', enum: ['cod', 'family_card'], description: 'cod (cash on delivery) unless the person asks the family to pay.' },
      }, ['items', 'category', 'route']),
    },
    roles: ['senior'],
    effect: 'write',
    describe: (a) => `Send to ${a.route === 'caregiver' ? 'your caregiver' : 'a rider and your caregiver'}: ${(a.items ?? []).map((i: Args) => (i.kind === 'task' ? i.name : `${i.quantity} ${i.name}`)).join(', ')}`,
    run: (a, ctx) => callApi(ctx, 'POST', '/ai/order/confirm', { seniorId: sid(a, ctx), items: a.items, category: a.category, route: a.route === 'caregiver' ? 'caregiver' : 'rider', urgent: a.urgent === true, notes: a.notes ?? '', payment: a.payment === 'family_card' ? 'family_card' : 'cod' }),
  },
  {
    decl: {
      name: 'create_errand',
      description: 'A caregiver creates an errand, grocery run, bill payment or ride for the senior.',
      parameters: obj({ ...SENIOR_ID, type: { type: 'STRING', enum: ['errand', 'grocery', 'bill', 'ride'] }, title: str('Short title'), description: str('Details for the rider'), estimatedAmount: { type: 'NUMBER', description: 'Only for a bill: the amount to pay.' } }, ['type', 'title']),
    },
    roles: ['payer', 'approver', 'admin'],
    effect: 'write',
    describe: (a) => `Create a ${a.type} request: ${a.title}`,
    run: (a, ctx) => callApi(ctx, 'POST', '/concierge/requests', { seniorId: sid(a, ctx), type: a.type, title: a.title, description: a.description ?? '', ...(a.estimatedAmount ? { estimatedAmount: a.estimatedAmount } : {}) }),
  },
  {
    decl: { name: 'cancel_request', description: 'Cancels a request by id (find it with list_requests).', parameters: obj({ requestId: str('For example REQ-2045') }, ['requestId']) },
    roles: ['senior', 'payer', 'approver', 'admin'],
    effect: 'write',
    describe: (a) => `Cancel request ${a.requestId}`,
    run: (a, ctx) => callApi(ctx, 'POST', `/concierge/requests/${encodeURIComponent(String(a.requestId))}/cancel`, {}),
  },
  {
    decl: { name: 'trigger_sos', description: 'Raises an SOS for the senior right now. Use at once when they say they are in danger, have fallen, are in pain or cannot breathe.', parameters: obj({ reason: str('What happened, in a few words') }, ['reason']) },
    roles: ['senior'],
    effect: 'urgent',
    run: (a, ctx) => callApi(ctx, 'POST', '/sos/trigger', { seniorId: ctx.seniorId, type: 'active', reason: a.reason }),
  },
  {
    decl: { name: 'message_care_team', description: 'Posts a message in the senior\'s care chat for the caregivers and riders to read.', parameters: obj({ ...SENIOR_ID, text: str('The message, up to 500 characters') }, ['text']) },
    roles: ['senior', 'payer', 'approver', 'rider'],
    effect: 'write',
    describe: (a) => `Send this message to the care team: “${String(a.text).slice(0, 120)}”`,
    run: (a, ctx) => callApi(ctx, 'POST', `/chat/${encodeURIComponent(sid(a, ctx))}/messages`, { text: String(a.text).slice(0, 500) }),
  },
  {
    decl: { name: 'add_appointment', description: 'Adds a doctor visit or other appointment.', parameters: obj({ ...SENIOR_ID, title: str('For example "Cardiology check-up"'), date: str('YYYY-MM-DD'), time: str('24-hour HH:MM'), prepNote: str('Optional') }, ['title', 'date', 'time']) },
    roles: CARE,
    effect: 'write',
    describe: (a) => `Add appointment “${a.title}” on ${a.date} at ${a.time}`,
    run: (a, ctx) => callApi(ctx, 'POST', '/care-hub/appointments', { seniorId: sid(a, ctx), title: a.title, date: a.date, time: a.time, prepNote: a.prepNote ?? '' }),
  },
  {
    decl: { name: 'add_medicine', description: 'Adds a medicine with daily reminder times.', parameters: obj({ ...SENIOR_ID, name: str('Medicine name'), form: { type: 'STRING', enum: ['Tablet', 'Capsule', 'Syrup', 'Injection', 'Drops', 'Cream', 'Inhaler'] }, strength: str('For example "500 mg"'), purpose: str('Optional'), reminderTimes: { type: 'ARRAY', items: { type: 'STRING' }, description: '24-hour HH:MM times' } }, ['name']) },
    roles: CARE,
    effect: 'write',
    describe: (a) => `Add medicine ${a.name}${a.strength ? ` ${a.strength}` : ''}${a.reminderTimes?.length ? ` at ${a.reminderTimes.join(', ')}` : ''}`,
    run: (a, ctx) => callApi(ctx, 'POST', '/care-hub/meds', { seniorId: sid(a, ctx), name: a.name, form: a.form ?? 'Tablet', strength: a.strength ?? '', purpose: a.purpose ?? '', reminderTimes: a.reminderTimes ?? [] }),
  },
  {
    decl: { name: 'add_task', description: 'Adds a care task for the team (household, medical or errand).', parameters: obj({ ...SENIOR_ID, title: str('Task title'), notes: str('Optional'), dueDate: str('Optional date'), category: { type: 'STRING', enum: ['medical', 'household', 'errand'] } }, ['title']) },
    roles: CARE,
    effect: 'write',
    describe: (a) => `Add task “${a.title}”`,
    run: (a, ctx) => callApi(ctx, 'POST', '/care-hub/tasks', { seniorId: sid(a, ctx), title: a.title, notes: a.notes ?? '', dueDate: a.dueDate ?? 'No date', category: a.category ?? 'household' }),
  },
  {
    decl: { name: 'accept_job', description: 'A rider accepts an order that was offered to them.', parameters: obj({ requestId: str('The request id') }, ['requestId']) },
    roles: ['rider'],
    effect: 'write',
    describe: (a) => `Accept job ${a.requestId}`,
    run: (a, ctx) => callApi(ctx, 'POST', `/concierge/requests/${encodeURIComponent(String(a.requestId))}/rider-accept`, {}),
  },
  {
    decl: { name: 'decline_job', description: 'A rider hands an offered order back so the next rider gets it.', parameters: obj({ requestId: str('The request id') }, ['requestId']) },
    roles: ['rider'],
    effect: 'write',
    describe: (a) => `Hand back job ${a.requestId}`,
    run: (a, ctx) => callApi(ctx, 'POST', `/concierge/requests/${encodeURIComponent(String(a.requestId))}/rider-decline`, {}),
  },
];

const toolFor = (user: SessionUser, name: string) => TOOLS.find((tool) => tool.decl.name === name && tool.roles.includes(user.role));

/** What the person is asked to approve. Held in memory for a few minutes, bound to the one person. */
interface Pending { userId: string; token: string; seniorId: string; tool: string; args: Args; summary: string; expires: number }
const pending = new Map<string, Pending>();
const PENDING_MS = 10 * 60_000;
let counter = 0;

export interface PendingAction { id: string; summary: string }
export interface AgentResult { text: string; pending: PendingAction[]; acted: string[] }

const AGENT_RULES = [
  'You can act for the person with tools, not only talk. When they ask for something, do it with the right tool instead of explaining how.',
  'Call a tool as soon as you have what it needs. Ask one short question only when something essential is missing (for example the time of an appointment).',
  'Tools that change something are shown to the person as a confirmation card, so do not ask "shall I?" in text. After calling one, say in one short sentence what you have prepared.',
  'Never claim something is done unless a tool result says so. If a tool returns an error, say plainly what went wrong.',
  'Look things up with get_care_facts or list_requests before answering about status, and never invent a request id.',
  'If the senior says they are in danger or hurt (fall, chest pain, cannot breathe), call trigger_sos immediately, then tell them help is coming.',
  'You cannot pay, enter card details or change prices: tell the person a caregiver does that in the app.',
].join(' ');

/** Runs the tool-using conversation for one message. */
export async function runAgent(user: SessionUser, token: string, baseSystem: string, history: Array<{ role: 'user' | 'model'; text: string }>, text: string): Promise<AgentResult | null> {
  const linked = user.role === 'rider' ? (user.seniorIds ?? []) : linkedSeniorIds(user);
  const ctx: Ctx = { user, token, seniorId: linked[0] ?? '' };
  const tools = TOOLS.filter((tool) => tool.roles.includes(user.role)).map((tool) => tool.decl);
  const people = linked.join(', ') || 'none';
  const system = `${baseSystem}\n\n${AGENT_RULES}\nToday is ${new Date().toDateString()}. The person is ${user.name} (${user.role}). Senior ids they can act for: ${people}.`;
  const contents: Content[] = [...history.map((turn): Content => ({ role: turn.role, parts: [{ text: turn.text }] })), { role: 'user', parts: [{ text }] }];
  const result: AgentResult = { text: '', pending: [], acted: [] };

  for (let step = 0; step < 5; step += 1) {
    const reply = await askGeminiTools(user.id, system, contents, tools);
    if (!reply) return step === 0 ? null : { ...result, text: result.text || 'I ran into a problem finishing that. Please try again.' };
    contents.push(reply);
    const answer = reply.parts.filter((part) => typeof part.text === 'string' && !part.thought).map((part) => part.text).join('').trim();
    const calls = reply.parts.filter((part) => part.functionCall).map((part) => part.functionCall as { name: string; args?: Args });
    if (calls.length === 0) return { ...result, text: answer || result.text };

    const responses: Array<Record<string, any>> = [];
    let proposed = false;
    for (const call of calls) {
      const tool = toolFor(user, call.name);
      const args = call.args ?? {};
      if (process.env.AI_DEBUG) console.log('tool call', call.name, JSON.stringify(args));
      // Gemini sometimes sends a plain string, or leaves a field out: make every list entry complete.
      if (Array.isArray(args.items)) {
        args.items = args.items
          .map((entry: unknown) => (typeof entry === 'string' ? { name: entry } : (entry as Args)))
          .filter((entry: Args) => entry && String(entry.name ?? '').trim())
          .map((entry: Args) => ({ name: String(entry.name).trim(), quantity: String(entry.quantity ?? '1'), kind: ['grocery', 'medicine', 'task'].includes(entry.kind) ? entry.kind : 'grocery' }));
        if (args.items.length === 0) {
          responses.push({ functionResponse: { name: call.name, response: { error: 'items was empty. Include each thing the person needs.' } } });
          continue;
        }
      }
      if (!tool) {
        responses.push({ functionResponse: { name: call.name, response: { error: 'That action is not available to this person.' } } });
        continue;
      }
      if (tool.effect === 'write') {
        const id = `act-${Date.now().toString(36)}-${(counter += 1)}`;
        const summary = tool.describe?.(args) ?? tool.decl.name;
        pending.set(id, { userId: user.id, token, seniorId: ctx.seniorId, tool: tool.decl.name, args, summary, expires: Date.now() + PENDING_MS });
        result.pending.push({ id, summary });
        responses.push({ functionResponse: { name: call.name, response: { status: 'waiting for the person to confirm on screen' } } });
        proposed = true;
        continue;
      }
      try {
        const output = await tool.run(args, ctx);
        if (tool.effect === 'urgent') result.acted.push(tool.decl.name);
        responses.push({ functionResponse: { name: call.name, response: { result: output } } });
      } catch (error) {
        responses.push({ functionResponse: { name: call.name, response: { error: error instanceof Error ? error.message : 'Failed' } } });
      }
    }
    if (proposed) {
      // The person must confirm: stop here and show the cards. Gemini's own sentence (if any) introduces them.
      return { ...result, text: answer || 'I have this ready. Please check it and tap Yes to go ahead.' };
    }
    contents.push({ role: 'user', parts: responses });
    if (answer) result.text = answer;
  }
  return { ...result, text: result.text || 'I could not finish that. Please try again.' };
}

/** The person taps Yes or No on a card. Only the person it was prepared for can run it. */
export async function resolveAction(user: SessionUser, id: string, approve: boolean): Promise<{ ok: boolean; text: string }> {
  const item = pending.get(id);
  if (!item || item.userId !== user.id || item.expires < Date.now()) return { ok: false, text: 'That request has expired. Please ask me again.' };
  pending.delete(id);
  if (!approve) return { ok: true, text: `Okay, I did not do that: ${item.summary}.` };
  const tool = toolFor(user, item.tool);
  if (!tool) return { ok: false, text: 'That action is not available to you.' };
  try {
    await tool.run(item.args, { user, token: item.token, seniorId: item.seniorId });
    return { ok: true, text: `Done: ${item.summary}.` };
  } catch (error) {
    return { ok: false, text: `I could not do that: ${error instanceof Error ? error.message : 'something went wrong'}.` };
  }
}
