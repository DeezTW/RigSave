import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Check, X, Bomb, Cylinder, Flame, Skull, FlaskConical, ChevronDown, CheckCircle2, AlertCircle, Info } from 'lucide-react';
import { useT } from '../i18n.js';
import brandIcon from '../assets/logo/icon.png';

export function Button({ variant, size, icon: Icon, children, className = '', block, ...props }) {
  const cls = ['btn', variant, size, block ? 'block' : '', !children && Icon ? 'icon' : '', className].filter(Boolean).join(' ');
  return (
    <button className={cls} {...props}>
      {Icon && <Icon size={size === 'sm' ? 14 : 16} />}
      {children}
    </button>
  );
}

export function Panel({ title, actions, children, footer, flush, className = '', ...props }) {
  return (
    <section className={'panel ' + className} {...props}>
      {(title || actions) && <div className="panel-head"><h2>{title}</h2>{actions}</div>}
      <div className={'panel-body' + (flush ? ' flush' : '')}>{children}</div>
      {footer && <div className="panel-foot">{footer}</div>}
    </section>
  );
}

export function Kpi({ label, value, sub, children, onClick }) {
  return (
    <div className={'panel kpi' + (onClick ? ' clickable' : '')} onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined}>
      <span className="label">{label}</span>
      <span className="kpi-value">{value}</span>
      {sub && <span className="kpi-sub">{sub}</span>}
      {children}
    </div>
  );
}

export function IconTile({ icon: Icon, accent }) {
  return <div className={'icon-tile' + (accent ? ' accent' : '')}><Icon size={16} /></div>;
}

export function Badge({ tone = '', icon: Icon, children, title, dot }) {
  return <span className={'badge ' + tone} title={title}>{dot && <span className="dot" />}{Icon && <Icon size={11} />}{children}</span>;
}

export function Segmented({ value, onChange, options, accent }) {
  return (
    <div className={'segmented' + (accent ? ' accent' : '')} role="tablist">
      {options.map(o => (
        <button key={String(o.value)} role="tab" aria-selected={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)} title={o.title}>
          {o.icon && <o.icon size={14} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const toneFor = v => (v >= 0.95 ? 'ok' : v >= 0.7 ? 'warn' : 'danger');

export function Bar({ value, tone = '', large }) {
  return <div className={`bar ${tone} ${large ? 'lg' : ''}`}><div style={{ width: `${Math.max(0, Math.min(1, value || 0)) * 100}%` }} /></div>;
}

export function Meter({ value, tone }) {
  const v = Math.max(0, Math.min(1, value || 0));
  return <div className="meter"><Bar value={v} tone={tone || toneFor(v)} /><span>{Math.round(v * 100)}%</span></div>;
}

export function Toggle({ on, onChange, label }) {
  return <button className={'toggle' + (on ? ' on' : '')} aria-pressed={on} aria-label={label} onClick={() => onChange(!on)} />;
}

export function CheckBox({ on, onChange, label }) {
  return (
    <button className={'check' + (on ? ' on' : '')} aria-pressed={on} aria-label={label} onClick={onChange ? e => { e.stopPropagation(); onChange(!on); } : undefined}>
      {on && <Check size={12} strokeWidth={3.2} />}
    </button>
  );
}

export function Ranks({ value, max, onChange, label }) {
  const [hover, setHover] = useState(null);
  return (
    <div className="ranks" onMouseLeave={() => setHover(null)} role="group" aria-label={label}>
      {Array.from({ length: max }, (_, i) => {
        const n = i + 1;
        const on = n <= value;
        const preview = hover !== null && n <= hover && !on;
        return (
          <button key={n} aria-label={`${n}/${max}`}
            className={'rank' + (on && (hover === null || n <= hover) ? ' on' : '') + (preview ? ' preview' : '')}
            onMouseEnter={() => setHover(n)} onClick={() => onChange(value === n ? n - 1 : n)}>
            {n}
          </button>
        );
      })}
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder, autoFocus, className = '' }) {
  const t = useT().t;
  return (
    <div className={'input-wrap ' + className}>
      <Search size={14} />
      <input className="input" value={value} autoFocus={autoFocus} onChange={e => onChange(e.target.value)} placeholder={placeholder || t('search')} />
    </div>
  );
}

export const norm = s => (s || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function PickList({ items, getKey, getText, renderItem, selected, onSelect, placeholder, height = 320, limit = 300, autoFocus, empty }) {
  const t = useT().t;
  const [q, setQ] = useState('');
  const filtered = useMemo(() => {
    const nq = norm(q).trim();
    if (!nq) return items;
    const words = nq.split(/\s+/);
    return items.filter(it => { const s = norm(getText(it)); return words.every(w => s.includes(w)); });
  }, [items, q]);

  return (
    <div className="col" style={{ gap: 8 }}>
      <SearchInput value={q} onChange={setQ} placeholder={placeholder} autoFocus={autoFocus} />
      <div className="list scroll" style={{ maxHeight: height }}>
        {filtered.slice(0, limit).map(it => {
          const key = getKey(it);
          return (
            <div key={key} className={'list-item' + (selected === key ? ' selected' : '')} onClick={() => onSelect(it)}>
              {renderItem(it, selected === key)}
            </div>
          );
        })}
        {!filtered.length && <div className="empty small">{empty || t('noOptions')}</div>}
        {filtered.length > limit && <div className="list-item static faint small">+{filtered.length - limit}…</div>}
      </div>
    </div>
  );
}

// Floating panel attached to a field
export function Popover({ open, onClose, children, width = 420, align = 'left' }) {
  const ref = useRef();
  useEffect(() => {
    if (!open) return;
    const h = e => { if (ref.current && !ref.current.contains(e.target) && !e.target.closest?.('[data-popover-anchor]')) onClose(); };
    const k = e => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', h);
    window.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); window.removeEventListener('keydown', k); };
  }, [open, onClose]);
  if (!open) return null;
  return <div ref={ref} className={'popover ' + align} style={{ width }}>{children}</div>;
}

// Main action plus a chevron that lists related actions ({ icon, label, sub, onClick })
export function SplitButton({ variant = 'primary', size = 'sm', icon, children, onClick, options, menuLabel, width = 280 }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="split-btn">
      <Button variant={variant} size={size} icon={icon} onClick={onClick}>{children}</Button>
      <Button data-popover-anchor variant={variant} size={size} icon={ChevronDown} aria-label={menuLabel} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)} />
      <Popover open={open} onClose={() => setOpen(false)} align="right" width={width}>
        <div className="menu" role="menu">
          {options.map(o => (
            <button key={o.label} role="menuitem" className="menu-item" onClick={() => { setOpen(false); o.onClick(); }}>
              {o.icon && <o.icon size={15} />}
              <span className="col" style={{ gap: 1 }}><span>{o.label}</span>{o.sub && <span className="tiny faint">{o.sub}</span>}</span>
            </button>
          ))}
        </div>
      </Popover>
    </div>
  );
}

// Select-like field that opens a searchable list
export function Combo({ label, icon: Icon, value, sub, placeholder, disabled, open, onToggle, onClose, children, align, width }) {
  return (
    <div className="field">
      {label && <span className="label">{label}</span>}
      <div className="combo-wrap">
        <button data-popover-anchor className="combo" disabled={disabled} onClick={onToggle} aria-expanded={open}>
          {Icon && <Icon size={16} className="faint" />}
          <span className="c-main">
            {value ? <><div className="c-title ellipsis">{value}</div>{sub && <div className="c-sub ellipsis">{sub}</div>}</> : <span className="c-ph">{placeholder}</span>}
          </span>
          <ChevronDown size={15} />
        </button>
        <Popover open={open} onClose={onClose} align={align} width={width}>{children}</Popover>
      </div>
    </div>
  );
}

export function Modal({ title, icon: Icon, children, footer, onClose, width }) {
  useEffect(() => {
    const k = e => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={e => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" style={width ? { width } : undefined} role="dialog" aria-modal="true">
        <div className="modal-head">
          {Icon && <IconTile icon={Icon} accent />}
          <h2 className="grow">{title}</h2>
          {onClose && <Button variant="ghost" size="sm" icon={X} onClick={onClose} aria-label="close" />}
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Toasts({ toasts }) {
  const icons = { success: CheckCircle2, error: AlertCircle, info: Info };
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map(t => {
        const I = icons[t.type] || Info;
        return <div key={t.id} className={'toast ' + t.type}><I size={16} />{t.message}</div>;
      })}
    </div>
  );
}

export function NumberField({ value, onCommit, min, max, step = 1, width = 110, suffix, label, disabled }) {
  const [v, setV] = useState(String(value ?? ''));
  const ref = useRef();
  useEffect(() => { if (document.activeElement !== ref.current) setV(String(value ?? '')); }, [value]);
  const commit = () => {
    const n = Number(String(v).replace(/[^\d.-]/g, ''));
    if (!Number.isFinite(n) || v === '') return setV(String(value ?? ''));
    const c = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, n));
    setV(String(c));
    if (c !== value) onCommit(c);
  };
  return (
    <div className="row" style={{ gap: 6 }}>
      <input ref={ref} className="input num" style={{ width }} value={v} step={step} aria-label={label} disabled={disabled}
        onChange={e => setV(e.target.value)} onBlur={commit} onKeyDown={e => e.key === 'Enter' && e.target.blur()} />
      {suffix && <span className="dim small">{suffix}</span>}
    </div>
  );
}

export function Empty({ icon: Icon, children }) {
  return <div className="empty">{Icon && <Icon size={30} strokeWidth={1.5} />}<div>{children}</div></div>;
}

export function Callout({ tone = '', icon: Icon = Info, children }) {
  return <div className={'callout ' + tone}><Icon size={16} /><div className="grow">{children}</div></div>;
}

export function Loading() {
  return <div className="loading"><div className="spinner" /></div>;
}

export function PageHeader({ title, sub, photo, children }) {
  return (
    <div className="page-head">
      {photo && <div className="ph-photo"><img src={photo} alt="" draggable="false" /></div>}
      <div className="ph-text">
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="ph-actions">{children}</div>}
    </div>
  );
}

// App icon: the RigSave emblem on its dark tile
export function BrandMark({ size = 22 }) {
  return <img className="brand-mark" src={brandIcon} width={size} height={size} alt="" draggable="false" />;
}

const EU_CODES = {
  germany: 'D', france: 'F', italy: 'I', spain: 'E', portugal: 'P', austria: 'A', switzerland: 'CH', belgium: 'B',
  netherlands: 'NL', luxembourg: 'L', poland: 'PL', czech: 'CZ', slovakia: 'SK', hungary: 'H', denmark: 'DK',
  sweden: 'S', norway: 'N', finland: 'FIN', uk: 'GB', estonia: 'EST', latvia: 'LV', lithuania: 'LT', russia: 'RUS',
  romania: 'RO', bulgaria: 'BG', turkey: 'TR', greece: 'GR', serbia: 'SRB', croatia: 'HR', slovenia: 'SLO',
  bosnia: 'BIH', montenegro: 'MNE', albania: 'AL', macedonia: 'MK', kosovo: 'RKS', ireland: 'IRL', iceland: 'IS',
};

export function Plate({ text, region, game }) {
  if (!text) return null;
  if (game === 'ats') {
    return <span className="plate us"><span className="state">{(region || 'USA').replace(/_/g, ' ').toUpperCase()}</span><span className="num">{text}</span></span>;
  }
  const code = EU_CODES[(region || '').toLowerCase()] || (region ? region.slice(0, 2).toUpperCase() : 'EU');
  return <span className="plate"><span className="eu">{code}</span><span className="num">{text}</span></span>;
}

// ADR hazard placards (classes 1, 2, 3, 4, 6, 8)
const ADR_STYLE = [
  { bg: '#ff7a00', ink: '#111', Sym: Bomb, n: '1' },
  { bg: '#00924a', ink: '#fff', Sym: Cylinder, n: '2' },
  { bg: '#d8261c', ink: '#111', Sym: Flame, n: '3' },
  { bg: 'repeating-linear-gradient(45deg, #fff 0 4px, #d8261c 4px 8px)', ink: '#111', Sym: Flame, n: '4' },
  { bg: '#fff', ink: '#111', Sym: Skull, n: '6' },
  { bg: 'linear-gradient(135deg, #fff 50%, #111 50%)', ink: '#111', Sym: FlaskConical, n: '8', nInk: '#fff' },
];
export function AdrPlacard({ index, on }) {
  const s = ADR_STYLE[index];
  return (
    <span className={'adr' + (on ? '' : ' off')} aria-hidden="true">
      <span className="diamond" style={{ background: s.bg }} />
      <span className="sym"><s.Sym color={s.ink} strokeWidth={2.6} /></span>
      <span className="cls" style={{ color: s.nInk || s.ink }}>{s.n}</span>
    </span>
  );
}

/* Vehicle schematic: each wear part is painted by its condition */
const partFill = w => (w == null ? 'var(--panel-2)' : w < 0.05 ? 'var(--ok)' : w < 0.3 ? 'var(--warn)' : 'var(--danger)');

export function VehicleSchematic({ type, wear = {}, fuel, labels = {}, viewBox = '0 0 320 118', children }) {
  const w = k => {
    const p = wear[k];
    return p ? Math.min(1, p.fixable + p.unfixable) : null;
  };
  const body = wear.cabin ? 'cabin' : 'body';
  const P = ({ k, as: El = 'rect', ...rest }) => {
    const v = w(k);
    return (
      <El className="part" fill={partFill(v)} fillOpacity={v == null ? 1 : 0.55} {...rest}>
        <title>{(labels[k] || k) + (v == null ? '' : ` · ${Math.round((1 - v) * 100)}%`)}</title>
      </El>
    );
  };
  const Wheel = ({ cx, cy = 96, r = 16 }) => (
    <g>
      <P k="wheels" as="circle" cx={cx} cy={cy} r={r} />
      <circle cx={cx} cy={cy} r={r * 0.38} fill="var(--panel)" stroke="var(--text-3)" strokeWidth="1.2" />
    </g>
  );
  const Tank = ({ x, y, wd = 40, h = 14 }) => fuel == null ? null : (
    <g>
      <rect x={x} y={y} width={wd} height={h} rx={h / 2} fill="var(--panel)" stroke="var(--text-3)" strokeWidth="1.2" />
      <rect x={x + 2} y={y + 2} width={Math.max(0, (wd - 4) * fuel)} height={h - 4} rx={(h - 4) / 2} fill="var(--accent)" />
      <title>{(labels.fuel || 'fuel') + ` · ${Math.round(fuel * 100)}%`}</title>
    </g>
  );

  return (
    <svg className="schematic" viewBox={viewBox} role="img" aria-label={type} style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}>
      <line className="ground" x1="0" y1="114" x2="320" y2="114" />
      {type === 'truck' && (
        <>
          <P k="chassis" x="22" y="80" width="272" height="9" rx="2" />
          <rect x="48" y="72" width="50" height="8" rx="2" fill="var(--panel-2)" stroke="var(--text-3)" strokeWidth="1" />
          <P k={body} as="path" d="M204 80 V26 Q204 17 213 17 H260 Q275 17 280 30 L293 64 V80 Z" />
          <path className="glass" d="M248 25 H262 Q271 25 274 33 L282 54 H248 Z" />
          <line className="outline" x1="242" y1="25" x2="242" y2="78" />
          <line className="outline" x1="199" y1="12" x2="199" y2="70" strokeWidth="3" />
          <P k="engine" x="248" y="60" width="40" height="17" rx="2" />
          <P k="transmission" x="196" y="71" width="44" height="9" rx="2" />
          <Tank x={142} y={72} />
          <Wheel cx={266} /><Wheel cx={74} /><Wheel cx={112} />
        </>
      )}
      {type === 'trailer' && (
        <>
          <P k={wear.body ? 'body' : body} x="14" y="12" width="276" height="64" rx="3" />
          <g className="outline" opacity="0.5">{[60, 106, 152, 198, 244].map(x => <line key={x} x1={x} y1="16" x2={x} y2="72" />)}</g>
          <P k="chassis" x="22" y="76" width="268" height="8" rx="2" />
          <line className="outline" x1="236" y1="84" x2="236" y2="108" strokeWidth="3" />
          <Wheel cx={48} cy={98} r={15} /><Wheel cx={84} cy={98} r={15} /><Wheel cx={120} cy={98} r={15} />
        </>
      )}
      {type === 'bus' && (
        <>
          <P k={body} as="path" d="M10 88 V23 Q10 13 20 13 H288 Q304 13 307 30 L310 88 Z" />
          {[44, 78, 112, 146, 180, 214, 248].map(x => <rect key={x} className="glass" x={x} y="22" width="28" height="26" rx="2" />)}
          <path className="glass" d="M282 22 H292 Q300 22 302 32 L304 56 H282 Z" />
          <line className="outline" x1="276" y1="56" x2="276" y2="86" />
          <P k="engine" x="14" y="60" width="38" height="24" rx="2" />
          <P k="transmission" x="54" y="76" width="32" height="10" rx="2" />
          <P k="chassis" x="12" y="88" width="298" height="6" rx="2" />
          <Tank x={196} y={70} wd={34} h={12} />
          <Wheel cx={78} cy={100} r={15} /><Wheel cx={112} cy={100} r={15} /><Wheel cx={258} cy={100} r={15} />
        </>
      )}
      {type === 'car' && (
        <>
          <P k={body} as="path" d="M22 84 V60 Q22 51 31 49 L74 46 L104 24 Q110 19 118 19 H192 Q202 19 208 27 L226 48 L276 52 Q292 54 294 68 V84 Z" />
          <path className="glass" d="M110 28 H152 V46 H86 Z" />
          <path className="glass" d="M158 28 H196 L213 46 H158 Z" />
          <P k="engine" x="236" y="58" width="48" height="17" rx="3" />
          <P k="transmission" x="152" y="74" width="40" height="9" rx="2" />
          <P k="chassis" x="26" y="84" width="264" height="6" rx="2" />
          <Tank x={92} y={72} wd={34} h={12} />
          <Wheel cx={72} cy={94} r={17} /><Wheel cx={240} cy={94} r={17} />
        </>
      )}
      {children}
    </svg>
  );
}
