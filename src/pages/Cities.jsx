import { useEffect, useMemo, useState } from 'react';
import { CheckCheck, XCircle, Map as MapIcon } from 'lucide-react';
import { useApp } from '../App.jsx';
import { useT } from '../i18n.js';
import { call } from '../api.js';
import { Button, Segmented, SearchInput, CheckBox, Loading, PageHeader, Bar, norm } from '../components/ui.jsx';
import { photos } from '../photos.js';

export default function Cities() {
  const { run, version, setBusy } = useApp();
  const { t } = useT();
  const [list, setList] = useState(null);
  const [disc, setDisc] = useState(undefined); // undefined: loading, null: map not available
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');

  useEffect(() => { call('world:cities').then(setList); }, [version]);
  useEffect(() => { call('world:mapDiscovery').then(setDisc, () => setDisc(null)); }, [version]);

  const discoverAll = async () => {
    setBusy({ title: t('discoverMapBusy') });
    try { await run(() => call('world:discoverMap'), r => t('discoverMapDone', { n: r.added.toLocaleString() })); }
    catch { /* shown by run */ }
    finally { setBusy(null); }
  };

  const groups = useMemo(() => {
    const m = new Map();
    for (const c of list || []) {
      if (filter !== 'all' && (filter === 'visited') !== c.visited) continue;
      if (q && !norm(c.name + ' ' + c.country).includes(norm(q))) continue;
      const k = c.country || '—';
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(c);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [list, q, filter]);

  if (!list) return <Loading />;
  const visited = list.filter(c => c.visited).length;
  const setVisited = (tokens, v) => tokens.length && run(() => call('world:setVisited', { tokens, visited: v }));
  const inCountry = k => list.filter(c => (c.country || '—') === k);

  return (
    <div className="page">
      <PageHeader title={t('cities')} sub={t('citiesSub')} photo={photos.cityNight}>
        <Button icon={XCircle} disabled={!visited} onClick={() => setVisited(list.filter(c => c.visited).map(c => c.token), false)}>{t('unvisitAll')}</Button>
        <Button variant="primary" icon={CheckCheck} disabled={visited === list.length} onClick={() => setVisited(list.filter(c => !c.visited).map(c => c.token), true)}>{t('visitAll')}</Button>
      </PageHeader>

      {disc !== null && (
        <section className="panel">
          <div className="toolbar">
            <MapIcon size={16} className="faint" />
            <div className="col grow" style={{ gap: 2 }}>
              <b>{t('mapDiscovery')}</b>
              <span className="small dim">{t('mapDiscoverySub')}</span>
            </div>
            {disc && <span className="small dim mono">{Math.floor(disc.discovered / (disc.total || 1) * 100)} %</span>}
            <div style={{ width: 140 }}><Bar value={disc ? disc.discovered / (disc.total || 1) : 0} /></div>
            <Button variant="primary" icon={MapIcon} disabled={!disc || disc.discovered >= disc.total} onClick={discoverAll}>{t('discoverMap')}</Button>
          </div>
        </section>
      )}

      <section className="panel">
        <div className="toolbar">
          <SearchInput className="search" value={q} onChange={setQ} />
          <Segmented value={filter} onChange={setFilter} options={Object.entries(t('filterVisited')).map(([value, label]) => ({ value, label }))} />
          <span className="spacer" />
          <span className="small dim mono">{visited} / {list.length}</span>
          <div style={{ width: 140 }}><Bar value={visited / (list.length || 1)} /></div>
        </div>
        <div className="table-wrap" style={{ maxHeight: 'calc(100vh - 290px)' }}>
          <table className="table">
            <thead><tr><th className="shrink" /><th>{t('city')}</th><th>{t('country')}</th><th className="right">{t('status')}</th></tr></thead>
            <tbody>
              {groups.map(([country, cities]) => {
                const all = inCountry(country);
                const done = all.filter(c => c.visited).length;
                return [
                  <tr key={'g' + country} className="group">
                    <td className="shrink"><CheckBox on={done === all.length} label={country} onChange={v => setVisited(all.filter(c => c.visited !== v).map(c => c.token), v)} /></td>
                    <td colSpan={2}>{country}</td>
                    <td className="right mono small dim">{done} / {all.length}</td>
                  </tr>,
                  ...cities.map(c => (
                    <tr key={c.token} className="clickable" onClick={() => setVisited([c.token], !c.visited)}>
                      <td className="shrink"><CheckBox on={c.visited} label={c.name} onChange={v => setVisited([c.token], v)} /></td>
                      <td>{c.name}</td>
                      <td className="dim">{c.country}</td>
                      <td className="right">{c.visited ? <span className="ok-text small">{t('visited')}</span> : <span className="faint small">{t('notVisited')}</span>}</td>
                    </tr>
                  )),
                ];
              })}
            </tbody>
          </table>
          {!groups.length && <div className="empty">{t('noOptions')}</div>}
        </div>
      </section>
    </div>
  );
}
