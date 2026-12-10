// Discover the whole map: roads (secret ones too), cities, companies, truck dealers, recruitment
// agencies, coach terminals and viewpoints. Each part can be left out.
import { useEffect, useState } from 'react';
import { Map as MapIcon, Route, MapPinned, Building2, Store, Users, MapPin, Telescope, Loader2 } from 'lucide-react';
import { useApp } from '../App.jsx';
import { useT } from '../i18n.js';
import { call, fmtNum } from '../api.js';
import { Button, CheckBox, Bar, Callout } from './ui.jsx';

const PARTS = [
  ['roads', Route], ['cities', MapPinned], ['companies', Building2], ['dealers', Store],
  ['agencies', Users], ['busStops', MapPin], ['viewpoints', Telescope],
];

export default function DiscoverAll() {
  const { run, version, setBusy, lang } = useApp();
  const { t } = useT();
  const [st, setSt] = useState(undefined); // undefined: loading
  const [off, setOff] = useState([]);

  useEffect(() => { call('world:discoveryStatus').then(setSt, () => setSt(null)); }, [version]);

  if (st === undefined) {
    return <section className="panel"><div className="toolbar"><Loader2 size={16} className="spin faint" /><span className="small dim">{t('discover.loading')}</span></div></section>;
  }
  if (!st) return null;

  const parts = PARTS.filter(([k]) => st[k]);
  const pending = parts.filter(([k]) => !off.includes(k) && st[k].done < st[k].total);
  const all = parts.reduce((a, [k]) => a + st[k].total, 0), done = parts.reduce((a, [k]) => a + st[k].done, 0);
  const toggle = k => setOff(o => (o.includes(k) ? o.filter(x => x !== k) : [...o, k]));

  const go = async () => {
    setBusy({ title: t('discoverMapBusy') });
    try {
      await run(() => call('world:discoverAll', { parts: pending.map(([k]) => k) }), r => {
        const n = Object.values(r).reduce((a, b) => a + b, 0);
        return t('discover.done', { n: fmtNum(n, lang) });
      });
    } catch { /* shown by run */ } finally { setBusy(null); }
  };

  return (
    <section className="panel">
      <div className="toolbar">
        <MapIcon size={16} className="faint" />
        <div className="col grow" style={{ gap: 2 }}>
          <b>{t('discover.title')}</b>
          <span className="small dim">{t('discover.sub')}</span>
        </div>
        <span className="small dim mono">{Math.floor(done / (all || 1) * 100)} %</span>
        <div style={{ width: 140 }}><Bar value={done / (all || 1)} /></div>
        <Button variant="primary" icon={MapIcon} disabled={!pending.length} onClick={go}>{t('discover.button')}</Button>
      </div>
      <div className="panel-body col" style={{ gap: 10 }}>
        <div className="disc-list">
          {parts.map(([k, I]) => {
            const p = st[k], complete = p.done >= p.total;
            return (
              <div key={k} className={'disc-item' + (off.includes(k) ? ' off' : '')}>
                <CheckBox on={!off.includes(k)} label={t('discover.parts.' + k)} onChange={() => toggle(k)} />
                <I size={15} className="faint" />
                <div className="col grow" style={{ gap: 3, minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <span className="small grow ellipsis">{t('discover.parts.' + k)}</span>
                    <span className={'tiny mono ' + (complete ? 'ok-text' : 'dim')}>{fmtNum(p.done, lang)} / {fmtNum(p.total, lang)}</span>
                  </div>
                  <Bar value={p.done / (p.total || 1)} />
                </div>
              </div>
            );
          })}
        </div>
        {!st.roads && <Callout tone="warn">{t('discover.noMap')}</Callout>}
        <p className="tiny faint">{t('discover.note')}</p>
      </div>
    </section>
  );
}
