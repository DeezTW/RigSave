import { createContext, useContext } from 'react';
import es from './locales/es.js';
import en from './locales/en.js';
import pt from './locales/pt.js';
import fr from './locales/fr.js';
import de from './locales/de.js';
import it from './locales/it.js';
import pl from './locales/pl.js';

export const dictionaries = { es, en, pt, fr, de, it, pl };

// App languages: code, name in that language, locale for numbers and dates
export const LANGUAGES = [
  ['es', 'Español'], ['en', 'English'], ['pt', 'Português (Brasil)'], ['fr', 'Français'],
  ['de', 'Deutsch'], ['it', 'Italiano'], ['pl', 'Polski'],
];
const LOCALES = { es: 'es-MX', en: 'en-US', pt: 'pt-BR', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', pl: 'pl-PL' };
export const localeFor = lang => LOCALES[lang] || 'en-US';

export const I18nContext = createContext({ lang: 'es', t: k => k });

export function makeT(lang) {
  // missing keys fall back to English, then Spanish
  const chain = [dictionaries[lang], en, es].filter(Boolean);
  return (key, vars) => {
    const path = key.split('.');
    let v;
    for (const d of chain) { v = path.reduce((o, k) => (o == null ? o : o[k]), d); if (v !== undefined) break; }
    if (v === undefined) return key;
    if (typeof v === 'string' && vars) v = v.replace(/\{(\w+)\}/g, (m, n) => (vars[n] ?? m));
    return v;
  };
}

export const useT = () => useContext(I18nContext);
