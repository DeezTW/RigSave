import { useEffect, useMemo, useState } from 'react';
import { Wrench, Fuel, Sparkles } from 'lucide-react';
import { useApp } from '../App.jsx';
import { useT } from '../i18n.js';
import { call, fmtNum } from '../api.js';
import { Button, Panel, Toggle, Meter, Plate, Badge, Segmented, SearchInput, VehicleSchematic, Loading, PageHeader, Empty, norm, toneFor } from '../components/ui.jsx';
import { photos } from '../photos.js';
import { vehicleIcon } from './Dashboard.jsx';
import TruckParts from '../components/TruckParts.jsx';

const PART_ORDER = ['engine', 'transmission', 'cabin', 'chassis', 'wheels', 'body'];

export default function Workshop() {
  const { run, version, lang, state } = useApp();
  const { t } = useT();
  const [list, setList] = useState(null);
  const [selId, setSelId] = useState(null);
  const [full, setFull] = useState(false);
  const [type, setType] = useState('all');
  const [q, setQ] = useState('');

  useEffect(() => { call('vehicles:list').then(setList); }, [version]);
  const shown = useMemo(() => (list || [])
    .filter(v => (type === 'all' || v.type === type) && (!q || norm(v.name + ' ' + v.plate).includes(norm(q))))
    .sort((a, b) => b.inUse - a.inUse || b.worstWear - a.worstWear), [list, type, q]);
  if (!list) return <Loading />;

  const types = [...new Set(list.map(v => v.type))];
  const v = list.find(x => x.id === selId) || shown[0];
  const labels = { ...t('wearParts'), fuel: t('fuel') };
  const repair = (x, f) => run(() => call('vehicles:repair', { id: x.id, full: f, refuel: true }), t('repaired') + ': ' + x.name);

  return (
    <div className="page">
      <PageHeader title={t('workshopTitle')} sub={t('workshopSub')} photo={photos.workshop}>
        <label className="row small" title={t('repairFullHint')}><Toggle on={full} onChange={setFull} label={t('repairFull')} />{t('repairFull')}</label>
        <Button variant="primary" icon={Sparkles} disabled={!list.length}
          onClick={() => run(() => call('vehicles:repairAll', { full, refuel: true }), n => t('repairedAll', { n }))}>{t('repairAll')}</Button>
      </PageHeader>

      {!list.length ? <Panel><Empty icon={Wrench}>{t('noVehicles')}</Empty></Panel> : (
        <div className="split" style={{ gridTemplateColumns: 'minmax(0, 1fr) 420px' }}>
          <section className="panel">
            <div className="toolbar">
              <SearchInput className="search" value={q} onChange={setQ} />
              {types.length > 1 && <Segmented value={type} onChange={setType} options={[
                { value: 'all', label: `${t('all')} (${list.length})` },
                ...types.map(ty => ({ value: ty, label: `${t('vehicleTypes.' + ty)} (${list.filter(x => x.type === ty).length})` })),
              ]} />}
            </div>
            <div className="table-wrap" style={{ maxHeight: 'calc(100vh - 280px)' }}>
              <table className="table">
                <thead><tr><th>{t('vehicle')}</th><th>{t('plate')}</th><th>{t('condition')}</th><th>{t('fuel')}</th><th /></tr></thead>
                <tbody>
                  {shown.map(x => {
                    const I = vehicleIcon(x.type);
                    return (
                      <tr key={x.id} className={'clickable' + (v && x.id === v.id ? ' selected' : '')} onClick={() => setSelId(x.id)}>
                        <td><div className="row" style={{ gap: 8 }}><I size={14} className="faint" /><span className="ellipsis" style={{ maxWidth: 230 }}>{x.name}</span></div></td>
                        <td className="shrink"><Plate text={x.plate} region={x.plateRegion} game={state.game} /></td>
                        <td style={{ width: 150 }}><Meter value={1 - x.worstWear} /></td>
                        <td style={{ width: 130 }}>{x.fuel != null ? <Meter value={x.fuel} tone="" /> : <span className="faint">—</span>}</td>
                        <td className="shrink">{x.inUse && <Badge tone="accent">{t('inUse')}</Badge>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!shown.length && <Empty>{t('noOptions')}</Empty>}
            </div>
          </section>

          {v && (
            <section className="panel sticky">
              <div className="panel-head">
                <div className="grow">
                  <h2 className="ellipsis">{v.name}</h2>
                  <div className="tiny faint">{t('vehicleTypes.' + v.type)} · {fmtNum(v.odometer, lang)} km{v.roles.length ? ' · ' + v.roles.map(r => t('roles.' + r)).join(', ') : ''}</div>
                </div>
                <Plate text={v.plate} region={v.plateRegion} game={state.game} />
              </div>
              <div className="panel-body col" style={{ gap: 14 }}>
                <VehicleSchematic type={v.type} wear={v.wear} fuel={v.fuel} labels={labels} />
                <table className="table" style={{ border: '1px solid var(--border)', borderRadius: 6 }}>
                  <thead><tr><th>{t('part')}</th><th>{t('condition')}</th><th className="right">{t('permanentWear')}</th></tr></thead>
                  <tbody>
                    {PART_ORDER.filter(k => v.wear[k]).map(k => {
                      const w = v.wear[k];
                      const c = 1 - Math.min(1, w.fixable + w.unfixable);
                      return (
                        <tr key={k}>
                          <td>{t('wearParts.' + k)}</td>
                          <td style={{ width: 150 }}><Meter value={c} tone={toneFor(c)} /></td>
                          <td className="right mono small">{Math.round(w.unfixable * 100)}%</td>
                        </tr>
                      );
                    })}
                    {v.fuel != null && <tr><td>{t('fuel')}</td><td><Meter value={v.fuel} tone="" /></td><td /></tr>}
                    {v.cargoDamage > 0 && <tr><td>{t('cargoDamage')}</td><td className="danger-text mono">{Math.round(v.cargoDamage * 100)}%</td><td /></tr>}
                  </tbody>
                </table>
                {v.type === 'truck' && <TruckParts vehicle={v} />}
              </div>
              <div className="panel-foot">
                <Button variant="primary" icon={Wrench} onClick={() => repair(v, false)}>{t('repair')}</Button>
                <Button icon={Sparkles} title={t('repairFullHint')} onClick={() => repair(v, true)}>{t('repairFull')}</Button>
                {v.fuel != null && <Button icon={Fuel} onClick={() => run(() => call('vehicles:refuel', v.id), t('refuel') + ': ' + v.name)}>{t('refuel')}</Button>}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
