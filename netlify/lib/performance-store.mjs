import { randomUUID } from 'node:crypto';
import { json, verifySession } from './admin-session.mjs';

const KEY = 'events-v1';
const MAX_EVENTS = 500;
const INTEGER_FIELDS = ['target', 'onlineTickets', 'doorTickets', 'newContacts'];
const MONEY_FIELDS = ['marketingSpend', 'ticketRevenue', 'sponsorRevenue', 'otherRevenue', 'expenses', 'reserve'];
const statuses = new Set(['planning', 'live', 'completed']);

function textField(value, label, max, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) {
    throw new Error(label + ' is invalid.');
  }
  return value.trim();
}

function numberField(value, label, max, integer = false, min = 0) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max ||
      (integer && !Number.isInteger(value))) {
    throw new Error(label + ' is invalid.');
  }
  // Keep stored currency amounts at cent precision.
  return integer ? value : Math.round(value * 100) / 100;
}

export function normalizeEvent(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid event.');
  const event = {
    name: textField(input.name, 'Event name', 100, true),
    venue: textField(input.venue, 'Venue', 120),
    date: textField(input.date, 'Date', 10),
    status: input.status,
  };
  if (!statuses.has(event.status)) throw new Error('Invalid event status.');
  if (event.date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(event.date)) throw new Error('Invalid event date.');
    const parsed = new Date(event.date + 'T00:00:00Z');
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== event.date) {
      throw new Error('Invalid event date.');
    }
  }
  for (const key of INTEGER_FIELDS) {
    event[key] = numberField(input[key], key, 1000000, true, key === 'target' ? 1 : 0);
  }
  event.attendance = input.attendance === null ? null : numberField(input.attendance, 'Attendance', 1000000, true);
  for (const key of MONEY_FIELDS) event[key] = numberField(input[key], key, 100000000);
  if (event.marketingSpend > event.expenses) throw new Error('Marketing spend must be included in total expenses.');
  return event;
}

async function readState(store) {
  const entry = await store.getWithMetadata(KEY, { type: 'json', consistency: 'strong' });
  if (!entry) return { events: [], revision: null };
  if (!Array.isArray(entry.data?.events) || typeof entry.etag !== 'string') {
    throw new Error('Invalid saved event data.');
  }
  return { events: entry.data.events, revision: entry.etag };
}

export function makeHandler(getStorage) {
  return async request => {
    if (!verifySession(request)) return json({ error: 'Unauthorized' }, 401);
    if (!['GET', 'POST'].includes(request.method)) {
      return json({ error: 'Method not allowed' }, 405, { allow: 'GET, POST' });
    }
    let body;
    if (request.method === 'POST') {
      if (request.headers.get('origin') && request.headers.get('origin') !== new URL(request.url).origin) {
        return json({ error: 'Cross-origin requests are not allowed.' }, 403);
      }
      if (!request.headers.get('content-type')?.startsWith('application/json')) {
        return json({ error: 'Expected JSON.' }, 415);
      }
      try {
        const raw = await request.text();
        if (raw.length > 12000) return json({ error: 'Request too large.' }, 413);
        body = JSON.parse(raw);
      } catch {
        return json({ error: 'Invalid JSON.' }, 400);
      }
      if (!body || typeof body !== 'object' || !['save', 'delete'].includes(body.action) ||
          !(body.revision === null || typeof body.revision === 'string')) {
        return json({ error: 'Invalid request.' }, 400);
      }
    }
    try {
      const store = getStorage();
      const current = await readState(store);
      if (request.method === 'GET') return json(current);
      if (body.revision !== current.revision) {
        return json({ error: 'Another admin changed the event records. Refresh before saving again.' }, 409);
      }
      const events = [...current.events];
      const index = events.findIndex(item => item.id === body.id);
      if (body.action === 'delete') {
        if (index < 0) return json({ error: 'Event not found.' }, 404);
        events.splice(index, 1);
      } else {
        let event;
        try {
          event = normalizeEvent(body.event);
        } catch (error) {
          return json({ error: error.message }, 400);
        }
        const now = new Date().toISOString();
        if (body.id != null) {
          if (index < 0) return json({ error: 'Event not found.' }, 404);
          events[index] = { ...event, id: events[index].id, createdAt: events[index].createdAt, updatedAt: now };
        } else {
          if (events.length >= MAX_EVENTS) return json({ error: 'Event record limit reached.' }, 409);
          events.push({ ...event, id: randomUUID(), createdAt: now, updatedAt: now });
        }
      }
      const result = await store.setJSON(KEY, { events }, current.revision === null
        ? { onlyIfNew: true }
        : { onlyIfMatch: current.revision });
      if (!result.modified) {
        return json({ error: 'Another admin changed the event records. Refresh before saving again.' }, 409);
      }
      return json({ events, revision: result.etag });
    } catch (error) {
      console.error('Admin performance storage failed:', error.message);
      return json({ error: 'Event storage is unavailable. No change was confirmed; refresh before trying again.' }, 503);
    }
  };
}
