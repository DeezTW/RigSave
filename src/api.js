import { localeFor } from './i18n.js';

// Calls to the main process. Errors are thrown with the API error code.
export class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

let stateListener = null;
export const onState = fn => { stateListener = fn; };

export async function call(method, arg) {
  const r = await window.api.call(method, arg);
  if (r.state !== undefined && stateListener) stateListener(r.state);
  if (!r.ok) throw new ApiError(r.error, r.code);
  return r.data;
}

export const fmtMoney = (n, game, lang = 'es') =>
  (game === 'ats' ? '$' : '€') + ' ' + Math.round(n).toLocaleString(localeFor(lang));

export const fmtNum = (n, lang = 'es') => Math.round(n).toLocaleString(localeFor(lang));

export const fmtDate = (ms, lang = 'es') => {
  if (!ms) return '';
  const d = new Date(ms);
  const diff = (Date.now() - ms) / 1000;
  const rtf = new Intl.RelativeTimeFormat(localeFor(lang), { numeric: 'auto' });
  if (diff < 60) return rtf.format(0, 'second');
  if (diff < 3600) return rtf.format(-Math.round(diff / 60), 'minute');
  if (diff < 86400) return rtf.format(-Math.round(diff / 3600), 'hour');
  if (diff < 86400 * 7) return rtf.format(-Math.round(diff / 86400), 'day');
  return d.toLocaleDateString(localeFor(lang), { day: 'numeric', month: 'short', year: 'numeric' });
};

// Game time in minutes -> day and hh:mm
export const fmtGameTime = minutes => {
  const day = Math.floor(minutes / 1440) + 1;
  const m = minutes % 1440;
  return { day, time: `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` };
};

export const fmtMinutes = m => {
  m = Math.round(m || 0);
  const h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
};
