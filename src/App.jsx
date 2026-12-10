import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Settings as SettingsIcon, Moon, Sun, FolderOpen, Image as ImageIcon, ExternalLink } from 'lucide-react';
import { I18nContext, makeT, LANGUAGES } from './i18n.js';
import { call, onState } from './api.js';
import { Toasts, Modal, Button, Segmented, BrandMark } from './components/ui.jsx';
import { photos, credits } from './photos.js';
import Home from './pages/Home.jsx';
import Editor from './pages/Editor.jsx';
import PrivacyModal from './components/Privacy.jsx';
import UpdateNotice, { UpdateSettings } from './components/UpdateNotice.jsx';
import LanguagePicker from './components/LanguagePicker.jsx';
import AboutModal from './components/About.jsx';

export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

export default function App() {
  const [env, setEnv] = useState(null);
  const [settings, setSettings] = useState(null);
  const [state, setState] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [busy, setBusy] = useState(null);
  const [version, setVersion] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [update, setUpdate] = useState(null);
  const [profile, setProfile] = useState(null);
  const toastId = useRef(0);

  const lang = settings?.language || 'es';
  const t = useMemo(() => makeT(lang), [lang]);

  useEffect(() => {
    onState(s => setState(s));
    call('env:info').then(info => { setEnv(info); setSettings(info.settings); });
    call('update:state').then(setUpdate).catch(() => {});
    return window.api.onUpdate?.(setUpdate);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = settings?.theme || 'dark';
    document.documentElement.lang = lang;
  }, [settings?.theme, lang]);

  useEffect(() => { if (state?.game) document.documentElement.dataset.game = state.game; }, [state?.game]);

  const toast = useCallback((message, type = 'success') => {
    const id = ++toastId.current;
    setToasts(ts => [...ts, { id, message, type }]);
    setTimeout(() => setToasts(ts => ts.filter(x => x.id !== id)), type === 'error' ? 6000 : 3400);
  }, []);

  const errorText = useCallback(e => {
    const msg = t('errors.' + e.code);
    return msg !== 'errors.' + e.code ? msg : e.message;
  }, [t]);

  // Runs an API mutation, refreshes views, shows errors
  const run = useCallback(async (fn, success) => {
    try {
      const r = await fn();
      setVersion(v => v + 1);
      if (success) toast(typeof success === 'function' ? success(r) : success);
      return r;
    } catch (e) {
      toast(errorText(e), 'error');
      throw e;
    }
  }, [toast, errorText]);

  const updateSettings = async patch => {
    const s = await call('settings:set', patch);
    setSettings(s);
    if (patch.theme) await window.api.setTheme(patch.theme);
    if (patch.gameLang) setVersion(v => v + 1);
    return s;
  };

  const ctx = { env, setEnv, settings, updateSettings, state, setState, toast, run, errorText, version, bump: () => setVersion(v => v + 1), busy, setBusy, lang, profile, setProfile, update };

  if (!env) return <div className="loading-screen"><div className="spinner" /></div>;
  const firstRunLanguage = !settings.languageChosen && !settings.privacySeen;

  return (
    <I18nContext.Provider value={{ lang, t }}>
      <AppContext.Provider value={ctx}>
        <div className="app">
          {state ? <Editor openSettings={() => setShowSettings(true)} />
            : <Home openSettings={() => setShowSettings(true)} openPrivacy={() => setShowPrivacy(true)} openAbout={() => setShowAbout(true)} />}
        </div>
        {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
        {showAbout && <AboutModal onClose={() => setShowAbout(false)} />}
        {/* first start: language first, then the privacy policy (earlier versions already showed the policy) */}
        {firstRunLanguage && <LanguagePicker initial={settings.language} onChoose={l => updateSettings({ language: l, languageChosen: true })} />}
        {!firstRunLanguage && (showPrivacy || !settings.privacySeen) && (
          <PrivacyModal firstRun={!settings.privacySeen} onClose={() => { setShowPrivacy(false); if (!settings.privacySeen) updateSettings({ privacySeen: true }); }} />
        )}
        {busy && (
          <div className="loading-screen" style={{ background: 'color-mix(in srgb, var(--bg) 88%, transparent)' }}>
            <div className="col" style={{ alignItems: 'center', gap: 14, textAlign: 'center' }}>
              <div className="spinner" />
              <h2>{busy.title}</h2>
              {busy.sub && <p className="dim small" style={{ maxWidth: 360 }}>{busy.sub}</p>}
            </div>
          </div>
        )}
        <UpdateNotice />
        <Toasts toasts={toasts} />
      </AppContext.Provider>
    </I18nContext.Provider>
  );
}

export function TitleBar({ children }) {
  const { t } = useContext(I18nContext);
  return (
    <div className="titlebar">
      <div className="brand">
        <BrandMark />
        <span className="wordmark" aria-label={t('appName')}>Rig<span>Save</span></span>
      </div>
      {children}
    </div>
  );
}

const photoByFile = Object.fromEntries(Object.entries(photos).map(([k, v]) => [k.replace(/[A-Z]/g, m => '-' + m.toLowerCase()).replace(/(\d)/, '$1') + '.jpg', v]));

function SettingsModal({ onClose }) {
  const { settings, updateSettings, env } = useApp();
  const { t } = useContext(I18nContext);
  const [tab, setTab] = useState('general');
  const gameLangs = [
    ['es_la', 'Español (Latinoamérica)'], ['es_es', 'Español (España)'], ['en_gb', 'English (UK)'], ['en_us', 'English (US)'],
    ['pt_br', 'Português (Brasil)'], ['pt_pt', 'Português'], ['fr_fr', 'Français'], ['de_de', 'Deutsch'], ['it_it', 'Italiano'],
    ['pl_pl', 'Polski'], ['ru_ru', 'Русский'], ['tr_tr', 'Türkçe'], ['nl_nl', 'Nederlands'], ['cs_cz', 'Čeština'],
  ];
  return (
    <Modal title={t('settings')} icon={SettingsIcon} onClose={onClose} width={600} footer={<Button variant="primary" onClick={onClose}>{t('close')}</Button>}>
      <div className="col" style={{ gap: 18 }}>
        <Segmented value={tab} onChange={setTab} options={[{ value: 'general', label: t('general'), icon: SettingsIcon }, { value: 'credits', label: t('photoCredits'), icon: ImageIcon }]} />
        {tab === 'general' && (
          <>
            <label className="field"><span className="label">{t('language')}</span>
              <select className="input" value={settings.language} onChange={e => updateSettings({ language: e.target.value })}>
                {LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label className="field"><span className="label">{t('gameLanguage')}</span>
              <select className="input" value={settings.gameLang} onChange={e => updateSettings({ gameLang: e.target.value })}>
                {gameLangs.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <div className="field"><span className="label">{t('theme')}</span>
              <Segmented value={settings.theme} onChange={v => updateSettings({ theme: v })}
                options={[{ value: 'dark', label: t('dark'), icon: Moon }, { value: 'light', label: t('light'), icon: Sun }]} />
            </div>
            <div className="field"><span className="label">{t('documents')}</span>
              <div className="row">
                <div className="input ellipsis mono small" style={{ display: 'flex', alignItems: 'center' }}>{env.documentsDir}</div>
                <Button icon={FolderOpen} aria-label={t('chooseFolder')} onClick={async () => { const s = await call('env:chooseDocuments'); updateSettings({ documentsDir: s.documentsDir }); }} />
              </div>
            </div>
            <Button icon={FolderOpen} onClick={() => call('env:openFolder', env.backupRoot)}>{t('openBackups')}</Button>
            <UpdateSettings />
          </>
        )}
        {tab === 'credits' && (
          <div className="credits">
            <p className="small dim" style={{ marginBottom: 8 }}>{t('photoCreditsSub')}</p>
            {credits.map(c => (
              <div key={c.file} className="credit-row">
                <img src={photoByFile[c.file]} alt="" />
                <div className="col" style={{ gap: 2 }}>
                  <b className="ellipsis">{c.title.replace(/^File:/, '').replace(/\.\w+$/, '')}</b>
                  <span className="dim">{c.author || '—'} · {c.license}</span>
                  <a href={c.source} target="_blank" rel="noreferrer" className="tiny row" style={{ gap: 4 }}>Wikimedia Commons <ExternalLink size={11} /></a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

