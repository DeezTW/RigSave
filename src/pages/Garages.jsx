import { useEffect, useMemo, useState } from 'react';
import { ShoppingCart, ArrowUpCircle, Home as HomeIcon } from 'lucide-react';
import { useApp } from '../App.jsx';
import { useT } from '../i18n.js';
import { call } from '../api.js';
import { Button, Segmented, SearchInput, Loading, PageHeader, Badge, norm } from '../components/ui.jsx';
import { photos } from '../photos.js';

const SIZES = [0, 6, 2, 3];

export default function Garages() {
  const { run, version, toast } = useApp();
  const { t } = useT();
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');

  useEffect(() => { call('world:garages').then(setList); }, [version]);
  const shown = useMemo(() => (list || [])
    .filter(g => (filter === 'all' || (filter === 'owned' ? g.status > 0 : g.status === 0)) && (!q || norm(g.name + ' ' + g.country).includes(norm(q))))
    .sort((a, b) => (b.hq - a.hq) || ((b.status > 0) - (a.status > 0)) || a.name.localeCompare(b.name)), [list, q, filter]);
  if (!list) return <Loading />;

  const set = (id, status) => run(() => call('world:setGarage', { id, status })).catch(() => {});
  const bulk = async (ids, status) => {
    const r = await run(() => call('world:setGarages', { ids, status }));
    toast(t('bulkResult', { ok: r.ok, skipped: r.skipped || 0 }), 'info');
  };
  const owned = list.filter(g => g.status).length;

  return (
    <div className="page">
      <PageHeader title={t('garages')} sub={t('garagesSub')} photo={photos.truckStop}>
        <Button icon={ShoppingCart} onClick={() => bulk(list.filter(g => g.status === 0).map(g => g.id), 2)}>{t('buyAllSmall')}</Button>
        <Button variant="primary" icon={ArrowUpCircle} onClick={() => bulk(list.filter(g => g.status !== 3).map(g => g.id), 3)}>{t('upgradeAll')}</Button>
      </PageHeader>

      <section className="panel">
        <div className="toolbar">
          <SearchInput className="search" value={q} onChange={setQ} />
          <Segmented value={filter} onChange={setFilter} options={Object.entries(t('garageFilter')).map(([value, label]) => ({ value, label }))} />
          <span className="spacer" />
          <span className="small dim">{t('ownedGaragesCount', { n: owned, total: list.length })}</span>
        </div>
        <div className="table-wrap" style={{ maxHeight: 'calc(100vh - 290px)' }}>
          <table className="table">
            <thead><tr><th>{t('city')}</th><th>{t('country')}</th><th>{t('size')}</th><th className="right">{t('trucks')}</th><th className="right">{t('drivers')}</th></tr></thead>
            <tbody>
              {shown.map(g => (
                <tr key={g.id}>
                  <td><div className="row" style={{ gap: 8 }}>{g.name}{g.hq && <Badge tone="accent" icon={HomeIcon}>{t('hq')}</Badge>}</div></td>
                  <td className="dim">{g.country}</td>
                  <td style={{ width: 190 }}>
                    <select className="input" style={{ height: 28 }} value={g.status} onChange={e => set(g.id, Number(e.target.value))}>
                      {SIZES.filter(s => !(g.hq && s === 0)).map(s => <option key={s} value={s}>{t('garageStatus.' + s)}</option>)}
                    </select>
                  </td>
                  <td className="right mono small">{g.status ? `${g.vehicles} / ${g.slots}` : '—'}</td>
                  <td className="right mono small">{g.status ? g.drivers : '—'}</td>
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
