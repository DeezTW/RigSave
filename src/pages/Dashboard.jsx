import { useEffect, useState } from 'react';
import { Truck, Bus, Car, Container, Wrench, Pencil, Sparkles, Wallet, MapPinned, ChevronsUp, MapPin, Fuel, Map as MapIcon } from 'lucide-react';
import { useApp } from '../App.jsx';
import { useT } from '../i18n.js';
import { call, fmtMoney, fmtNum, fmtGameTime } from '../api.js';
import { Button, Panel, Kpi, Bar, Meter, Modal, NumberField, Plate, VehicleSchematic, Loading, PageHeader, Empty, SplitButton } from '../components/ui.jsx';
import { heroFor } from '../photos.js';

export const vehicleIcon = type => ({ truck: Truck, bus: Bus, car: Car, trailer: Container }[type] || Truck);

export default function Dashboard({ go }) {
  const { state, run, version, lang, profile } = useApp();
  const { t } = useT();
  const [p, setP] = useState(null);
  const [vehicles, setVehicles] = useState([]);
  const [cities, setCities] = useState([]);
  const [garages, setGarages] = useState([]);
  const [stops, setStops] = useState(null);
  const [moneyModal, setMoneyModal] = useState(false);

  useEffect(() => {
    call('progress:get').then(setP);
    call('vehicles:list').then(setVehicles);
    call('world:cities').then(setCities);
    call('world:garages').then(setGarages);
    if (state.hasCoaches) call('world:busStops').then(setStops);
  }, [version]);

  if (!p) return <Loading />;

  const inUse = vehicles.filter(v => v.inUse);
  const cur = state.game === 'ats' ? '$' : '€';
  const gt = fmtGameTime(p.gameTime);
  const visited = cities.filter(c => c.visited).length;
  const owned = garages.filter(g => g.status).length;
  const unvisited = cities.filter(c => !c.visited).map(c => c.token);
  const hiddenStops = (stops || []).filter(s => !s.discovered).map(s => s.id);
  const addMoney = n => run(() => call('progress:setMoney', p.money + n), t('money') + ': ' + fmtMoney(p.money + n, state.game, lang));
  const labels = { ...t('wearParts'), fuel: t('fuel') };
  // the overview repairs to 100 %: permanent wear included, like "Repair as new" in Vehicles
  const fix = (opts, done) => run(() => call('vehicles:repairInUse', { full: true, ...opts }), done).catch(() => {});

  return (
    <div className="page">
      <PageHeader title={state.info?.name || t('nav.dashboard')} sub={t('dashboardSub', { d: gt.day, h: gt.time })} photo={heroFor(state.game)} />

      <div className="grid c4">
        <Kpi label={t('money')} value={fmtMoney(p.money, state.game, lang)}>
          <div className="row" style={{ gap: 4, marginTop: 'auto' }}>
            {[[100000, '+100K'], [1000000, '+1M'], [10000000, '+10M']].map(([n, l]) => <Button key={n} size="sm" onClick={() => addMoney(n)}>{l}</Button>)}
            <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setMoneyModal(true)} aria-label={t('setMoney')} />
          </div>
        </Kpi>
        <Kpi label={t('truckLevel')} value={`${t('lvl')} ${p.truck.level}`} sub={t('truckLevelNames')[p.truck.nameIndex]} onClick={() => go('truck')}>
          <Bar value={p.truck.progress} />
        </Kpi>
        {p.bus
          ? <Kpi label={t('coachLevel')} value={`${t('lvl')} ${p.bus.level}`} sub={t('coachLevelNames')[p.bus.nameIndex]} onClick={() => go('coaches')}><Bar value={p.bus.progress} /></Kpi>
          : <Kpi label={t('fleet')} value={vehicles.length} sub={t('vehiclesInSave')} onClick={() => go('workshop')} />}
        <Kpi label={t('visitedCities')} value={<>{visited}<span className="faint" style={{ fontSize: 18 }}> / {cities.length}</span></>} sub={t('ownedGaragesCount', { n: owned, total: garages.length })} onClick={() => go('cities')}>
          <Bar value={cities.length ? visited / cities.length : 0} />
        </Kpi>
      </div>

      <div className="split">
        <Panel title={t('vehicleInUse')} actions={inUse.length > 0 && (
          <SplitButton icon={Sparkles} onClick={() => fix({ repair: true, refuel: true }, t('repairedInUse'))} menuLabel={t('repairOptions')} options={[
            { icon: Sparkles, label: t('repairNow'), sub: t('repairNowSub'), onClick: () => fix({ repair: true, refuel: true }, t('repairedInUse')) },
            { icon: Wrench, label: t('repairOnly'), sub: t('repairOnlySub'), onClick: () => fix({ repair: true, refuel: false }, t('repairedOnlyInUse')) },
            { icon: Fuel, label: t('refuelOnly'), sub: t('refuelOnlySub'), onClick: () => fix({ repair: false, refuel: true }, t('refueledInUse')) },
          ]}>{t('repairNow')}</SplitButton>
        )} flush>
          {!inUse.length ? <Empty icon={Truck}>{t('noVehicleInUse')}</Empty> : inUse.map((v, i) => {
            const I = vehicleIcon(v.type);
            return (
              <div key={v.id} style={{ display: 'grid', gridTemplateColumns: '220px minmax(0,1fr)', gap: 18, padding: 14, borderTop: i ? '1px solid var(--border)' : 'none', alignItems: 'center' }}>
                <VehicleSchematic type={v.type} wear={v.wear} fuel={v.fuel} labels={labels} />
                <div className="col" style={{ gap: 8 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <I size={15} className="faint" />
                    <b className="ellipsis grow">{v.name}</b>
                    <Plate text={v.plate} region={v.plateRegion} game={state.game} />
                  </div>
                  <dl className="kv">
                    <dt>{t('condition')}</dt><dd><Meter value={1 - v.worstWear} /></dd>
                    {v.fuel != null && <><dt>{t('fuel')}</dt><dd><Meter value={v.fuel} tone="" /></dd></>}
                    {v.cargoDamage > 0 && <><dt>{t('cargoDamage')}</dt><dd className="danger-text mono">{Math.round(v.cargoDamage * 100)}%</dd></>}
                    <dt>{t('odometerLabel')}</dt><dd className="mono">{fmtNum(v.odometer, lang)} km</dd>
                  </dl>
                </div>
              </div>
            );
          })}
        </Panel>

        <Panel title={t('quickActions')} flush>
          <div className="col" style={{ gap: 0 }}>
            <QuickAction icon={Wrench} label={t('repairAll')} sub={t('repairAllSub', { n: vehicles.length })} disabled={!vehicles.length}
              onClick={() => run(() => call('vehicles:repairAll', { full: true, refuel: true }), n => t('repairedAll', { n })).catch(() => {})} />
            <QuickAction icon={MapPinned} label={t('visitAll')} sub={t('pendingCities', { n: unvisited.length })} disabled={!unvisited.length}
              onClick={() => run(() => call('world:setVisited', { tokens: unvisited, visited: true }), t('visitAll'))} />
            <QuickAction icon={MapIcon} label={t('discover.title')} sub={t('discover.quickSub')} onClick={() => go('cities')} />
            <QuickAction icon={ChevronsUp} label={t('maxTruckSkills')} sub={t('truckTitle')}
              onClick={() => run(() => call('progress:maxSkills', 'truck'), t('maxTruckSkills'))} />
            {p.bus && <QuickAction icon={Bus} label={t('maxCoachSkills')} sub={t('coachTitle')}
              onClick={() => run(() => call('progress:maxSkills', 'bus'), t('maxCoachSkills'))} />}
            {stops && <QuickAction icon={MapPin} label={t('discoverAll')} sub={t('pendingStops', { n: hiddenStops.length })} disabled={!hiddenStops.length}
              onClick={() => run(() => call('world:setBusStops', { ids: hiddenStops, discovered: true }), t('discoverAll'))} />}
          </div>
        </Panel>
      </div>

      <Panel title={t('saveInfo')}>
        <dl className="kv" style={{ gridTemplateColumns: '160px 1fr' }}>
          <dt>{t('game')}</dt><dd>{t(state.game)}</dd>
          <dt>{t('profile')}</dt><dd>{profile?.name || '—'}{profile?.company ? ' · ' + profile.company : ''}</dd>
          <dt>{t('saveName')}</dt><dd>{state.info?.name || '—'}</dd>
          <dt>{t('gameClock')}</dt><dd className="mono">{t('gameTime', { d: gt.day, h: gt.time })}</dd>
          <dt>{t('folder')}</dt><dd className="mono small ellipsis" title={state.saveDir}>{state.saveDir}</dd>
        </dl>
      </Panel>

      {moneyModal && (
        <Modal title={t('setMoney')} icon={Wallet} onClose={() => setMoneyModal(false)}>
          <MoneyEditor value={p.money} cur={cur} game={state.game} onSave={v => { setMoneyModal(false); run(() => call('progress:setMoney', v), t('money') + ': ' + fmtMoney(v, state.game, lang)); }} />
        </Modal>
      )}
    </div>
  );
}

function QuickAction({ icon: I, label, sub, onClick, disabled }) {
  return (
    <button className="list-item" style={{ border: 'none', borderBottom: '1px solid var(--border)', background: 'none', textAlign: 'left', width: '100%', opacity: disabled ? 0.5 : 1, cursor: disabled ? 'default' : 'pointer' }}
      disabled={disabled} onClick={onClick}>
      <div className="icon-tile"><I size={15} /></div>
      <div className="grow"><div className="item-title">{label}</div><div className="tiny faint">{sub}</div></div>
    </button>
  );
}

function MoneyEditor({ value, cur, game, onSave }) {
  const { t, lang } = useT();
  const [v, setV] = useState(value);
  return (
    <div className="col" style={{ gap: 14 }}>
      <NumberField value={v} onCommit={setV} width="100%" suffix={game === 'ats' ? 'USD' : 'EUR'} label={t('money')} />
      <div className="row wrap" style={{ gap: 6 }}>
        {[100000, 1000000, 10000000, 100000000].map(n => <Button key={n} size="sm" onClick={() => setV(n)}>{cur}{fmtNum(n, lang)}</Button>)}
      </div>
      <Button variant="primary" onClick={() => onSave(v)}>{t('apply')}</Button>
    </div>
  );
}
