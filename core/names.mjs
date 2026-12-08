// Display names for internal tokens, using extracted game data when available.

const UPPER = new Set(['daf', 'man', 'ai', 'acc', 'ats', 'fle', 'scs', 'hd', 'dd', 'adr', 'lng', 'lpg', 'vnl', 'vnr', 'xf', 'xd', 'tgx', 'cf']);
const BRANDS = {
  mercedes: 'Mercedes-Benz', westernstar: 'Western Star', international: 'International', kenworth: 'Kenworth', peterbilt: 'Peterbilt',
  freightliner: 'Freightliner', mack: 'Mack', volvo: 'Volvo', scania: 'Scania', renault: 'Renault', iveco: 'Iveco', daf: 'DAF', man: 'MAN',
  ford: 'Ford', krone: 'Krone', schmitz: 'Schmitz Cargobull', kogel: 'Kögel', wielton: 'Wielton', tirsan: 'Tirsan', feldbinder: 'Feldbinder',
  schwarzmuller: 'Schwarzmüller', kassbohrer: 'Kässbohrer', scs: 'SCS', hyundai: 'Hyundai', great_dane: 'Great Dane', utility: 'Utility',
  wilson: 'Wilson', fontaine: 'Fontaine', jcb: 'JCB', bobcat: 'Bobcat', ram: 'RAM', toyota: 'Toyota', chevrolet: 'Chevrolet',
};

export function prettify(token) {
  if (!token) return '';
  return String(token)
    .replace(/^"|"$/g, '')
    .split(/[_.]/)
    .filter(Boolean)
    .map(w => (UPPER.has(w) ? w.toUpperCase() : /\d/.test(w) && w.length <= 4 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

// vnl2025 -> VNL 2025, f150_23 -> F150 (2023), bronco_24 -> Bronco (2024)
export function prettyModel(token) {
  const parts = String(token).split('_').filter(Boolean);
  let year = '';
  if (parts.length > 1 && /^\d{2}$/.test(parts[parts.length - 1])) year = ` (20${parts.pop()})`;
  const words = parts.map(p => {
    const m = /^([a-z]+)(\d{2,4})$/.exec(p);
    if (m && m[1].length <= 3) return (m[2].length === 4 ? m[1].toUpperCase() + ' ' + m[2] : m[1].toUpperCase() + m[2]);
    return prettify(p);
  });
  return words.join(' ') + year;
}

export class Names {
  constructor(gameData) {
    this.data = gameData || null;
  }

  city(token) {
    if (!token) return '';
    token = token.replace(/^city\./, '');
    return this.data?.cities?.[token]?.name || prettify(token);
  }

  cityCountry(token) {
    token = token?.replace(/^city\./, '');
    const c = this.data?.cities?.[token]?.country;
    return c ? this.data?.countries?.[c]?.name || prettify(c) : '';
  }

  country(token) {
    return this.data?.countries?.[token]?.name || prettify(token);
  }

  company(token) {
    if (!token) return '';
    return this.data?.companies?.[token]?.name || prettify(token);
  }

  cargo(token) {
    if (!token) return '';
    token = token.replace(/^cargo\./, '');
    return this.data?.cargoes?.[token]?.name || prettify(token);
  }

  viewpoint(token) {
    token = token?.replace(/^(bus_stop\.)?viewpoints\./, '');
    return this.data?.viewpoints?.[token]?.name || prettify(token);
  }

  // bus_stop.city.malmo / city.malmo / viewpoints.x
  busStop(id) {
    if (!id) return '';
    const s = id.replace(/^bus_stop\./, '');
    if (s.startsWith('viewpoints.')) return this.viewpoint(s);
    return this.city(s.replace(/^city\./, ''));
  }

  // trailer_def.scs.box.single_3.dryvan
  trailerDef(id) {
    if (!id) return '';
    const parts = id.replace(/^trailer_def\./, '').split('.');
    const body = parts[parts.length - 1];
    const chain = parts.find(p => /^(single|double|b_double|hct)/.test(p)) || '';
    const axles = /_(\d)$/.exec(chain)?.[1];
    const chainName = chain.startsWith('b_double') ? 'B-double' : chain.startsWith('double') ? 'Double' : chain.startsWith('hct') ? 'HCT' : '';
    const brand = parts[0] && parts[0] !== 'scs' ? (BRANDS[parts[0]] || prettify(parts[0])) + ' ' : '';
    return `${brand}${prettify(body)}${chainName ? ' · ' + chainName : ''}${axles ? ` · ${axles} ${axles === '1' ? 'eje' : 'ejes'}` : ''}`;
  }

  // scania_touring_23_129h4_450_2 -> Scania Touring · 12.9 m 4x2 · 450 CV
  busModel(id) {
    if (!id || id === '""') return '';
    const m = /^([a-z]+)_([a-z0-9]+?)_(\d{2})_(\d{3})([hd])(\d)_(\d{3})/.exec(id);
    if (!m) return prettify(id);
    const [, brand, model, , len, deck, axles, hp] = m;
    const modelName = { touring: 'Touring', lions: "Lion's Coach", 9700: '9700' }[model] || prettify(model);
    return `${BRANDS[brand] || prettify(brand)} ${modelName}${deck === 'd' ? ' DD' : ''} · ${(Number(len) / 10).toFixed(1)} m ${axles === '6' ? '6x2*4' : '4x2'} · ${hp} CV`;
  }

  // /def/vehicle/truck/volvo.vnl2025/data.sii
  vehicleFromPath(dataPath) {
    const m = /\/def\/vehicle\/([^/]+)\/([^/.]+)\.([^/]+)\//.exec(dataPath || '');
    if (!m) return { kind: 'unknown', brand: '', model: '', name: '' };
    const brand = BRANDS[m[2]] || prettify(m[2]);
    const model = prettyModel(m[3]);
    return { kind: m[1], brand, model, name: `${brand} ${model}`.trim() };
  }

  // company truck of quick jobs: daf_xf_euro6_6x2_a
  companyTruck(id) {
    if (!id) return '';
    const [brand, ...rest] = id.split('_');
    return `${BRANDS[brand] || prettify(brand)} ${prettify(rest.join('_'))}`.trim();
  }
}
