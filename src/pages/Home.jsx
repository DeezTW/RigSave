import { useEffect, useState } from 'react';
import { Settings, FolderOpen, Save, Clock, Zap, Route, Users, AlertTriangle, RefreshCw, FolderInput, CircleAlert, Wrench, ShieldCheck, RotateCcw, Info } from 'lucide-react';
import { useApp, TitleBar } from '../App.jsx';
import { useT } from '../i18n.js';
import { call, fmtDate, fmtMoney } from '../api.js';
import { Button, Badge, Callout, Empty, Toggle, Loading } from '../components/ui.jsx';
import { heroFor } from '../photos.js';
import ProfileTools from '../components/ProfileTools.jsx';
import logo from '../assets/logo/logo-app.png';

const saveIcons = { autosave: Clock, quicksave: Zap, autosave_drive: Route, autosave_job: Route, multiplayer: Users, manual: Save, other: Save };
const GAME_COLOR = { ets2: '#3b78e0', ats: '#1f9d63' };

export default function Home({ openSettings, openPrivacy, openAbout }) {
  const { env, setEnv, settings, updateSettings, setBusy, setState, errorText, toast, lang, setProfile: setDriver } = useApp();
  const { t } = useT();
  const [game, setGame] = useState(settings.lastGame || 'ets2');
  const [profiles, setProfiles] = useState(null);
  const [profile, setProfile] = useState(null);
  const [saves, setSaves] = useState(null);
  const [save, setSave] = useState(null);
  const [running, setRunning] = useState(env.running || []);
  const [tools, setTools] = useState(false);

  useEffect(() => { document.documentElement.dataset.game = game; }, [game]);

  const loadProfiles = () => {
    setProfiles(null); setProfile(null); setSaves(null); setSave(null);
    call('profiles:list', game).then(list => {
      setProfiles(list);
      if (list.length) setProfile(list[0]);
    });
  };
  useEffect(loadProfiles, [game, settings.includeBackups, settings.documentsDir, settings.gameFolders?.[game]?.gameFolder, settings.gameFolders?.[game]?.profilesRoot]);

  const refreshEnv = async () => { const info = await call('env:info'); setEnv(info); await updateSettings({}); };
  const chooseFolder = async () => {
    try {
      const r = await call('env:chooseGameFolder', game);
      if (r) { await refreshEnv(); toast(t('gameFolderSet')); }
    } catch (e) { toast(errorText(e), 'error'); }
  };
  const resetFolder = async () => { await call('env:resetGameFolder', game); await refreshEnv(); };
  const folderInfo = env.games[game] || {};
  const customFolder = settings.gameFolders?.[game];

  useEffect(() => {
    if (!profile) return;
    setSaves(null); setSave(null);
    call('saves:list', profile.dir).then(list => {
      setSaves(list);
      const first = list.find(s => !s.empty);
      if (first) setSave(first);
    });
  }, [profile]);

  useEffect(() => {
    const id = setInterval(() => call('env:running').then(setRunning).catch(() => {}), 4000);
    return () => clearInterval(id);
  }, []);

  const open = async target => {
    const s0 = target || save;
    if (!s0 || s0.empty) return;
    setBusy({ title: t('loadingSave'), sub: env.games[game]?.installDir ? t('loadingGameData') + ' ' + t('loadingGameDataSub') : null });
    try {
      const s = await call('session:open', { game, profileDir: profile.dir, saveDir: s0.dir });
      setDriver({ name: profile.name, company: profile.company });
      setState(s);
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const saveTitle = s => s.name || t('saveKinds.' + s.kind) + (s.kind === 'autosave_drive' || s.kind === 'autosave_job' || s.kind === 'multiplayer' ? ' ' + (s.folder.match(/_(\d+)$/)?.[1] || '') : '');
  const when = s => (s.fileTime || s.modified / 1000) * 1000;

  return (
    <>
      <TitleBar>
        <div className="spacer" />
        <div className="no-drag row">
          <Button variant="ghost" size="sm" icon={Settings} onClick={openSettings}>{t('settings')}</Button>
        </div>
      </TitleBar>

      <div className="content">
        <div className="home">
          <div className="home-hero">
            <div className="home-logo"><img src={logo} alt={t('appName')} draggable="false" /></div>
            <div>
              <h1>{t('welcome')}</h1>
              <p className="dim" style={{ marginTop: 4 }}>{t('welcomeSub')}</p>
            </div>
          </div>

          <div className="game-cards">
            {['ets2', 'ats'].map(g => (
              <button key={g} className={'game-card' + (game === g ? ' on' : '')} style={{ '--gc': GAME_COLOR[g] }} onClick={() => setGame(g)} aria-pressed={game === g}>
                <img src={heroFor(g)} alt="" draggable="false" />
                <span className="gc-body">
                  <span className="grow">
                    <b>{t(g)}</b>
                    <span>{env.games[g]?.installDir ? t('installed') : <span className="row" style={{ gap: 4, display: 'inline-flex' }}><CircleAlert size={12} />{t('notInstalled')}</span>}</span>
                  </span>
                  {running.includes(g) && <Badge tone="danger" dot>{t('running')}</Badge>}
                </span>
              </button>
            ))}
          </div>

          {running.includes(game) && <Callout tone="warn" icon={AlertTriangle}>{t('gameRunning', { game: t(game) })}</Callout>}

          <div className="home-grid">
            <section className="panel">
              <div className="panel-head">
                <h2>{t('profiles')}</h2>
                <div className="row" style={{ gap: 4 }}>
                  <Button size="sm" variant="ghost" icon={Wrench} disabled={!profiles?.length} onClick={() => setTools(true)}>{t('profileTools')}</Button>
                  <Button size="sm" variant="ghost" icon={RefreshCw} onClick={loadProfiles} aria-label="refresh" />
                </div>
              </div>
              {!profiles && <Loading />}
              {profiles && !profiles.length && (
                <Empty icon={FolderOpen}>
                  <div className="col" style={{ alignItems: 'center', gap: 8, maxWidth: 360, textAlign: 'center' }}>
                    <b>{t('noProfiles')}</b>
                    <span className="small dim">{t('noProfilesSub', { game: t(game) })}</span>
                    <span className="tiny faint mono ellipsis" style={{ maxWidth: 340 }} title={customFolder?.profilesRoot || folderInfo.documents}>{customFolder?.profilesRoot || folderInfo.documents}</span>
                    <Button size="sm" variant="primary" icon={FolderInput} onClick={chooseFolder}>{t('chooseGameFolder')}</Button>
                  </div>
                </Empty>
              )}
              {profiles && profiles.length > 0 && (
                <div className="scroll" style={{ maxHeight: 420 }}>
                  {profiles.map(p => (
                    <div key={p.id} className={'list-item' + (profile?.id === p.id ? ' selected' : '')} onClick={() => setProfile(p)}>
                      <span className="avatar">{(p.name || '?').slice(0, 1).toUpperCase()}</span>
                      <div className="grow">
                        <div className="item-title ellipsis">{p.name}</div>
                        <div className="tiny faint ellipsis">{p.company || '—'}</div>
                      </div>
                      <div className="col" style={{ gap: 3, alignItems: 'flex-end' }}>
                        <Badge tone={p.rootKind === 'cloud' ? 'accent' : ''}>{p.rootLabel}</Badge>
                        {p.saveTime ? <span className="tiny faint">{fmtDate(p.saveTime * 1000, lang)}</span> : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="panel-foot">
                <Toggle on={settings.includeBackups} label={t('showBackups')} onChange={v => updateSettings({ includeBackups: v })} />
                <span className="small dim grow">{t('showBackups')}</span>
                {customFolder && <Button size="sm" variant="ghost" icon={RotateCcw} onClick={resetFolder} title={t('resetGameFolder')} aria-label={t('resetGameFolder')} />}
                <Button size="sm" variant="ghost" icon={FolderInput} onClick={chooseFolder} title={customFolder?.profilesRoot || folderInfo.documents}>{customFolder ? t('customFolder') : t('changeFolder')}</Button>
              </div>
            </section>

            <section className="panel">
              <div className="panel-head"><h2>{t('saves')}</h2>{profile && <span className="small dim">{profile.name}</span>}</div>
              {!profile && <Empty icon={Save}>{t('choosePofile')}</Empty>}
              {profile && !saves && <Loading />}
              {saves && (
                <div className="table-wrap" style={{ maxHeight: 420 }}>
                  <table className="table">
                    <thead><tr><th>{t('boardSave')}</th><th>{t('boardWhen')}</th><th className="right">{t('money')}</th></tr></thead>
                    <tbody>
                      {saves.map(s => {
                        const I = saveIcons[s.kind] || Save;
                        return (
                          <tr key={s.id} className={'clickable' + (save?.id === s.id ? ' selected' : '')} style={s.empty ? { opacity: 0.5 } : undefined}
                            onClick={() => !s.empty && setSave(s)} onDoubleClick={() => { if (!s.empty) { setSave(s); open(s); } }}>
                            <td><div className="row" style={{ gap: 8 }}><I size={14} className="faint" /><span className="ellipsis">{saveTitle(s)}</span>{s.empty && <Badge tone="danger">{t('emptySave')}</Badge>}</div></td>
                            <td className="dim">{s.empty ? '—' : <span title={new Date(when(s)).toLocaleString(lang)}>{fmtDate(when(s), lang)}</span>}</td>
                            <td className="right mono">{s.money != null ? fmtMoney(s.money, game, lang) : '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {!saves.length && <Empty>—</Empty>}
                </div>
              )}
              <div className="panel-foot">
                <span className="tiny faint grow">{t('doubleClickHint')}</span>
                <Button variant="primary" icon={FolderOpen} disabled={!save || save.empty} onClick={() => open()}>{t('openSave')}</Button>
              </div>
            </section>
          </div>
          <div className="home-foot">
            <button className="link-btn small" onClick={openPrivacy}><ShieldCheck size={13} />{t('privacyLink')}</button>
            <button className="link-btn small" onClick={openAbout}><Info size={13} />{t('nav.about')}</button>
          </div>
        </div>
      </div>

      {tools && profiles?.length > 0 && (
        <ProfileTools game={game} profiles={profiles} current={profile} gameOpen={running.includes(game)}
          onClose={() => setTools(false)} onCreated={() => call('profiles:list', game).then(setProfiles)} />
      )}
    </>
  );
}
