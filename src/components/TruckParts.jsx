// Engine and transmission of a truck: any truck's engine or transmission from the installed game
// (electric ones included; bus and car parts are not offered).
import { useEffect, useMemo, useState } from 'react';
import { Cog, Gauge, Zap, AlertTriangle, Check } from 'lucide-react';
import { useApp } from '../App.jsx';
import { useT } from '../i18n.js';
import { call, fmtNum } from '../api.js';
import { Button, Modal, PickList, Badge, Callout, Segmented } from './ui.jsx';

let catalogCache = null; // { game, data }

function useCatalog(game) {
  const [data, setData] = useState(catalogCache?.game === game ? catalogCache.data : null);
  useEffect(() => {
    if (catalogCache?.game === game) return;
    call('vehicles:partCatalog').then(d => { catalogCache = { game, data: d }; setData(d); }, () => setData({ engines: [], transmissions: [] }));
  }, [game]);
  return data;
}

const fileName = p => (p || '').split('/').pop().replace(/\.sii$/, '');

export function partSpec(kind, x, game, t, lang) {
  if (!x) return '';
  if (kind === 'engine') {
    const torque = x.torque ? (game === 'ats' ? `${fmtNum(Math.round(x.torque * 0.7376), lang)} lb-ft` : `${fmtNum(x.torque, lang)} Nm`) : '';
    return [x.hp ? `${fmtNum(x.hp, lang)} ${t('parts.hp')}` : '', x.kw ? `${fmtNum(x.kw, lang)} kW` : '', torque].filter(Boolean).join(' · ');
  }
  return [x.gears ? t('parts.gears', { n: x.gears }) : '', x.crawls ? t('parts.crawls', { n: x.crawls }) : '', x.retarder ? t('parts.retarder') : '', x.automatic ? t('parts.automatic') : '']
    .filter(Boolean).join(' · ');
}

export default function TruckParts({ vehicle }) {
  const { state, run, version, lang } = useApp();
  const { t } = useT();
  const catalog = useCatalog(state.game);
  const [current, setCurrent] = useState(null);
  const [picker, setPicker] = useState(null); // 'engine' | 'transmission'

  useEffect(() => { setCurrent(null); call('vehicles:parts', vehicle.id).then(setCurrent, () => setCurrent({})); }, [vehicle.id, version]);

  if (!catalog || !current) return null;
  const list = kind => (kind === 'engine' ? catalog.engines : catalog.transmissions);
  const find = kind => list(kind).find(x => x.path === current[kind]);
  const noData = !catalog.engines.length && !catalog.transmissions.length;

  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 8 }}><Cog size={15} className="faint" /><b className="small">{t('parts.title')}</b></div>
      {noData ? <Callout tone="warn" icon={AlertTriangle}>{t('parts.noData')}</Callout> : ['engine', 'transmission'].map(kind => {
        const x = find(kind);
        return (
          <div key={kind} className="part-row">
            <span className="small dim">{t('parts.' + kind)}</span>
            <div className="row" style={{ gap: 8, minWidth: 0 }}>
              <div className="col grow" style={{ gap: 1, minWidth: 0 }}>
                <span className="ellipsis small">{current[kind] ? (x?.name || fileName(current[kind])) : '—'}{x?.electric && <Zap size={12} className="warn-text" style={{ marginLeft: 4, verticalAlign: -1 }} />}</span>
                <span className="tiny faint ellipsis">{x ? `${x.truckName} · ${partSpec(kind, x, state.game, t, lang)}` : ''}</span>
              </div>
              <Button size="sm" disabled={!current[kind]} onClick={() => setPicker(kind)}>{t('parts.change')}</Button>
            </div>
          </div>
        );
      })}
      {picker && (
        <PartPicker kind={picker} items={list(picker)} current={current[picker]} vehicle={vehicle} onClose={() => setPicker(null)}
          onPick={x => { setPicker(null); run(() => call('vehicles:setPart', { id: vehicle.id, kind: picker, path: x.path }), t('parts.changed', { name: x.name || fileName(x.path) })).catch(() => {}); }} />
      )}
    </div>
  );
}

function PartPicker({ kind, items, current, vehicle, onClose, onPick }) {
  const { state, lang } = useApp();
  const { t } = useT();
  const ownTruck = /\/def\/vehicle\/truck\/([^/]+)\//.exec(current || '')?.[1];
  const [scope, setScope] = useState('all');
  const [sel, setSel] = useState(null);
  const shown = useMemo(() => items.filter(x => scope === 'all' || x.truck === ownTruck), [items, scope, ownTruck]);
  const chosen = sel || items.find(x => x.path === current);
  const foreign = sel && sel.truck !== ownTruck;

  return (
    <Modal title={t(kind === 'engine' ? 'parts.pickEngine' : 'parts.pickTransmission')} icon={kind === 'engine' ? Gauge : Cog} width={680} onClose={onClose}
      footer={<>
        <Button onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" icon={Check} disabled={!sel || sel.path === current} onClick={() => onPick(sel)}>{t('parts.fit')}</Button>
      </>}>
      <div className="col" style={{ gap: 12 }}>
        <div className="row wrap" style={{ gap: 10 }}>
          <span className="small dim grow">{vehicle.name}</span>
          <Segmented value={scope} onChange={setScope} options={[
            { value: 'all', label: t('parts.allTrucks', { n: items.length }) },
            { value: 'own', label: t('parts.thisTruck') },
          ]} />
        </div>
        <PickList items={shown} height={360} autoFocus placeholder={t('parts.search')}
          getKey={x => x.path} selected={chosen?.path}
          getText={x => `${x.name} ${x.truckName} ${x.hp || ''} ${x.electric ? 'electric eléctrico' : ''}`}
          onSelect={setSel}
          renderItem={x => (
            <div className="part-opt">
              <div className="col" style={{ gap: 1, minWidth: 0 }}>
                <span className="ellipsis">{x.name}{x.path === current && <span className="tiny faint"> · {t('parts.current')}</span>}</span>
                <span className="tiny faint ellipsis">{x.truckName}</span>
              </div>
              {x.electric && <Badge tone="warn" icon={Zap}>{t('parts.electric')}</Badge>}
              <span className="spec tiny mono dim">{partSpec(kind, x, state.game, t, lang)}</span>
            </div>
          )} />
        {foreign && <Callout tone="warn" icon={AlertTriangle}>{t(sel.electric ? 'parts.electricNote' : 'parts.foreignNote')}</Callout>}
      </div>
    </Modal>
  );
}
