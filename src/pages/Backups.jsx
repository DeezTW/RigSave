import { useEffect, useState } from 'react';
import { History, RotateCcw, FolderOpen, ChevronRight, ChevronDown } from 'lucide-react';
import { useApp } from '../App.jsx';
import { useT } from '../i18n.js';
import { call, fmtDate } from '../api.js';
import { Button, Empty, Modal, Loading, PageHeader } from '../components/ui.jsx';

export default function Backups({ gameOpen }) {
  const { run, version, setState, env, lang, state } = useApp();
  const { t } = useT();
  const [list, setList] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [confirm, setConfirm] = useState(null);

  useEffect(() => { call('backups:list').then(l => setList([...l].sort((a, b) => b.created - a.created))); }, [version]);

  const restore = async b => {
    setConfirm(null);
    const s = await run(() => call('backups:restore', b.dir), t('restored')).catch(() => null);
    if (s) setState(s);
  };

  return (
    <div className="page">
      <PageHeader title={t('backupsTitle')} sub={t('backupsSub')}>
        <Button icon={FolderOpen} onClick={() => call('env:openFolder', env.backupRoot)}>{t('openBackups')}</Button>
      </PageHeader>

      <section className="panel">
        {!list && <Loading />}
        {list && !list.length && <Empty icon={History}>{t('noBackups')}</Empty>}
        {list && list.length > 0 && (
          <table className="table">
            <thead><tr><th className="shrink" /><th>{t('date')}</th><th>{t('age')}</th><th className="right">{t('changesCol')}</th><th className="shrink" /></tr></thead>
            <tbody>
              {list.map(b => [
                <tr key={b.id} className="clickable" onClick={() => setExpanded(e => (e === b.id ? null : b.id))}>
                  <td className="shrink faint">{expanded === b.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>
                  <td className="mono">{new Date(b.created).toLocaleString(lang)}</td>
                  <td className="dim">{fmtDate(b.created, lang)}</td>
                  <td className="right mono">{b.changes.length}</td>
                  <td className="shrink"><Button size="sm" icon={RotateCcw} disabled={gameOpen} onClick={e => { e.stopPropagation(); setConfirm(b); }}>{t('restore')}</Button></td>
                </tr>,
                expanded === b.id && (
                  <tr key={b.id + 'x'}>
                    <td />
                    <td colSpan={4}>
                      {b.changes.length ? b.changes.map((c, i) => <div key={i} className="small dim" style={{ padding: '2px 0' }}>{c.message}</div>) : <span className="faint small">—</span>}
                    </td>
                  </tr>
                ),
              ])}
            </tbody>
          </table>
        )}
      </section>
      <p className="tiny faint mono">{env.backupRoot}</p>

      {confirm && (
        <Modal title={t('restore')} icon={History} onClose={() => setConfirm(null)}
          footer={<><Button onClick={() => setConfirm(null)}>{t('cancel')}</Button><Button variant="primary" icon={RotateCcw} onClick={() => restore(confirm)}>{t('restore')}</Button></>}>
          <p>{t('restoreConfirm')}</p>
          <p className="small dim" style={{ marginTop: 8 }}>{new Date(confirm.created).toLocaleString(lang)} · {state.info?.name}</p>
        </Modal>
      )}
    </div>
  );
}
