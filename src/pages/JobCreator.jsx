import { useEffect, useMemo, useState } from 'react';
import { PackagePlus, Factory, Package, Flag, Container, Ship, Wine, Gem, Weight, RotateCcw, CheckCircle2, RefreshCw, Info } from 'lucide-react';
import { useApp } from '../App.jsx';
import { useT } from '../i18n.js';
import { call, fmtNum } from '../api.js';
import { Button, Panel, Badge, Segmented, PickList, NumberField, Toggle, Callout, Loading, PageHeader, Combo } from '../components/ui.jsx';
import GameMap, { useMapData, MapPlaceholder, MapPopover } from '../components/GameMap.jsx';
import { photos } from '../photos.js';

export default function JobCreator() {
  const { run, lang, state } = useApp();
  const { t } = useT();
  const { data: map, progress, error } = useMapData(state.game);
  const [sources, setSources] = useState(null);
  const [cargoes, setCargoes] = useState(null);
  const [dests, setDests] = useState(null);
  const [trailers, setTrailers] = useState(null);
  const [trucks, setTrucks] = useState([]);
  const [job, setJob] = useState({});
  const [details, setDetails] = useState({ urgency: 0, expirationHours: 72, markVisited: true });
  const [open, setOpen] = useState(null);
  const [created, setCreated] = useState(null);
  const [geometry, setGeometry] = useState([]);
  const [pop, setPop] = useState(null); // { city, at, kind: 'source' | 'dest' }
  const [mode, setMode] = useState('own'); // own truck (freight market) | quick job | own trailer (cargo market)
  const [market, setMarket] = useState(null);

  useEffect(() => {
    call('jobs:sources').then(setSources);
    call('jobs:trucks').then(tr => { setTrucks(tr); setDetails(d => ({ ...d, companyTruck: tr[0]?.id })); });
  }, []);

  const pickSource = s => {
    setCreated(null); setOpen(null); setPop(null);
    setJob({ source: s });
    setCargoes(null); setDests(null); setTrailers(null);
    call('jobs:cargoes', s.id).then(setCargoes);
  };
  const pickCargo = c => {
    setOpen(null);
    setJob(j => ({ source: j.source, cargo: c }));
    setDests(null); setTrailers(null);
    call('jobs:destinations', { sourceId: job.source.id, cargo: c.token }).then(setDests);
    call('jobs:trailers', c.token).then(setTrailers);
  };
  const pickDest = d => {
    setOpen(null); setPop(null);
    setJob(j => ({ ...j, destination: d }));
    setDetails(x => ({ ...x, distance: d.distance }));
    call('jobs:route', { from: job.source.city, to: d.city }).then(r => setJob(j => ({ ...j, route: r })));
  };
  const pickTrailer = tr => {
    setOpen(null);
    setJob(j => ({ ...j, trailer: tr }));
    setDetails(x => ({ ...x, units: tr.units }));
  };

  // route drawn between the two companies
  useEffect(() => {
    setGeometry([]);
    if (!map || !job.source || !job.destination) return;
    let alive = true;
    call('map:route', { points: [
      { city: job.source.city, company: job.source.company },
      { city: job.destination.city, company: job.destination.company },
    ] }).then(r => alive && setGeometry(r.legs.map(l => l.points))).catch(() => {});
    return () => { alive = false; };
  }, [map, job.source?.id, job.destination?.id]);

  const canCreate = job.source && job.cargo && job.destination && job.trailer && details.distance > 0;
  const create = async () => {
    const r = await run(() => call('jobs:create', {
      source: job.source.id, cargo: job.cargo.token, destination: job.destination.id,
      trailerDefinition: job.trailer.definition, trailerVariant: job.trailer.variant,
      units: details.units, urgency: details.urgency, expirationHours: details.expirationHours,
      distance: details.distance, companyTruck: details.companyTruck, markVisited: details.markVisited,
    }), t('jobCreated', { city: job.source.cityName }));
    setCreated({ ...job, result: r });
  };
  const refreshMarket = async all => {
    try {
      const r = await run(() => call('jobs:refreshCargoMarket', { companyIds: all ? null : [job.source.id] }),
        r => t('cargoMarketDone', { n: r.companies }));
      setMarket({ ...r, all });
    } catch { /* shown by run */ }
  };
  const toggle = k => setOpen(o => (o === k ? null : k));
  const close = () => setOpen(null);

  // --- map state ---
  const sourcesByCity = useMemo(() => group(sources || [], s => s.city), [sources]);
  const destsByCity = useMemo(() => group(dests || [], d => d.city), [dests]);
  const pickingDest = !!(job.cargo && dests);
  const cityState = useMemo(() => {
    const st = {};
    if (pickingDest) for (const c of destsByCity.keys()) st[c] = 'target';
    else for (const c of sourcesByCity.keys()) st[c] = 'available';
    if (job.source && !st[job.source.city]) st[job.source.city] = 'selected';
    return st;
  }, [pickingDest, sourcesByCity, destsByCity, job.source]);
  const companyPos = (city, company) => map?.companies.find(c => c.city === city && c.company === company) || map?.cityByToken.get(city);
  const markers = useMemo(() => {
    const out = [];
    if (!map) return out;
    if (job.source) { const p = companyPos(job.source.city, job.source.company); if (p) out.push({ x: p.x, z: p.z, kind: 'origin', title: `${job.source.companyName} · ${job.source.cityName}` }); }
    if (job.destination) { const p = companyPos(job.destination.city, job.destination.company); if (p) out.push({ x: p.x, z: p.z, kind: 'dest', title: `${job.destination.companyName} · ${job.destination.cityName}` }); }
    return out;
  }, [map, job.source, job.destination]);

  const onCityClick = (c, at) => {
    if (mode === 'trailer') return sourcesByCity.has(c.token) && setPop({ city: c, at, kind: 'source' });
    if (pickingDest && destsByCity.has(c.token)) return setPop({ city: c, at, kind: 'dest' });
    if (sourcesByCity.has(c.token)) return setPop({ city: c, at, kind: 'source' });
  };
  const hint = mode === 'trailer' ? (job.source ? null : t('mapHintCargoMarket')) : !job.source ? t('mapHintJobSource') : !job.cargo ? t('mapHintJobCargo') : !job.destination ? t('mapHintJobDest') : null;

  return (
    <div className="page wide">
      <PageHeader title={t('jobsTitle')} sub={t('jobsSubMap')} photo={photos.containers} />

      <div className="map-work">
        <div className="panel map-panel">
          {map ? (
            <GameMap data={map} cityState={cityState} markers={markers} route={geometry} onCityClick={onCityClick}
              fitKey={[job.source?.id, job.destination?.id, pickingDest].join('|')}>
              {hint && <div className="gmap-hint">{hint}</div>}
              {mode !== 'trailer' && job.destination && (
                <div className="gmap-total">
                  <span className="ellipsis">{job.source.cityName} → {job.destination.cityName}</span>
                  <span className="faint">·</span><span className="mono">{fmtNum(details.distance || 0, lang)} km</span>
                </div>
              )}
              {pop && (
                <MapPopover at={pop.at} onClose={() => setPop(null)} title={pop.city.name}>
                  {(pop.kind === 'dest' ? destsByCity : sourcesByCity).get(pop.city.token)?.map(x => (
                    <button key={x.id} className={'list-item' + ((pop.kind === 'dest' ? job.destination?.id : job.source?.id) === x.id ? ' selected' : '')}
                      onClick={() => (pop.kind === 'dest' ? pickDest(x) : pickSource(x))}>
                      <span className="grow item-title ellipsis">{x.companyName}</span>
                      {pop.kind === 'dest' && x.ferry && <Ship size={13} className="faint" />}
                      {pop.kind === 'dest' && <span className="mono small">{x.distance != null ? `${fmtNum(x.distance, lang)} km` : '—'}</span>}
                    </button>
                  ))}
                </MapPopover>
              )}
            </GameMap>
          ) : <MapPlaceholder progress={progress} error={error} />}
        </div>

        <div className="col map-side">
          <Panel title={t('jobMode')}>
            <div className="col" style={{ gap: 8 }}>
              <Segmented value={mode} onChange={v => { setMode(v); setMarket(null); }} options={[
                { value: 'own', label: t('jobModeOwn') }, { value: 'quick', label: t('jobModeQuick') }, { value: 'trailer', label: t('jobModeTrailer') },
              ]} />
              <span className="tiny faint">{t('jobModeSub.' + mode)}</span>
            </div>
          </Panel>

          {mode === 'trailer' ? (
            <Panel title={t('cargoMarket')}>
              <div className="col" style={{ gap: 12 }}>
                <Callout icon={Info}>{t('cargoMarketInfo')}</Callout>
                <Combo label={t('stepSource')} icon={Factory} value={job.source?.companyName} sub={job.source && `${job.source.cityName} · ${job.source.country}`}
                  placeholder={t('pickSourceMap')} open={open === 'source'} onToggle={() => toggle('source')} onClose={close} width={400}>
                  {!sources ? <Loading /> : (
                    <PickList autoFocus items={sources} getKey={s => s.id} selected={job.source?.id}
                      getText={s => `${s.cityName} ${s.companyName} ${s.country}`} onSelect={pickSource}
                      renderItem={s => <div className="grow"><div className="item-title">{s.companyName}</div><div className="tiny faint">{s.cityName} · {s.country}</div></div>} />
                  )}
                </Combo>
                <Button icon={RefreshCw} disabled={!job.source} onClick={() => refreshMarket(false)}>{t('cargoMarketOne')}</Button>
                <Button variant="primary" icon={RefreshCw} onClick={() => refreshMarket(true)}>{t('cargoMarketAll')}</Button>
                {market && <Callout icon={CheckCircle2}>{t('cargoMarketResult', { n: market.companies, offers: market.offers })}</Callout>}
                <p className="tiny faint">{t('cargoMarketNote')}</p>
              </div>
            </Panel>
          ) : (
          <Panel title={t('jobDefinition')} footer={created
            ? <Button variant="primary" block icon={RotateCcw} onClick={() => { setCreated(null); setJob({}); }}>{t('createAnother')}</Button>
            : <Button variant="primary" block icon={PackagePlus} disabled={!canCreate} onClick={create}>{t('createJob')}</Button>}>
            <div className="form-grid">
              <div className="full">
                <Combo label={t('stepSource')} icon={Factory} value={job.source?.companyName} sub={job.source && `${job.source.cityName} · ${job.source.country}`}
                  placeholder={t('pickSourceMap')} open={open === 'source'} onToggle={() => toggle('source')} onClose={close} width={400}>
                  {!sources ? <Loading /> : (
                    <PickList autoFocus items={sources} getKey={s => s.id} selected={job.source?.id}
                      getText={s => `${s.cityName} ${s.companyName} ${s.country}`} onSelect={pickSource}
                      renderItem={s => <div className="grow"><div className="item-title">{s.companyName}</div><div className="tiny faint">{s.cityName} · {s.country}</div></div>} />
                  )}
                </Combo>
              </div>
              <div className="full">
                <Combo label={t('stepCargo')} icon={Package} value={job.cargo?.name} disabled={!job.source}
                  sub={job.cargo && [job.cargo.adr ? `ADR ${job.cargo.adr}` : null, job.cargo.fragile && t('fragileTag'), job.cargo.valuable && t('valuableTag'), job.cargo.heavy && t('heavyTag')].filter(Boolean).join(' · ')}
                  placeholder={job.source ? t('pickCargo') : t('firstSender')} open={open === 'cargo'} onToggle={() => toggle('cargo')} onClose={close} width={400}>
                  {!cargoes ? <Loading /> : (
                    <PickList autoFocus items={cargoes} getKey={c => c.token} selected={job.cargo?.token}
                      getText={c => c.name + ' ' + c.token} onSelect={pickCargo}
                      renderItem={c => (<>
                        <span className="grow item-title">{c.name}</span>
                        {c.adr > 0 && <Badge tone="warn">ADR {c.adr}</Badge>}
                        {c.fragile && <Badge icon={Wine}>{t('fragileTag')}</Badge>}
                        {c.valuable && <Badge icon={Gem}>{t('valuableTag')}</Badge>}
                        {c.heavy && <Badge icon={Weight}>{t('heavyTag')}</Badge>}
                      </>)} />
                  )}
                </Combo>
              </div>
              <div className="full">
                <Combo label={t('stepDestination')} icon={Flag} value={job.destination?.companyName} disabled={!job.cargo}
                  sub={job.destination && `${job.destination.cityName} · ${job.destination.country}`}
                  placeholder={job.cargo ? t('pickDestinationMap') : t('firstGoods')} open={open === 'destination'} onToggle={() => toggle('destination')} onClose={close} width={400}>
                  {!dests ? <Loading /> : (
                    <PickList autoFocus items={dests} getKey={d => d.id} selected={job.destination?.id}
                      getText={d => `${d.cityName} ${d.companyName} ${d.country}`} onSelect={pickDest}
                      renderItem={d => (<>
                        <div className="grow"><div className="item-title">{d.companyName}</div><div className="tiny faint">{d.cityName} · {d.country}</div></div>
                        {d.ferry && <Badge icon={Ship}>Ferry</Badge>}
                        <span className="mono small">{d.distance != null ? `${fmtNum(d.distance, lang)} km` : '—'}</span>
                      </>)} />
                  )}
                </Combo>
              </div>
              <div className="full">
                <Combo label={t('stepTrailer')} icon={Container} value={job.trailer?.name} disabled={!job.cargo}
                  sub={job.trailer && job.trailer.variant.replace(/^trailer\./, '')}
                  placeholder={job.cargo ? t('pickTrailer') : t('firstGoods')} open={open === 'trailer'} onToggle={() => toggle('trailer')} onClose={close} width={400}>
                  {!trailers ? <Loading /> : (
                    <PickList autoFocus items={trailers} getKey={x => x.definition + '|' + x.variant} selected={job.trailer && job.trailer.definition + '|' + job.trailer.variant}
                      getText={x => x.name + ' ' + x.variant} onSelect={pickTrailer}
                      renderItem={x => (<>
                        <div className="grow"><div className="item-title">{x.name}</div><div className="tiny faint mono ellipsis">{x.variant.replace(/^trailer\./, '')}</div></div>
                        {x.estimated ? <Badge>{t('estimatedUnits')}</Badge> : <Badge tone="ok">{t('observed')}</Badge>}
                        <span className="mono small">{x.units} u</span>
                      </>)} />
                  )}
                </Combo>
              </div>
              <div className="field"><span className="label">{t('distance')}</span>
                <NumberField value={details.distance} min={1} width="100%" suffix="km" label={t('distance')} disabled={!job.destination} onCommit={v => setDetails(d => ({ ...d, distance: v }))} />
                {job.destination && <span className="hint">{job.route?.exact ? t('distanceExact') : job.destination.map ? t('distanceFromMap') : t('distanceEstimated')}{job.route?.ferryTime > 0 ? ' · ' + t('ferry') : ''}</span>}
              </div>
              <div className="field"><span className="label">{t('units')}</span>
                <NumberField value={details.units} min={1} max={500} width="100%" label={t('units')} disabled={!job.trailer} onCommit={v => setDetails(d => ({ ...d, units: v }))} />
              </div>
              <div className="field full"><span className="label">{t('urgency')}</span>
                <Segmented value={details.urgency} onChange={v => setDetails(d => ({ ...d, urgency: v }))} options={t('urgencies').map((label, value) => ({ value, label }))} />
              </div>
              <div className="field full"><span className="label">{t('expiration')}</span>
                <Segmented value={details.expirationHours} onChange={v => setDetails(d => ({ ...d, expirationHours: v }))}
                  options={[24, 72, 168, 720].map(h => ({ value: h, label: h >= 168 ? t('days', { n: h / 24 }) : t('hours', { n: h }) }))} />
              </div>
              {mode === 'quick' && (
                <label className="field full"><span className="label">{t('quickJobTruck')}</span>
                  <select className="input" value={details.companyTruck || ''} onChange={e => setDetails(d => ({ ...d, companyTruck: e.target.value }))}>
                    {trucks.map(tr => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
                  </select>
                </label>
              )}
              <label className="row small full">
                <Toggle on={details.markVisited} label={t('visitedCities')} onChange={v => setDetails(d => ({ ...d, markVisited: v }))} />
                {t('markSourceVisited', { city: job.source?.cityName || '…' })}
              </label>
              {created && <div className="full"><Callout icon={CheckCircle2}>{t('jobCreated', { city: created.source.cityName })}</Callout></div>}
            </div>
          </Panel>
          )}
        </div>
      </div>
    </div>
  );
}

function group(list, keyOf) {
  const m = new Map();
  for (const x of list) { const k = keyOf(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return m;
}
