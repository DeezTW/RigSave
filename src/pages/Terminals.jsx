import { useEffect, useMemo, useState } from 'react';
import { MapPin, Binoculars, CheckCheck, EyeOff } from 'lucide-react';
import { useApp } from '../App.jsx';
import { useT } from '../i18n.js';
import { call } from '../api.js';
import { Button, Segmented, SearchInput, CheckBox, Loading, PageHeader, norm } from '../components/ui.jsx';
import { photos } from '../photos.js';

export default function Terminals() {
  const { run, version } = useApp();
  const { t } = useT();
  const [list, setList] = useState(null);
  const [kind, setKind] = useState('city');
  const [q, setQ] = useState('');

  useEffect(() => { call('world:busStops').then(setList); }, [version]);
  const shown = useMemo(() => (list || []).filter(s => s.type === kind && (!q || norm(s.name + ' ' + s.country).includes(norm(q))))
    .sort((a, b) => a.name.localeCompare(b.name)), [list, kind, q]);
  if (!list) return <Loading />;

  const set = (ids, discovered) => ids.length && run(() => call('world:setBusStops', { ids, discovered }));
  const count = k => [list.filter(s => s.type === k && s.discovered).length, list.filter(s => s.type === k).length];
  const pending = shown.filter(s => !s.discovered);

  return (
    <div className="page">
      <PageHeader title={t('terminalsTitle')} sub={t('terminalsSub')} photo={kind === 'city' ? photos.busStation : photos.viewpoint}>
        <Button icon={EyeOff} disabled={!shown.some(s => s.discovered)} onClick={() => set(shown.filter(s => s.discovered).map(s => s.id), false)}>{t('hideShown')}</Button>
        <Button variant="primary" icon={CheckCheck} disabled={!pending.length} onClick={() => set(pending.map(s => s.id), true)}>{t('discoverShown', { n: pending.length })}</Button>
      </PageHeader>

      <section className="panel">
        <div className="toolbar">
          <Segmented value={kind} onChange={setKind} options={[
            { value: 'city', label: `${t('cityTerminals')} (${count('city').join('/')})`, icon: MapPin },
            { value: 'viewpoint', label: `${t('viewpoints')} (${count('viewpoint').join('/')})`, icon: Binoculars },
          ]} />
          <SearchInput className="search" value={q} onChange={setQ} />
        </div>
        <div className="table-wrap" style={{ maxHeight: 'calc(100vh - 290px)' }}>
          <table className="table">
            <thead><tr><th className="shrink" /><th>{kind === 'city' ? t('terminal') : t('viewpoint')}</th><th>{t('country')}</th><th className="right">{t('offers')}</th><th className="right">{t('status')}</th></tr></thead>
            <tbody>
              {shown.map(s => (
                <tr key={s.id} className="clickable" onClick={() => set([s.id], !s.discovered)}>
                  <td className="shrink"><CheckBox on={s.discovered} label={s.name} onChange={v => set([s.id], v)} /></td>
                  <td>{s.name}</td>
                  <td className="dim">{s.country || '—'}</td>
                  <td className="right mono small">{s.offers || '—'}</td>
                  <td className="right">{s.discovered ? <span className="ok-text small">{t('discovered')}</span> : <span className="faint small">{t('undiscovered')}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shown.length && <div className="empty">{t('noOptions')}</div>}
        </div>
      </section>
    </div>
  );
}
