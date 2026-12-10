// About RigSave: version, release date, supported game versions, author, license and links.
import { useEffect, useState } from 'react';
import { Info, ExternalLink, RefreshCw, Code, Scale, Bug, Gamepad2 } from 'lucide-react';
import { useApp } from '../App.jsx';
import { useT } from '../i18n.js';
import { call } from '../api.js';
import { Button, Modal, Panel } from './ui.jsx';
import logo from '../assets/logo/logo-app.png';

const REPO = 'https://github.com/DeezTW/RigSave';
// Save format versions RigSave reads and writes (tested with the newest)
export const SUPPORTED = { from: '1.50', to: '1.62' };
const BUILD_DATE = typeof __BUILD_DATE__ !== 'undefined' ? __BUILD_DATE__ : null;

export function AboutContent() {
  const { update, lang } = useApp();
  const { t } = useT();
  const [info, setInfo] = useState(null);
  useEffect(() => { call('env:about').then(setInfo, () => setInfo({})); }, []);

  const version = info?.version || update?.current || '';
  const date = BUILD_DATE ? new Date(BUILD_DATE).toLocaleDateString(lang, { year: 'numeric', month: 'long', day: 'numeric' }) : '—';
  const updateLine = !update?.supported ? t('updates.dev')
    : update.status === 'checking' ? t('updates.checking')
    : update.status === 'available' || update.status === 'downloading' || update.status === 'ready' ? t('updates.available', { version: update.version })
    : update.status === 'latest' ? t('updates.upToDate', { version })
    : '';

  const games = [['ets2', 'Euro Truck Simulator 2'], ['ats', 'American Truck Simulator']];
  const supported = v => {
    const n = /^(\d+)\.(\d+)/.exec(v || '');
    if (!n) return null;
    const x = Number(n[1]) * 1000 + Number(n[2]);
    const [a, b] = [SUPPORTED.from, SUPPORTED.to].map(s => s.split('.').map(Number)).map(([p, q]) => p * 1000 + q);
    return x >= a && x <= b;
  };

  return (
    <div className="col about" style={{ gap: 16 }}>
      <div className="about-hero">
        <div className="home-logo"><img src={logo} alt="RigSave" draggable="false" /></div>
        <div className="col" style={{ gap: 6 }}>
          <h1>RigSave</h1>
          <p className="dim">{t('about.tagline')}</p>
          <dl className="kv" style={{ gridTemplateColumns: '170px 1fr', marginTop: 6 }}>
            <dt>{t('about.version')}</dt><dd className="mono">{version || '—'}</dd>
            <dt>{t('about.released')}</dt><dd>{date}</dd>
            <dt>{t('about.author')}</dt><dd>DeezTW</dd>
            <dt>{t('about.license')}</dt><dd>PolyForm Strict 1.0.0</dd>
          </dl>
        </div>
      </div>

      <Panel title={t('about.games')}>
        <p className="small dim" style={{ marginBottom: 10 }}>{t('about.gamesSub', { from: SUPPORTED.from, to: SUPPORTED.to })}</p>
        <table className="table" style={{ border: '1px solid var(--border)', borderRadius: 6 }}>
          <thead><tr><th>{t('game')}</th><th>{t('about.supported')}</th><th>{t('about.installed')}</th></tr></thead>
          <tbody>
            {games.map(([g, name]) => {
              const v = info?.installed?.[g];
              const ok = supported(v);
              return (
                <tr key={g}>
                  <td><div className="row" style={{ gap: 8 }}><Gamepad2 size={14} className="faint" />{name}</div></td>
                  <td className="mono">{SUPPORTED.from} – {SUPPORTED.to}</td>
                  <td>{!info ? '…' : v
                    ? <span className={'mono' + (ok === false ? ' warn-text' : '')} title={ok === false ? t('about.untested') : undefined}>{v}{ok === false ? ' · ' + t('about.untested') : ''}</span>
                    : <span className="faint">{t('about.notInstalled')}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>

      <Panel title={t('updates.title')}>
        <div className="row wrap" style={{ gap: 10 }}>
          <span className="small dim grow">{updateLine}</span>
          {update?.supported && <Button size="sm" icon={RefreshCw} disabled={update.status === 'checking'} onClick={() => call('update:check').catch(() => {})}>{t('updates.checkNow')}</Button>}
        </div>
      </Panel>

      <Panel title={t('about.links')}>
        <div className="row wrap" style={{ gap: 8 }}>
          <a className="btn sm" href={REPO} target="_blank" rel="noreferrer"><Code size={14} />{t('about.repo')}<ExternalLink size={12} /></a>
          <a className="btn sm" href={REPO + '/releases'} target="_blank" rel="noreferrer"><RefreshCw size={14} />{t('about.releases')}<ExternalLink size={12} /></a>
          <a className="btn sm" href={REPO + '/issues'} target="_blank" rel="noreferrer"><Bug size={14} />{t('about.issues')}<ExternalLink size={12} /></a>
          <a className="btn sm" href={REPO + '/blob/main/LICENSE'} target="_blank" rel="noreferrer"><Scale size={14} />{t('about.licenseText')}<ExternalLink size={12} /></a>
        </div>
      </Panel>

      <div className="col small dim" style={{ gap: 6 }}>
        <p>{t('about.thanks')}</p>
        <p className="tiny faint">{t('about.disclaimer')}</p>
        <p className="tiny faint">Copyright © 2026 DeezTW</p>
      </div>
    </div>
  );
}

export default function AboutModal({ onClose }) {
  const { t } = useT();
  return (
    <Modal title={t('about.title')} icon={Info} width={720} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>{t('close')}</Button>}>
      <AboutContent />
    </Modal>
  );
}
