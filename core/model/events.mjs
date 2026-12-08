// Economy events: job / line offer expiration. Queue must stay sorted by time.
import { Block, parseNumber } from '../sii.mjs';

function queue(session) {
  return session.doc.get(session.economy.get('event_queue'));
}

export function findEvent(session, unitId, param) {
  const q = queue(session);
  if (!q) return null;
  for (const id of q.getArray('data')) {
    const e = session.doc.get(id);
    if (e && e.get('unit_link') === unitId && parseNumber(e.get('param')) === param) return e;
  }
  return null;
}

export function setOfferEvent(session, unitId, param, time) {
  const q = queue(session);
  if (!q) throw new Error('Save has no event queue');

  let e = findEvent(session, unitId, param);
  if (e) {
    e.set('time', String(time));
  } else {
    const data = q.getArray('data');
    const last = data.length ? data[data.length - 1] : null;
    e = new Block('economy_event', session.doc.newNamelessId(), [` time: ${time}`, ` unit_link: ${unitId}`, ` param: ${param}`]);
    session.doc.addBlock(e, last || q.id);
    data.push(e.id);
    q.setArray('data', data);
  }
  sortQueue(session);
  return e;
}

export function sortQueue(session) {
  const q = queue(session);
  const data = q.getArray('data');
  const timed = data.map((id, i) => ({ id, i, t: parseNumber(session.doc.get(id)?.get('time')) }));
  timed.sort((a, b) => a.t - b.t || a.i - b.i);
  const sorted = timed.map(x => x.id);
  if (sorted.some((id, i) => id !== data[i])) q.setArray('data', sorted);
}
