import { useEffect, useState } from 'react';
import { ChevronsUp, Eraser, Route, Gem, Wine, Timer, Leaf, Clock, Star, Armchair, Heart } from 'lucide-react';
import { useApp } from '../App.jsx';
import { useT } from '../i18n.js';
import { call, fmtNum } from '../api.js';
import { Button, Panel, Bar, Ranks, NumberField, AdrPlacard, Loading, PageHeader } from '../components/ui.jsx';
import { photos } from '../photos.js';

const TRUCK_SKILLS = [['long_dist', Route], ['heavy', Gem], ['fragile', Wine], ['urgent', Timer], ['mechanical', Leaf]];
const BUS_SKILLS = [['long_duty', Route], ['tight_schedule', Clock], ['satisfaction_decrease', Star], ['low_acceleration', Armchair], ['satisfaction_increase', Heart], ['ecodriving', Leaf]];

export default function ProgressPage({ mode }) {
  const { run, version, lang, state } = useApp();
  const { t } = useT();
  const [p, setP] = useState(null);

  useEffect(() => { call('progress:get').then(setP); }, [version]);
  if (!p) return <Loading />;

  const bus = mode === 'bus';
  const data = bus ? p.bus : p.truck;
  if (!data) return null;
  const names = t(bus ? 'coachLevelNames' : 'truckLevelNames');

  const setLevel = level => run(() => call('progress:setLevel', { mode, level: Math.max(0, Math.min(999, level)) }));
  const setXp = xp => run(() => call('progress:setExperience', { mode, xp }));
  const setSkill = (skill, value) => run(() => call(bus ? 'progress:setBusSkill' : 'progress:setTruckSkill', { skill, value }));
  const clearAll = () => run(async () => {
    for (const [s] of bus ? BUS_SKILLS : TRUCK_SKILLS) await call(bus ? 'progress:setBusSkill' : 'progress:setTruckSkill', { skill: s, value: 0 });
    if (!bus) await call('progress:setAdr', [false, false, false, false, false, false]);
  });

  const skills = bus ? BUS_SKILLS : TRUCK_SKILLS;
  const max = bus ? 3 : 6;
  const photo = bus ? photos.coachBlue : state.game === 'ats' ? photos.atsRoad : photos.ets2Hero;

  return (
    <div className="page">
      <PageHeader title={t(bus ? 'coachTitle' : 'truckTitle')} sub={t(bus ? 'coachSub' : 'truckSub')} photo={photo} />

      <Panel title={t('levelAndXp')}>
        <div style={{ display: 'grid', gridTemplateColumns: '150px minmax(0, 1fr)', gap: 24, alignItems: 'center' }}>
          <div className="col" style={{ gap: 2 }}>
            <span className="label">{t('level')}</span>
            <span style={{ fontFamily: 'var(--f-cond)', fontSize: 52, fontWeight: 600, lineHeight: 1 }}>{data.level}</span>
            <span className="small dim">{names[data.nameIndex]}</span>
          </div>
          <div className="col" style={{ gap: 12 }}>
            <div className="row small">
              <span className="mono">{fmtNum(data.xp, lang)} XP</span>
              <span className="spacer" />
              <span className="dim">{fmtNum(Math.max(0, data.nextLevelXp - data.xp), lang)} {t('nextLevel', { n: data.level + 1 })}</span>
            </div>
            <Bar value={data.progress} large />
            <div className="row wrap" style={{ gap: 16 }}>
              <div className="field"><span className="label">{t('levelExact')}</span>
                <div className="row" style={{ gap: 4 }}>
                  <Button size="sm" onClick={() => setLevel(data.level - 10)}>−10</Button>
                  <Button size="sm" onClick={() => setLevel(data.level - 1)}>−1</Button>
                  <NumberField value={data.level} min={0} max={999} width={70} onCommit={setLevel} label={t('levelExact')} />
                  <Button size="sm" onClick={() => setLevel(data.level + 1)}>+1</Button>
                  <Button size="sm" onClick={() => setLevel(data.level + 10)}>+10</Button>
                  <Button size="sm" variant="primary" icon={ChevronsUp} onClick={() => setLevel(Math.max(150, data.level))}>{t('top')}</Button>
                </div>
              </div>
              <div className="field"><span className="label">{t('xpExact')}</span>
                <NumberField value={data.xp} min={0} width={140} onCommit={setXp} label={t('xpExact')} suffix="XP" />
              </div>
            </div>
          </div>
        </div>
      </Panel>

      <div style={{ display: 'grid', gridTemplateColumns: bus ? '1fr' : 'minmax(0, 7fr) minmax(0, 5fr)', gap: 16, alignItems: 'start' }}>
        <Panel title={t('skills')} flush actions={<>
          <span className="small dim">{t('pointsUsed', { used: data.pointsUsed, level: data.level })}</span>
          <Button size="sm" variant="ghost" icon={Eraser} onClick={clearAll}>{t('resetSkills')}</Button>
          <Button size="sm" icon={ChevronsUp} onClick={() => run(() => call('progress:maxSkills', mode))}>{t('maxSkills')}</Button>
        </>}>
          <table className="table">
            <tbody>
              {skills.map(([key, I]) => {
                const [name, desc] = t((bus ? 'busSkills.' : 'truckSkills.') + key);
                return (
                  <tr key={key}>
                    <td className="shrink"><div className="icon-tile accent"><I size={15} /></div></td>
                    <td><div className="item-title">{name}</div><div className="tiny faint">{desc}</div></td>
                    <td className="right shrink"><Ranks value={data.skills[key]} max={max} label={name} onChange={v => setSkill(key, v)} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>

        {!bus && (
          <Panel title={t('adr')}>
            <p className="small dim" style={{ marginBottom: 10 }}>{t('adrHint')}</p>
            <div className="adr-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
              {data.adr.map((on, i) => (
                <button key={i} className={'adr-chip' + (on ? ' on' : '')} aria-pressed={on}
                  onClick={() => run(() => call('progress:setAdr', data.adr.map((x, j) => (j === i ? !x : x))))}>
                  <AdrPlacard index={i} on={on} />
                  <span className="adr-txt">{t('adrClasses')[i]}<br /><span className="tiny faint">{t('adrClass', { n: [1, 2, 3, 4, 6, 8][i] })}</span></span>
                </button>
              ))}
            </div>
          </Panel>
        )}
      </div>
    </div>
  );
}
