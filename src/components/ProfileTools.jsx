// Profile tools (home screen and the editor's sidebar): copy controls / settings, developer console
// and free camera, and new profiles created from an existing one. The game must be closed for all of them.
import { useEffect, useState } from 'react';
import { Wrench, Copy, Terminal, UserPlus, AlertTriangle, Check } from 'lucide-react';
import { useApp } from '../App.jsx';
import { useT } from '../i18n.js';
import { call } from '../api.js';
import { Modal, Button, Segmented, CheckBox, Callout, Toggle, Badge, Panel, PageHeader, Loading } from './ui.jsx';

export default function ProfileTools({ onClose, ...props }) {
  const { t } = useT();
  return (
    <Modal title={t('profileTools')} icon={Wrench} width={640} onClose={onClose}
      footer={<Button onClick={onClose}>{t('close')}</Button>}>
      <ProfileToolsBody {...props} />
    </Modal>
  );
}

// Editor page: tools for the profile of the open save
export function ProfileToolsPage({ gameOpen }) {
  const { state } = useApp();
  const { t } = useT();
  const [profiles, setProfiles] = useState(null);
  const load = () => call('profiles:list', state.game).then(setProfiles, () => setProfiles([]));
  useEffect(() => { load(); }, [state.game]);
  const norm = d => (d || '').replace(/[\\/]+$/, '').toLowerCase();
  const current = profiles?.find(p => norm(p.dir) === norm(state.profileDir)) || null;
  return (
    <div className="page">
      <PageHeader title={t('profileTools')} sub={t('ptPageSub')} />
      <Panel>
        {!profiles ? <Loading /> : <ProfileToolsBody game={state.game} profiles={profiles} current={current} gameOpen={gameOpen} onCreated={load} />}
      </Panel>
    </div>
  );
}

export function ProfileToolsBody({ game, profiles, current, gameOpen, onCreated }) {
  const { t } = useT();
  const [tab, setTab] = useState('copy');
  return (
      <div className="col" style={{ gap: 16 }}>
        <Segmented value={tab} onChange={setTab} options={[
          { value: 'copy', label: t('ptCopy'), icon: Copy },
          { value: 'dev', label: t('ptDev'), icon: Terminal },
          { value: 'create', label: t('ptCreate'), icon: UserPlus },
        ]} />
        {gameOpen && <Callout tone="warn" icon={AlertTriangle}>{t('ptGameOpen', { game: t(game) })}</Callout>}
        {tab === 'copy' && <CopySettings game={game} profiles={profiles} current={current} />}
        {tab === 'dev' && <DevMode game={game} profiles={profiles} current={current} />}
        {tab === 'create' && <CreateProfile game={game} profiles={profiles} current={current} onCreated={onCreated} />}
      </div>
  );
}

const ProfileSelect = ({ profiles, value, onChange, label }) => (
  <label className="field"><span className="label">{label}</span>
    <select className="input" value={value || ''} onChange={e => onChange(e.target.value)}>
      {profiles.map(p => <option key={p.id} value={p.id}>{p.name}{p.company ? ' · ' + p.company : ''} ({p.rootLabel})</option>)}
    </select>
  </label>
);

function CopySettings({ game, profiles, current }) {
  const { run } = useApp();
  const { t } = useT();
  const [from, setFrom] = useState(current?.id || profiles[0]?.id);
  const [to, setTo] = useState([]);
  const [parts, setParts] = useState({ controls: true, config: true });
  const [files, setFiles] = useState(null);

  useEffect(() => { setFiles(null); call('profiles:settingsFiles', { game, id: from }).then(setFiles, () => setFiles({ controls: [], config: [] })); setTo(ts => ts.filter(x => x !== from)); }, [from, game]);

  const targets = profiles.filter(p => p.id !== from);
  const toggle = id => setTo(ts => (ts.includes(id) ? ts.filter(x => x !== id) : [...ts, id]));
  const none = files && !(parts.controls && files.controls.length) && !(parts.config && files.config.length);
  const copy = () => run(() => call('profiles:copySettings', { game, fromId: from, toIds: to, parts }), r => t('ptCopied', { n: r.copied.length }));

  return (
    <div className="col" style={{ gap: 14 }}>
      <p className="small dim">{t('ptCopySub')}</p>
      <ProfileSelect profiles={profiles} value={from} onChange={setFrom} label={t('ptFrom')} />
      <div className="field"><span className="label">{t('ptWhat')}</span>
        <div className="col" style={{ gap: 8 }}>
          <div className="row" style={{ gap: 8 }}>
            <CheckBox on={parts.controls} label={t('ptControls')} onChange={v => setParts(p => ({ ...p, controls: v }))} />
            <span>{t('ptControls')}</span>
            <span className="tiny faint">{files ? (files.controls.join(', ') || t('ptNoFiles')) : '…'}</span>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <CheckBox on={parts.config} label={t('ptConfig')} onChange={v => setParts(p => ({ ...p, config: v }))} />
            <span>{t('ptConfig')}</span>
            <span className="tiny faint">{files ? (files.config.join(', ') || t('ptNoFiles')) : '…'}</span>
          </div>
        </div>
      </div>
      <div className="field"><span className="label">{t('ptTo')}</span>
        <div className="scroll pt-targets">
          {targets.map(p => (
            <div key={p.id} className={'list-item' + (to.includes(p.id) ? ' selected' : '')} onClick={() => toggle(p.id)}>
              <CheckBox on={to.includes(p.id)} label={p.name} onChange={() => toggle(p.id)} />
              <div className="grow ellipsis">{p.name} <span className="tiny faint">{p.company}</span></div>
              <Badge>{p.rootLabel}</Badge>
            </div>
          ))}
          {!targets.length && <div className="empty small">{t('ptNoOthers')}</div>}
        </div>
      </div>
      <p className="tiny faint">{t('ptBackupNote')}</p>
      <div className="row"><span className="spacer" />
        <Button variant="primary" icon={Copy} disabled={!to.length || none || !files} onClick={copy}>{t('ptCopyBtn', { n: to.length })}</Button>
      </div>
    </div>
  );
}

function DevMode({ game, profiles, current }) {
  const { run } = useApp();
  const { t } = useT();
  const [scope, setScope] = useState('all');
  const [profileId, setProfileId] = useState(current?.id || profiles[0]?.id);
  const [state, setState] = useState(null);
  const load = () => call('profiles:devMode', { game, scope: profileId }).then(setState, () => setState(null));
  useEffect(() => { load(); }, [game, profileId]);

  const cur = state ? (scope === 'all' ? state.all : state.profile) : null;
  const set = async enabled => {
    try { await run(() => call('profiles:setDevMode', { game, scope: scope === 'all' ? 'all' : profileId, enabled }), enabled ? t('ptDevOn') : t('ptDevOff')); }
    catch { /* shown by run */ }
    load();
  };

  return (
    <div className="col" style={{ gap: 14 }}>
      <p className="small dim">{t('ptDevSub')}</p>
      <Segmented value={scope} onChange={setScope} options={[{ value: 'all', label: t('ptDevAll') }, { value: 'profile', label: t('ptDevProfile') }]} />
      {scope === 'profile' && <ProfileSelect profiles={profiles} value={profileId} onChange={setProfileId} label={t('profile')} />}
      <div className="row dev-row">
        <Terminal size={18} className="faint" />
        <div className="col grow" style={{ gap: 2 }}>
          <b>{t('ptDevSwitch')}</b>
          <span className="tiny faint mono">uset g_developer "1" · uset g_console "1"</span>
        </div>
        {cur && cur.enabled && <Badge tone="ok" icon={Check}>{t('ptDevActive')}</Badge>}
        <Toggle on={!!cur?.enabled} label={t('ptDevSwitch')} onChange={set} />
      </div>
      {scope === 'all' && state && !state.all.available && <Callout tone="warn" icon={AlertTriangle}>{t('errors.NO_GAME_CONFIG')}</Callout>}
      <ul className="small dim steps">
        <li>{t('ptDevKeyConsole')}</li>
        <li>{t('ptDevKeyCamera')}</li>
      </ul>
      {scope === 'profile' && <p className="tiny faint">{t('ptDevProfileNote')}</p>}
    </div>
  );
}

function CreateProfile({ game, profiles, current, onCreated }) {
  const { run } = useApp();
  const { t } = useT();
  const [source, setSource] = useState(current?.id || profiles[0]?.id);
  const src = profiles.find(p => p.id === source);
  const [name, setName] = useState('');
  const [company, setCompany] = useState(src?.company || '');
  const [includeSaves, setIncludeSaves] = useState(false);
  useEffect(() => { setCompany(src?.company || ''); }, [source]);

  const taken = profiles.some(p => p.name.trim().toLowerCase() === name.trim().toLowerCase());
  const create = async () => {
    try {
      await run(() => call('profiles:create', { game, sourceId: source, name, company, includeSaves }), t('ptCreated', { name: name.trim() }));
      setName('');
      onCreated?.();
    } catch { /* shown by run */ }
  };

  return (
    <div className="col" style={{ gap: 14 }}>
      <p className="small dim">{t('ptCreateSub')}</p>
      <ProfileSelect profiles={profiles} value={source} onChange={setSource} label={t('ptCreateFrom')} />
      <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
        <label className="field grow"><span className="label">{t('ptName')}</span>
          <input className="input" value={name} maxLength={30} onChange={e => setName(e.target.value)} placeholder={t('ptNamePh')} />
        </label>
        <label className="field grow"><span className="label">{t('ptCompany')}</span>
          <input className="input" value={company} maxLength={40} onChange={e => setCompany(e.target.value)} />
        </label>
      </div>
      {taken && <Callout tone="warn" icon={AlertTriangle}>{t('errors.PROFILE_EXISTS')}</Callout>}
      <div className="row" style={{ gap: 8 }}>
        <Toggle on={includeSaves} label={t('ptIncludeSaves')} onChange={setIncludeSaves} />
        <span className="small">{t('ptIncludeSaves')}</span>
      </div>
      <p className="tiny faint">{includeSaves ? t('ptWithSavesNote') : t('ptNoSavesNote')}</p>
      <div className="row"><span className="spacer" />
        <Button variant="primary" icon={UserPlus} disabled={!name.trim() || taken || !source} onClick={create}>{t('ptCreateBtn')}</Button>
      </div>
    </div>
  );
}
