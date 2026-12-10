import { useEffect, useRef, useState } from 'react';
import { LayoutDashboard, Truck, Bus, Wrench, MapPinned, Warehouse, MapPin, PackagePlus, Route, History, Save, Settings, ArrowLeftRight, X, Undo2, AlertTriangle, RefreshCw, ListChecks, FilePlus2, UserCog, ShieldCheck, Info } from 'lucide-react';
import { useApp, TitleBar } from '../App.jsx';
import { useT } from '../i18n.js';
import { call } from '../api.js';
import { Button, Modal, Panel, PageHeader } from '../components/ui.jsx';
import { ProfileToolsPage } from '../components/ProfileTools.jsx';
import { PrivacyText } from '../components/Privacy.jsx';
import { AboutContent } from '../components/About.jsx';
import Dashboard from './Dashboard.jsx';
import ProgressPage from './Progress.jsx';
import Workshop from './Workshop.jsx';
import Cities from './Cities.jsx';
import Garages from './Garages.jsx';
import JobCreator from './JobCreator.jsx';
import RouteCreator from './RouteCreator.jsx';
import Terminals from './Terminals.jsx';
import Backups from './Backups.jsx';

export default function Editor({ openSettings }) {
  const { state, setState, run, toast, errorText, setBusy } = useApp();
  const { t } = useT();
  const [page, setPage] = useState('dashboard');
  const [showChanges, setShowChanges] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [conflict, setConflict] = useState(false);
  const [running, setRunning] = useState([]);
  const [liveSave, setLiveSave] = useState(null); // save dialog while the game is running
  const contentRef = useRef();

  const changes = state.changes || [];
  const coaches = state.hasCoaches;
  const gameOpen = running.includes(state.game);

  useEffect(() => {
    const check = () => call('env:running').then(setRunning).catch(() => {});
    check();
    const id = setInterval(check, 4000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => { contentRef.current?.scrollTo(0, 0); }, [page]);

  const nav = [
    { section: 'progress' },
    { id: 'dashboard', icon: LayoutDashboard },
    { id: 'truck', icon: Truck },
    coaches && { id: 'coaches', icon: Bus },
    { section: 'fleet' },
    { id: 'workshop', icon: Wrench },
    { section: 'world' },
    { id: 'cities', icon: MapPinned },
    { id: 'garages', icon: Warehouse },
    coaches && { id: 'terminals', icon: MapPin },
    { section: 'create' },
    { id: 'jobs', icon: PackagePlus },
    coaches && { id: 'routes', icon: Route },
    { section: 'other' },
    { id: 'backups', icon: History },
    { id: 'profileTools', icon: UserCog },
    { id: 'privacy', icon: ShieldCheck },
    { id: 'about', icon: Info },
  ].filter(Boolean);

  const save = async ({ force = false } = {}) => {
    if (gameOpen && !force) { setLiveSave({ name: t('liveSaveDefaultName') }); return; }
    setBusy({ title: t('saving') });
    try {
      const r = await call('session:save', { force });
      setState(r.state);
      setShowChanges(false);
      setLiveSave(null);
      toast(force ? t('savedLive') : t('saved'));
    } catch (e) {
      if (e.code === 'MODIFIED') setConflict(true);
      else if (e.code === 'GAME_RUNNING') setLiveSave({ name: t('liveSaveDefaultName') });
      else toast(errorText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const saveAsNew = async () => {
    setBusy({ title: t('saving') });
    try {
      const r = await call('session:saveAsNew', { name: liveSave.name });
      setState(r.state);
      setShowChanges(false);
      setLiveSave(null);
      toast(t('savedAsNew', { name: liveSave.name }));
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const reload = async () => {
    setConflict(false);
    await run(() => call('session:reload'));
  };

  const closeSave = () => {
    const go = async () => { await call('session:close'); setState(null); };
    if (changes.length) setConfirm({ text: t('closeSaveConfirm'), action: go });
    else go();
  };

  const pages = {
    dashboard: <Dashboard go={setPage} />,
    truck: <ProgressPage mode="truck" />,
    coaches: <ProgressPage mode="bus" />,
    workshop: <Workshop />,
    cities: <Cities />,
    garages: <Garages />,
    jobs: <JobCreator />,
    routes: <RouteCreator />,
    terminals: <Terminals />,
    backups: <Backups gameOpen={gameOpen} />,
    profileTools: <ProfileToolsPage gameOpen={gameOpen} />,
    privacy: <div className="page"><PageHeader title={t('privacy.title')} /><Panel><PrivacyText /></Panel></div>,
    about: <div className="page"><AboutContent /></div>,
  };

  const saveName = state.info?.name || state.saveDir.split(/[\\/]/).pop();

  return (
    <>
      <TitleBar>
        <span className="tb-sep" />
        <div className="crumbs ellipsis">
          <span className="game-tag">{state.game.toUpperCase()}</span>
          <span className="ellipsis" style={{ color: 'var(--text)' }}>{saveName}</span>
        </div>
        <div className="spacer" />
        <div className="no-drag row" style={{ gap: 6 }}>
          <Button variant="ghost" size="sm" icon={ArrowLeftRight} onClick={closeSave}>{t('closeSave')}</Button>
          <Button variant="ghost" size="sm" icon={Settings} onClick={openSettings} aria-label={t('settings')} />
          <Button size="sm" icon={ListChecks} disabled={!changes.length} onClick={() => setShowChanges(s => !s)}>
            {changes.length === 1 ? t('changes_one') : t('changes', { n: changes.length })}
          </Button>
          <Button variant="primary" size="sm" icon={Save} disabled={!changes.length} onClick={() => save()}>{t('save')}</Button>
        </div>
      </TitleBar>

      <div className="main">
        <nav className="sidebar" aria-label="sections">
          {nav.map((n, i) => n.section
            ? <div key={'s' + i} className="section">{t('navSections.' + n.section)}</div>
            : (
              <button key={n.id} className={'nav-item' + (page === n.id ? ' active' : '')} onClick={() => setPage(n.id)} aria-current={page === n.id ? 'page' : undefined}>
                <n.icon size={16} />{t('nav.' + n.id)}
              </button>
            ))}
          <div className="sidebar-foot">
            <div className="row" style={{ gap: 8 }}>
              <span className={'status-dot' + (gameOpen ? ' bad' : '')} />
              <span>{gameOpen ? t('statusGameOpen', { game: t(state.game) }) : t('statusGameClosed')}</span>
            </div>
            <span className="faint">{changes.length ? (changes.length === 1 ? t('changes_one') : t('changes', { n: changes.length })) + ' · ' + t('notSavedYet') : t('noChanges')}</span>
          </div>
        </nav>
        <main className="content" ref={contentRef}>
          {gameOpen && (
            <div className="banner-warn"><AlertTriangle size={16} /><span>{t('gameOpenBanner', { game: t(state.game) })}</span></div>
          )}
          <div key={page}>{pages[page]}</div>
        </main>
      </div>

      {showChanges && (
        <div className="drawer">
          <div className="modal-head" style={{ paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
            <h2 className="grow">{t('pendingChanges')}</h2>
            <Button variant="ghost" size="sm" icon={X} onClick={() => setShowChanges(false)} aria-label={t('close')} />
          </div>
          <div className="modal-body grow">
            {changes.map((c, i) => <div key={i} className="change-line"><span className="n">{i + 1}</span><span>{c.message}</span></div>)}
            {!changes.length && <div className="empty">{t('noChanges')}</div>}
          </div>
          <div className="modal-foot" style={{ borderTop: '1px solid var(--border)' }}>
            <Button variant="danger" icon={Undo2} disabled={!changes.length} onClick={() => setConfirm({ text: t('discardConfirm'), action: reload })}>{t('discard')}</Button>
            <Button variant="primary" icon={Save} disabled={!changes.length} onClick={() => save()}>{t('save')}</Button>
          </div>
        </div>
      )}

      {confirm && (
        <Modal title={t('confirm')} icon={AlertTriangle} onClose={() => setConfirm(null)}
          footer={<>
            <Button onClick={() => setConfirm(null)}>{t('cancel')}</Button>
            <Button variant="primary" onClick={async () => { const a = confirm.action; setConfirm(null); setShowChanges(false); await a(); }}>{t('confirm')}</Button>
          </>}>
          {confirm.text}
        </Modal>
      )}

      {liveSave && (
        <Modal title={t('liveSaveTitle')} icon={AlertTriangle} width={560} onClose={() => setLiveSave(null)}
          footer={<>
            <Button onClick={() => setLiveSave(null)}>{t('cancel')}</Button>
            <span className="spacer" />
            <Button variant="danger" icon={Save} onClick={() => save({ force: true })}>{t('liveSaveOverwrite')}</Button>
            <Button variant="primary" icon={FilePlus2} disabled={!liveSave.name.trim()} onClick={saveAsNew}>{t('liveSaveNew')}</Button>
          </>}>
          <div className="col" style={{ gap: 14 }}>
            <p>{t('liveSaveText', { game: t(state.game) })}</p>
            <label className="field"><span className="label">{t('liveSaveName')}</span>
              <input className="input" value={liveSave.name} maxLength={60} onChange={e => setLiveSave({ name: e.target.value })} />
            </label>
            <ol className="small dim steps">
              <li>{t('liveSaveStep1')}</li>
              <li>{t('liveSaveStep2')}</li>
            </ol>
            <p className="small dim">{t('liveSaveOverwriteNote')}</p>
          </div>
        </Modal>
      )}

      {conflict && (
        <Modal title={t('confirm')} icon={AlertTriangle} onClose={() => setConflict(false)}
          footer={<>
            <Button onClick={() => setConflict(false)}>{t('cancel')}</Button>
            <Button variant="primary" icon={RefreshCw} onClick={reload}>{t('reload')}</Button>
          </>}>
          {t('errors.MODIFIED')}
        </Modal>
      )}
    </>
  );
}
