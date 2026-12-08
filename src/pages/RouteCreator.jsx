import { useEffect, useMemo, useState } from 'react';
import { Route, Bus, Mountain, X, ArrowUp, ArrowDown, Binoculars, RotateCcw, Ship, CheckCircle2, Wand2, Search, AlertTriangle } from 'lucide-react';
import { useApp } from '../App.jsx';
import { useT } from '../i18n.js';
import { call, fmtNum, fmtMinutes } from '../api.js';
import { Button, Panel, Badge, Segmented, PickList, Ranks, Loading, PageHeader, Callout, Popover } from '../components/ui.jsx';
import GameMap, { useMapData, MapPlaceholder } from '../components/GameMap.jsx';
import { photos } from '../photos.js';

const MAX_STOPS = 5;

const addMinutes = (hhmm, m) => {
  const [h, mm] = hhmm.split(':').map(Number);
  const tot = (((h * 60 + mm + Math.round(m || 0)) % 1440) + 1440) % 1440;
  return `${String(Math.floor(tot / 60)).padStart(2, '0')}:${String(tot % 60).padStart(2, '0')}`;
};
const nodePoint = node => node.startsWith('viewpoints.') ? { viewpoint: node.slice(11) } : { city: node.replace(/^city\./, '') };

export default function RouteCreator() {
  const { run, lang, state } = useApp();
  const { t } = useT();
  const { data: map, progress, error } = useMapData(state.game);
  const [opts, setOpts] = useState(null);
  const [type, setType] = useState('regular');
  const [source, setSource] = useState(null);
  const [stops, setStops] = useState([]);
  const [viewpoints, setViewpoints] = useState(null);
  const [viewpoint, setViewpoint] = useState(null);
  const [legs, setLegs] = useState([]);
  const [geometry, setGeometry] = useState([]);
  const [better, setBetter] = useState(null);   // { order, improvement }
  const [overrides, setOverrides] = useState({});
  const [departure, setDeparture] = useState('08:00');
  const [bus, setBus] = useState('');
  const [vehicle, setVehicle] = useState('own'); // own coach or quick job (company coach)
  const [expiration, setExpiration] = useState(72);
  const [ranks, setRanks] = useState({ tight_schedule: 0, satisfaction_decrease: 0, low_acceleration: 0 });
  const [open, setOpen] = useState(null);
  const [created, setCreated] = useState(null);

  useEffect(() => { call('coaches:options').then(o => { setOpts(o); setBus(o.buses[0]?.id || ''); }); }, []);
  const cityStops = useMemo(() => (opts?.stops || []).filter(s => s.type === 'city'), [opts]);
  const stopByCity = useMemo(() => new Map(cityStops.map(s => [s.node.slice(5), s])), [cityStops]);

  useEffect(() => {
    if (type !== 'tourist' || !source) return;
    setViewpoints(null);
    call('coaches:viewpoints', source.id).then(setViewpoints);
  }, [type, source]);

  const targets = type === 'tourist' ? (viewpoint ? [viewpoint.node, source?.node] : []) : stops.map(s => s.node);
  const key = [type, source?.id, ...targets].join('|');

  // distances / times (exact from the save, otherwise measured on the map) and the drawn route
  useEffect(() => {
    setOverrides({}); setCreated(null); setBetter(null);
    if (!source || !targets.length) { setLegs([]); setGeometry([]); return; }
    let alive = true;
    call('coaches:legs', { source: source.id, targets }).then(l => alive && setLegs(l));
    if (map) {
      const pts = [source.node, ...targets].map(nodePoint);
      call('map:route', { points: pts }).then(r => alive && setGeometry(r.legs.map(l => l.points))).catch(() => {});
      if (type === 'regular' && stops.length >= 2) {
        call('map:order', { points: pts }).then(r => alive && setBetter(r.improvement > 0.06 ? r : null)).catch(() => {});
      }
    }
    return () => { alive = false; };
  }, [key, !!map]);

  const effective = legs.map((l, i) => ({ ...l, ...(overrides[i] || {}) }));
  const total = effective.reduce((s, l) => s + (l.distance || 0), 0);
  const totalTime = effective.reduce((s, l) => s + (l.time || 0), 0);
  const canCreate = source && targets.length && effective.length === targets.length && effective.every(l => l.distance > 0) && bus;
  const setLeg = (i, patch) => setOverrides(o => ({ ...o, [i]: { ...(o[i] || {}), ...patch } }));
  const moveStop = (i, d) => setStops(s => { const n = [...s]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); return n; });
  const applyOrder = () => { if (better) setStops(s => better.order.map(i => s[i - 1])); };

  const pickSource = s => { setSource(s); setViewpoint(null); setStops(st => st.filter(x => x.id !== s.id)); setOpen(null); };
  const toggleStop = s => {
    if (!source) return pickSource(s);
    if (s.id === source.id) return;
    setStops(st => st.some(x => x.id === s.id) ? st.filter(x => x.id !== s.id) : st.length >= MAX_STOPS ? st : [...st, s]);
  };

  const create = async () => {
    const [h, m] = departure.split(':').map(Number);
    const r = await run(() => call('coaches:create', {
      source: source.id, type, targets, bus, departure: h * 60 + m, expirationHours: expiration, ranks,
      legs: legs.map((l, i) => overrides[i] || null),
    }), t('routeCreated', { city: source.name }));
    setCreated(r);
  };
  const reset = () => { setCreated(null); setStops([]); setViewpoint(null); setOverrides({}); };

  // --- map state ---
  const pos = node => {
    if (!map) return null;
    if (node.startsWith('viewpoints.')) return map.viewpoints.find(v => v.token === node.slice(11));
    return map.cityByToken.get(node.slice(5));
  };
  const cityState = useMemo(() => {
    const st = {};
    for (const s of cityStops) st[s.node.slice(5)] = 'available';
    if (type === 'regular') for (const s of stops) st[s.node.slice(5)] = 'selected';
    return st;
  }, [cityStops, stops, type]);
  const markers = useMemo(() => {
    if (!map || !source) return [];
    const out = [];
    const o = pos(source.node);
    if (o) out.push({ x: o.x, z: o.z, kind: 'origin', title: source.name });
    if (type === 'regular') stops.forEach((s, i) => { const p = pos(s.node); if (p) out.push({ x: p.x, z: p.z, kind: 'stop', label: i + 1, title: s.name }); });
    else if (viewpoint) { const p = pos(viewpoint.node); if (p) out.push({ x: p.x, z: p.z, kind: 'dest', title: viewpoint.name }); }
    return out;
  }, [map, source, stops, viewpoint, type]);
  const vpPoints = useMemo(() => {
    if (!map || type !== 'tourist' || !viewpoints) return [];
    return viewpoints.map(v => { const p = pos(v.node); return p && { id: v.id, x: p.x, z: p.z, title: v.name, state: viewpoint?.id === v.id ? 'selected' : '', v }; }).filter(Boolean);
  }, [map, type, viewpoints, viewpoint]);

  const hint = !source ? t('mapHintOrigin')
    : type === 'tourist' ? (viewpoint ? t('mapHintChangeViewpoint') : t('mapHintViewpoint'))
    : stops.length >= MAX_STOPS ? t('mapHintFull') : t('mapHintStops');

  if (!opts) return <Loading />;
  let clock = 0;
  const cityItem = s => <div className="grow"><span className="item-title">{s.name}</span> <span className="tiny faint">{s.country}</span></div>;
  const legOf = i => effective[i];

  return (
    <div className="page wide">
      <PageHeader title={t('routesTitle')} sub={t('routesSubMap')} photo={type === 'tourist' ? photos.serpentine : photos.coachRed}>
        <Segmented value={type} onChange={v => { setType(v); setViewpoint(null); }} options={[
          { value: 'regular', label: t('regular'), icon: Bus },
          { value: 'tourist', label: t('tourist'), icon: Mountain },
        ]} />
      </PageHeader>

      <div className="map-work">
        <div className="panel map-panel">
          {map ? (
            <GameMap data={map} cityState={cityState} markers={markers} points={vpPoints} route={geometry} fitKey={key}
              onCityClick={c => { const s = stopByCity.get(c.token); if (!s) return; type === 'tourist' ? pickSource(s) : toggleStop(s); }}
              onPointClick={p => setViewpoint(p.v)}>
              <div className="gmap-hint">{hint}</div>
              {effective.length > 0 && (
                <div className="gmap-total">
                  <span className="mono">{fmtNum(total, lang)} km</span><span className="faint">·</span><span className="mono">{fmtMinutes(totalTime)}</span>
                </div>
              )}
            </GameMap>
          ) : <MapPlaceholder progress={progress} error={error} />}
        </div>

        <div className="col map-side">
          <Panel title={t('itinerary')} actions={type === 'regular' && stops.length >= 2 && (
            <Button size="sm" variant="ghost" icon={Wand2} disabled={!better} onClick={applyOrder} title={t('optimizeOrderHint')}>{t('optimizeOrder')}</Button>
          )} footer={created
            ? <Button variant="primary" block icon={RotateCcw} onClick={reset}>{t('createAnother')}</Button>
            : <Button variant="primary" block icon={Route} disabled={!canCreate} onClick={create}>{t('createRoute')}</Button>}>
            <div className="col" style={{ gap: 10 }}>
              <div className="combo-wrap">
                <div className="stop-row">
                  <span className="stop-mark origin" />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="label">{t('origin')} · {departure}</div>
                    <div className="item-title ellipsis">{source ? source.name : <span className="faint">{t('pickOriginMap')}</span>}</div>
                  </div>
                  <Button size="sm" variant="ghost" icon={Search} data-popover-anchor onClick={() => setOpen(o => (o === 'source' ? null : 'source'))} aria-label={t('searchCity')} title={t('searchCity')} />
                </div>
                <Popover open={open === 'source'} onClose={() => setOpen(null)} width={380}>
                  <PickList autoFocus items={cityStops} getKey={s => s.id} selected={source?.id} getText={s => s.name + ' ' + s.country} onSelect={pickSource} renderItem={cityItem} />
                </Popover>
              </div>

              {type === 'regular' ? (
                <>
                  {stops.map((s, i) => {
                    const l = legOf(i);
                    clock += l?.time || 0;
                    return (
                      <div key={s.id} className="stop-row">
                        <span className="stop-mark">{i + 1}</span>
                        <div className="grow" style={{ minWidth: 0 }}>
                          <div className="item-title ellipsis">{s.name}</div>
                          <LegMeta leg={l} legIndex={i} base={legs[i]} arrive={addMinutes(departure, clock)} setLeg={setLeg} t={t} />
                        </div>
                        <div className="stop-tools">
                          <Button size="sm" variant="ghost" icon={ArrowUp} disabled={i === 0} onClick={() => moveStop(i, -1)} aria-label="up" />
                          <Button size="sm" variant="ghost" icon={ArrowDown} disabled={i === stops.length - 1} onClick={() => moveStop(i, 1)} aria-label="down" />
                          <Button size="sm" variant="ghost" icon={X} onClick={() => setStops(st => st.filter((_, j) => j !== i))} aria-label={t('remove')} />
                        </div>
                      </div>
                    );
                  })}
                  {source && stops.length < MAX_STOPS && (
                    <div className="combo-wrap">
                      <button className="stop-row add" data-popover-anchor onClick={() => setOpen(o => (o === 'stop' ? null : 'stop'))}>
                        <span className="stop-mark ghost">+</span>
                        <span className="dim small">{t('addStopMap')}</span>
                      </button>
                      <Popover open={open === 'stop'} onClose={() => setOpen(null)} width={380}>
                        <PickList autoFocus items={cityStops.filter(s => s.id !== source?.id && !stops.some(x => x.id === s.id))} getKey={s => s.id}
                          getText={s => s.name + ' ' + s.country} onSelect={s => { toggleStop(s); setOpen(null); }} renderItem={cityItem} />
                      </Popover>
                    </div>
                  )}
                  {better && (
                    <Callout tone="warn" icon={AlertTriangle}>
                      <div>{t('zigzagWarning', { pct: Math.round(better.improvement * 100) })}</div>
                      <Button size="sm" icon={Wand2} style={{ marginTop: 8 }} onClick={applyOrder}>{t('optimizeOrder')}</Button>
                    </Callout>
                  )}
                </>
              ) : source && (
                <>
                  <div className="combo-wrap">
                    <div className="stop-row">
                      <span className="stop-mark dest"><Binoculars size={12} /></span>
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div className="item-title ellipsis">{viewpoint ? viewpoint.name : <span className="faint">{t('pickViewpointMap')}</span>}</div>
                        {viewpoint && <LegMeta leg={legOf(0)} legIndex={0} base={legs[0]} arrive={addMinutes(departure, (clock += legOf(0)?.time || 0))} setLeg={setLeg} t={t} />}
                      </div>
                      <Button size="sm" variant="ghost" icon={Search} data-popover-anchor onClick={() => setOpen(o => (o === 'vp' ? null : 'vp'))} aria-label={t('searchViewpoint')} title={t('searchViewpoint')} />
                    </div>
                    <Popover open={open === 'vp'} onClose={() => setOpen(null)} width={400}>
                      {!viewpoints ? <Loading /> : (
                        <PickList autoFocus items={viewpoints} getKey={v => v.id} selected={viewpoint?.id} getText={v => v.name}
                          onSelect={v => { setViewpoint(v); setOpen(null); }}
                          renderItem={v => (<>
                            <span className="grow item-title">{v.name}</span>
                            {v.exact && <Badge tone="ok">{t('exact')}</Badge>}
                            <span className="mono small">{v.distance ? fmtNum(v.distance, lang) + ' km' : '—'}</span>
                          </>)} />
                      )}
                    </Popover>
                  </div>
                  {viewpoint && (
                    <div className="stop-row">
                      <span className="stop-mark origin" />
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div className="item-title ellipsis">{t('returnTo', { city: source.name })}</div>
                        <LegMeta leg={legOf(1)} legIndex={1} base={legs[1]} arrive={addMinutes(departure, (clock += legOf(1)?.time || 0))} setLeg={setLeg} t={t} />
                      </div>
                    </div>
                  )}
                </>
              )}
              {created ? <Callout icon={CheckCircle2}>{t('routeCreated', { city: source.name })}</Callout>
                : effective.length > 0 && <p className="tiny faint">{t('routeHintMap')}</p>}
            </div>
          </Panel>

          <Panel title={t('service')}>
            <div className="field" style={{ marginBottom: 12 }}>
              <span className="label">{t('vehicleMode')}</span>
              <Segmented value={vehicle} onChange={setVehicle} options={[{ value: 'own', label: t('vehicleOwnCoach') }, { value: 'quick', label: t('vehicleQuickJob') }]} />
              <span className="tiny faint">{vehicle === 'own' ? t('vehicleOwnCoachSub') : t('vehicleQuickJobSub')}</span>
            </div>
            <div className="form-grid">
              {vehicle === 'quick' && (
                <label className="field full"><span className="label">{t('busModel')}</span>
                  <select className="input" value={bus} onChange={e => setBus(e.target.value)}>
                    {opts.buses.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </label>
              )}
              <label className="field"><span className="label">{t('departure')}</span>
                <input className="input" type="time" value={departure} onChange={e => setDeparture(e.target.value || '08:00')} />
              </label>
              <label className="field"><span className="label">{t('expiration')}</span>
                <select className="input" value={expiration} onChange={e => setExpiration(Number(e.target.value))}>
                  {[24, 48, 72, 168, 720].map(v => <option key={v} value={v}>{v >= 168 ? t('days', { n: v / 24 }) : t('hours', { n: v })}</option>)}
                </select>
              </label>
            </div>
            <div className="req-list">
              <span className="label">{t('skillsSection')}</span>
              <span className="tiny faint">{t('skillsSectionSub')}</span>
              {['tight_schedule', 'satisfaction_decrease', 'low_acceleration'].map(k => (
                <div key={k} className="row" style={{ justifyContent: 'space-between' }}>
                  <span className="small" title={t('busSkills.' + k)[1]}>{t('busSkills.' + k)[0]}</span>
                  <Ranks value={ranks[k]} max={3} label={t('busSkills.' + k)[0]} onChange={v => setRanks(r => ({ ...r, [k]: v }))} />
                </div>
              ))}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

// Arrival time, distance and time of the leg that ends at a stop (editable)
function LegMeta({ leg, legIndex, base, arrive, setLeg, t }) {
  if (!leg) return <div className="tiny faint">…</div>;
  return (
    <div className="it-meta">
      <span className="mono tiny dim">{arrive}</span>
      <input className="input num" style={{ width: 64, height: 22 }} defaultValue={leg.distance} key={'d' + legIndex + leg.distance} aria-label="km"
        onBlur={e => { const v = Number(e.target.value); if (v > 0 && v !== leg.distance) setLeg(legIndex, { distance: v, time: Math.max(5, Math.round((base?.time || 0) * v / (base?.distance || v))) }); }} />km
      <input className="input num" style={{ width: 56, height: 22 }} defaultValue={leg.time} key={'t' + legIndex + leg.time} aria-label="min"
        onBlur={e => { const v = Number(e.target.value); if (v >= 5 && v !== leg.time) setLeg(legIndex, { time: v }); }} />min
      <Badge tone={leg.exact ? 'ok' : ''}>{leg.exact ? t('exact') : leg.map ? t('fromMap') : t('estimated')}</Badge>
      {leg.ferryTime > 0 && <Ship size={13} />}
    </div>
  );
}
