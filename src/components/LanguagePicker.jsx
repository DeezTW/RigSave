// First start: choose the interface language (saved in settings, kept across updates).
import { useState } from 'react';
import { Languages, Check } from 'lucide-react';
import { LANGUAGES, makeT } from '../i18n.js';
import { Modal, Button } from './ui.jsx';

export default function LanguagePicker({ initial, onChoose }) {
  const [lang, setLang] = useState(initial || 'en');
  const t = makeT(lang);
  return (
    <Modal title={t('firstRun.title')} icon={Languages} width={520}
      footer={<Button variant="primary" icon={Check} onClick={() => onChoose(lang)}>{t('firstRun.continue')}</Button>}>
      <div className="col" style={{ gap: 12 }}>
        <p className="small dim">{t('firstRun.sub')}</p>
        <div className="lang-grid" role="radiogroup" aria-label={t('language')}>
          {LANGUAGES.map(([code, name]) => (
            <button key={code} role="radio" aria-checked={lang === code} className={'lang-option' + (lang === code ? ' selected' : '')}
              onClick={() => setLang(code)} onDoubleClick={() => onChoose(code)}>
              <span className="lang-code">{code.toUpperCase()}</span>
              <span className="grow">{name}</span>
              {lang === code && <Check size={15} />}
            </button>
          ))}
        </div>
        <p className="tiny faint">{t('firstRun.note')}</p>
      </div>
    </Modal>
  );
}
