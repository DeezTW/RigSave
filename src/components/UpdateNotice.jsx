// Update card (new version, download progress, restart to install) and the status line for Settings.
import { useState } from 'react';
import { Download, RotateCw, X, ExternalLink, AlertTriangle } from 'lucide-react';
import { useApp } from '../App.jsx';
import { useT } from '../i18n.js';
import { call } from '../api.js';
import { Button, Bar, Modal, Toggle } from './ui.jsx';

export function useUpdateActions() {
  const { state, toast, errorText } = useApp();
  const [confirm, setConfirm] = useState(false);
  const guard = fn => async () => { try { await fn(); } catch (e) { toast(errorText(e), 'error'); } };
  return {
    download: guard(() => call('update:download')),
    install: () => (state?.changes?.length ? setConfirm(true) : guard(() => call('update:install'))()),
    confirm, setConfirm,
    installAnyway: guard(() => { setConfirm(false); return call('update:install'); }),
  };
}

export default function UpdateNotice() {
  const { update } = useApp();
  const { t } = useT();
  const [hidden, setHidden] = useState(null); // version the user postponed
  const a = useUpdateActions();
  if (!update || !['available', 'downloading', 'ready'].includes(update.status) || hidden === update.version) return null;

  return (
    <>
      <div className="update-card" role="status">
        <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
          <span className="update-icon">{update.status === 'ready' ? <RotateCw size={16} /> : <Download size={16} />}</span>
          <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
            <b>{update.status === 'ready' ? t('updates.ready') : t('updates.available', { version: update.version })}</b>
            <span className="small dim">
              {update.status === 'ready' ? t('updates.readySub', { version: update.version }) : t('updates.availableSub', { current: update.current })}
            </span>
          </div>
          {update.status !== 'downloading' && <Button variant="ghost" size="sm" icon={X} aria-label={t('updates.later')} onClick={() => setHidden(update.version)} />}
        </div>

        {update.status === 'available' && update.notes && (
          <details className="update-notes">
            <summary className="small">{t('updates.notes')}</summary>
            <div className="small dim">{update.notes}</div>
          </details>
        )}
        {update.status === 'available' && update.portable && <p className="tiny faint">{t('updates.portableNote')}</p>}
        {update.status === 'downloading' && (
          <div className="col" style={{ gap: 6 }}>
            <Bar value={update.progress || 0} />
            <span className="tiny faint mono">{t('updates.downloading', { pct: Math.round((update.progress || 0) * 100) })}</span>
          </div>
        )}

        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          {update.status === 'available' && <>
            <Button size="sm" onClick={() => setHidden(update.version)}>{t('updates.later')}</Button>
            <Button size="sm" variant="primary" icon={update.portable ? ExternalLink : Download} onClick={a.download}>
              {update.portable ? t('updates.downloadPortable') : t('updates.download')}
            </Button>
          </>}
          {update.status === 'ready' && <Button size="sm" variant="primary" icon={RotateCw} onClick={a.install}>{t('updates.install')}</Button>}
        </div>
      </div>

      {a.confirm && (
        <Modal title={t('updates.install')} icon={AlertTriangle} onClose={() => a.setConfirm(false)}
          footer={<>
            <Button onClick={() => a.setConfirm(false)}>{t('cancel')}</Button>
            <Button variant="danger" icon={RotateCw} onClick={a.installAnyway}>{t('updates.install')}</Button>
          </>}>
          {t('updates.installUnsaved')}
        </Modal>
      )}
    </>
  );
}

// Settings: version, automatic check switch, manual check and result
export function UpdateSettings() {
  const { update, settings, updateSettings } = useApp();
  const { t } = useT();
  const a = useUpdateActions();
  const st = update?.status;
  const line = !update ? '' :
    st === 'unsupported' ? t('updates.dev') :
    st === 'checking' ? t('updates.checking') :
    st === 'latest' ? t('updates.upToDate', { version: update.current }) :
    st === 'available' ? t('updates.available', { version: update.version }) :
    st === 'downloading' ? t('updates.downloading', { pct: Math.round((update.progress || 0) * 100) }) :
    st === 'ready' ? t('updates.readySub', { version: update.version }) :
    st === 'error' ? t('updates.error', { message: update.error }) : t('updates.current', { version: update.current });

  return (
    <div className="field"><span className="label">{t('updates.title')}</span>
      <div className="col" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <span className="mono small">{t('updates.current', { version: update?.current || '' })}</span>
          <span className="spacer" />
          {st === 'available' && <Button size="sm" variant="primary" icon={update.portable ? ExternalLink : Download} onClick={a.download}>{update.portable ? t('updates.downloadPortable') : t('updates.download')}</Button>}
          {st === 'ready' && <Button size="sm" variant="primary" icon={RotateCw} onClick={a.install}>{t('updates.install')}</Button>}
          <Button size="sm" icon={RotateCw} disabled={st === 'checking' || st === 'downloading'} onClick={() => call('update:check')}>{t('updates.checkNow')}</Button>
        </div>
        {line && <span className={'small ' + (st === 'error' ? 'danger-text' : 'dim')}>{line}</span>}
        <div className="row" style={{ gap: 8 }}>
          <Toggle on={settings.checkUpdates !== false} label={t('updates.checkOnStart')} onChange={v => updateSettings({ checkUpdates: v })} />
          <span className="small">{t('updates.checkOnStart')}</span>
        </div>
      </div>
      {a.confirm && (
        <Modal title={t('updates.install')} icon={AlertTriangle} onClose={() => a.setConfirm(false)}
          footer={<>
            <Button onClick={() => a.setConfirm(false)}>{t('cancel')}</Button>
            <Button variant="danger" icon={RotateCw} onClick={a.installAnyway}>{t('updates.install')}</Button>
          </>}>
          {t('updates.installUnsaved')}
        </Modal>
      )}
    </div>
  );
}
