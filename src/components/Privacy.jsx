// Privacy policy: what the app reads and writes, what it sends (nothing), and the optional AI note.
import { ShieldCheck } from 'lucide-react';
import { useT } from '../i18n.js';
import { Modal, Button } from './ui.jsx';

export function PrivacyText() {
  const { t } = useT();
  const sections = t('privacy.sections');
  return (
    <div className="privacy">
      <p className="dim">{t('privacy.intro')}</p>
      {Array.isArray(sections) && sections.map((s, i) => (
        <section key={i}>
          <h3>{s.title}</h3>
          {s.text && <p>{s.text}</p>}
          {s.items && <ul>{s.items.map((x, j) => <li key={j}>{x}</li>)}</ul>}
        </section>
      ))}
      <p className="tiny faint">{t('privacy.updated')}</p>
    </div>
  );
}

export default function PrivacyModal({ onClose, firstRun }) {
  const { t } = useT();
  return (
    <Modal title={t('privacy.title')} icon={ShieldCheck} width={640} onClose={onClose}
      footer={<Button variant="primary" onClick={onClose}>{firstRun ? t('privacy.accept') : t('close')}</Button>}>
      <PrivacyText />
    </Modal>
  );
}
