// Interactive map of the game world drawn from the installed game's road network.
// Whole-map views use a pre-rendered bitmap; close views draw the roads as vectors.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Plus, Minus, Maximize2, AlertTriangle, X } from 'lucide-react';
import { call } from '../api.js';
import { useT } from '../i18n.js';

const CELL = 4000;        // spatial bucket size, metres
const NONE = [], NO_STATE = {};
const OVERVIEW_W = 3072;  // overview bitmap width, px

// --- data loading (cached per game) ---------------------------------------------------------------

let cache = { key: null, promise: null };
export function useMapData(game) {
  const [data, setData] = useState(cache.key === game && cache.value ? cache.value : null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (cache.key === game && cache.value) { setData(cache.value); return; }
    const off = window.api.onProgress?.(p => { if (p.stage === 'map') setProgress(p.progress); });
    if (cache.key !== game || !cache.promise) {
      cache = { key: game, promise: call('map:data').then(d => (cache.value = prepare(d))) };
      cache.promise.catch(() => { cache = { key: null, promise: null }; });
    }
    let alive = true;
    cache.promise.then(d => alive && setData(d)).catch(e => alive && setError(e));
    return () => { alive = false; off?.(); };
  }, [game]);
  return { data, progress, error };
}

function prepare(d) {
  // edge buckets for culling
  const { coords, offsets, cls } = d;
  const n = cls.length;
  const buckets = new Map();
  for (let e = 0; e < n; e++) {
    const p = offsets[e];
    const k = Math.floor(coords[2 * p] / CELL) + ',' + Math.floor(coords[2 * p + 1] / CELL);
    let b = buckets.get(k);
    if (!b) buckets.set(k, (b = []));
    b.push(e);
  }
  const cityByToken = new Map(d.cities.map(c => [c.token, c]));
  const ferries = [];
  for (let e = 0; e < n; e++) if (cls[e] === 3) ferries.push(e);
  return { ...d, buckets, cityByToken, ferries };
}

// --- colours from the current theme ---------------------------------------------------------------

function palette() {
  const cs = getComputedStyle(document.documentElement);
  const v = n => cs.getPropertyValue(n).trim();
  const light = document.documentElement.dataset.theme === 'light';
  return {
    light,
    bg: light ? '#e8eaee' : '#0f1013',
    area: light ? 'rgba(120,130,150,0.16)' : 'rgba(150,160,180,0.07)',
    road: light ? '#b4b9c3' : '#383b44',
    prefab: light ? '#bfc3cc' : '#33363e',
    motorway: light ? '#d7a04a' : '#8a6a36',
    ferry: light ? 'rgba(70,120,190,0.55)' : 'rgba(90,140,210,0.45)',
    accent: v('--accent') || '#3b78e0',
    text: v('--text') || '#e8e8eb',
    text2: v('--text-2') || '#a3a5ad',
    text3: v('--text-3') || '#6f727b',
    halo: light ? 'rgba(232,234,238,0.92)' : 'rgba(15,16,19,0.9)',
    casing: light ? '#ffffff' : '#0b0c0e',
  };
}

function strokeEdges(ctx, d, edges, toX, toY) {
  const { coords, offsets } = d;
  for (const e of edges) {
    const a = offsets[e], b = offsets[e + 1];
    ctx.moveTo(toX(coords[2 * a]), toY(coords[2 * a + 1]));
    for (let p = a + 1; p < b; p++) ctx.lineTo(toX(coords[2 * p]), toY(coords[2 * p + 1]));
  }
}

function buildOverview(d, pal) {
  const { minX, minZ, maxX, maxZ } = d.bounds;
  const s = OVERVIEW_W / (maxX - minX);
  const w = OVERVIEW_W, h = Math.ceil((maxZ - minZ) * s);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const toX = x => (x - minX) * s, toY = z => (z - minZ) * s;
  const all = [...Array(d.cls.length).keys()];
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const [k, color, width] of [[1, pal.road, 1.1], [2, pal.prefab, 1], [0, pal.motorway, 1.8]]) {
    ctx.beginPath();
    strokeEdges(ctx, d, all.filter(e => d.cls[e] === k), toX, toY);
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
  }
  return { canvas: c, s, minX, minZ };
}

// --- component ------------------------------------------------------------------------------------

/**
 * props:
 *  data         map data from useMapData
 *  cityState    token -> 'available' | 'target' | 'selected' | undefined (muted)
 *  markers      [{ x, z, kind: 'origin'|'stop'|'dest'|'viewpoint', label, title }]
 *  points       clickable extra points [{ id, x, z, kind: 'viewpoint', title, state }]
 *  route        [Float32Array] legs, flat x,z
 *  onCityClick  (city, { x, y }) => void      (only cities with a state are clickable)
 *  onPointClick (point, { x, y }) => void
 *  fitKey       when it changes the view fits the route / markers
 */
export default function GameMap({ data, cityState = NO_STATE, markers = NONE, points = NONE, route = NONE, onCityClick, onPointClick, fitKey, children, height = '100%' }) {
  const wrap = useRef(), canvasRef = useRef();
  const view = useRef(null);          // { cx, cz, s }
  const size = useRef({ w: 0, h: 0 });
  const overview = useRef(null);
  const frame = useRef(0);
  const drag = useRef(null);
  const [hover, setHover] = useState(null);
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  const props = useRef({});
  props.current = { cityState, markers, points, route, hover };

  // theme changes rebuild the overview
  useEffect(() => {
    const mo = new MutationObserver(() => setTheme(document.documentElement.dataset.theme));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-game'] });
    return () => mo.disconnect();
  }, []);
  const pal = useMemo(() => palette(), [theme, data]);
  useEffect(() => { overview.current = data ? buildOverview(data, pal) : null; redraw(); }, [data, pal]);

  const fit = (bounds, pad = 70) => {
    const { w, h } = size.current;
    if (!w || !h || !bounds) return;
    const bw = Math.max(bounds.maxX - bounds.minX, 2000), bh = Math.max(bounds.maxZ - bounds.minZ, 2000);
    const s = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh);
    view.current = { cx: (bounds.minX + bounds.maxX) / 2, cz: (bounds.minZ + bounds.maxZ) / 2, s: clampScale(s) };
    redraw();
  };
  const minScale = () => {
    if (!data) return 0.0001;
    const { w, h } = size.current, b = data.bounds;
    return Math.min(w / (b.maxX - b.minX), h / (b.maxZ - b.minZ)) * 0.7;
  };
  const clampScale = s => Math.max(minScale(), Math.min(1.5, s));

  const contentBounds = () => {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    const add = (x, z) => { if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z; };
    for (const leg of props.current.route) for (let i = 0; i < leg.length; i += 2) add(leg[i], leg[i + 1]);
    for (const m of props.current.markers) add(m.x, m.z);
    return minX === Infinity ? null : { minX, minZ, maxX, maxZ };
  };
  // Fit the route / markers; a single point is only brought into view, without zooming in
  const fitContent = (whole = false) => {
    const b = contentBounds();
    if (!b) { if (whole || !view.current) fit(data?.bounds); return; }
    if (b.maxX - b.minX > 1 || b.maxZ - b.minZ > 1) return fit(b);
    if (whole || !view.current) return fit(data?.bounds);
    const { w, h } = size.current, v = view.current;
    const sx = (b.minX - v.cx) * v.s + w / 2, sy = (b.minZ - v.cz) * v.s + h / 2;
    if (sx < 60 || sy < 60 || sx > w - 60 || sy > h - 60) { view.current = { ...v, cx: b.minX, cz: b.minZ }; redraw(); }
  };

  // size
  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => {
      const r = wrap.current.getBoundingClientRect();
      const first = !size.current.w;
      size.current = { w: r.width, h: r.height };
      const dpr = window.devicePixelRatio || 1;
      canvasRef.current.width = Math.round(r.width * dpr);
      canvasRef.current.height = Math.round(r.height * dpr);
      if (first || !view.current) fitContent();
      else redraw();
    });
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, [data]);

  useEffect(() => { if (data) fitContent(); }, [fitKey, data, route]);
  useEffect(() => { redraw(); }, [cityState, markers, points, route, hover]);

  function redraw() {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(draw);
  }

  function draw() {
    const cv = canvasRef.current;
    if (!cv || !data || !view.current) return;
    const ctx = cv.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const { w, h } = size.current;
    const { cx, cz, s } = view.current;
    const toX = x => (x - cx) * s + w / 2, toY = z => (z - cz) * s + h / 2;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    const ov = overview.current;
    if (ov && s <= ov.s * 1.25) {
      const k = s / ov.s;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(ov.canvas, toX(ov.minX), toY(ov.minZ), ov.canvas.width * k, ov.canvas.height * k);
    } else {
      // visible buckets
      const x0 = cx - w / 2 / s, x1 = cx + w / 2 / s, z0 = cz - h / 2 / s, z1 = cz + h / 2 / s;
      const groups = [[], [], [], []];
      for (let i = Math.floor(x0 / CELL) - 1; i <= Math.floor(x1 / CELL); i++)
        for (let j = Math.floor(z0 / CELL) - 1; j <= Math.floor(z1 / CELL); j++)
          for (const e of data.buckets.get(i + ',' + j) || []) groups[data.cls[e]].push(e);
      // map areas
      const { areaCoords: ac, areaOffsets: ao } = data;
      if (s > 0.08) {
        ctx.beginPath();
        for (let a = 0; a + 1 < ao.length; a++) {
          const p0 = ao[a], p1 = ao[a + 1];
          const fx = ac[2 * p0], fz = ac[2 * p0 + 1];
          if (fx < x0 - 3000 || fx > x1 + 3000 || fz < z0 - 3000 || fz > z1 + 3000) continue;
          ctx.moveTo(toX(fx), toY(fz));
          for (let p = p0 + 1; p < p1; p++) ctx.lineTo(toX(ac[2 * p]), toY(ac[2 * p + 1]));
          ctx.closePath();
        }
        ctx.fillStyle = pal.area; ctx.fill();
      }
      const zoomW = Math.min(2.4, Math.max(1, s * 6));
      for (const [k, color, width] of [[1, pal.road, 1.4], [2, pal.prefab, 1.3], [0, pal.motorway, 2.4]]) {
        ctx.beginPath();
        strokeEdges(ctx, data, groups[k], toX, toY);
        ctx.strokeStyle = color; ctx.lineWidth = width * zoomW; ctx.stroke();
      }
      ctx.beginPath(); strokeEdges(ctx, data, groups[3], toX, toY);
      ctx.setLineDash([6, 6]); ctx.strokeStyle = pal.ferry; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
    }
    if (ov && s <= ov.s * 1.25) {
      // ferry lines are not in the bitmap
      ctx.beginPath();
      strokeEdges(ctx, data, data.ferries, toX, toY);
      ctx.setLineDash([4, 5]); ctx.strokeStyle = pal.ferry; ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
    }

    const { cityState, markers, points, route, hover } = props.current;

    // route: casing + line, like the in-game navigation
    if (route.length) {
      const path = new Path2D();
      for (const leg of route) {
        if (leg.length < 4) continue;
        path.moveTo(toX(leg[0]), toY(leg[1]));
        for (let i = 2; i < leg.length; i += 2) path.lineTo(toX(leg[i]), toY(leg[i + 1]));
      }
      ctx.strokeStyle = pal.casing; ctx.globalAlpha = 0.85; ctx.lineWidth = 9; ctx.stroke(path);
      ctx.globalAlpha = 1; ctx.strokeStyle = pal.accent; ctx.lineWidth = 5; ctx.stroke(path);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.2; ctx.stroke(path);
    }

    // cities
    const labels = [];
    const placed = [];
    const fits = (x, y, tw) => {
      const box = [x - 2, y - 8, x + tw + 2, y + 8];
      for (const b of placed) if (box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]) return false;
      placed.push(box); return true;
    };
    const showMuted = s > minScale() * 2.2;
    for (const c of data.cities) {
      const st = cityState[c.token];
      const x = toX(c.x), y = toY(c.z);
      if (x < -50 || y < -20 || x > w + 50 || y > h + 20) continue;
      const hov = hover?.type === 'city' && hover.item.token === c.token;
      if (st === 'available' || st === 'target' || st === 'selected') {
        ctx.beginPath(); ctx.arc(x, y, hov ? 5.5 : 4, 0, Math.PI * 2);
        ctx.fillStyle = st === 'target' ? pal.accent : pal.text2;
        ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = pal.bg; ctx.stroke();
        labels.push({ c, x, y, pri: hov ? 0 : st === 'target' ? 2 : 3, color: hov ? pal.text : pal.text2, weight: 600 });
      } else {
        ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = pal.text3; ctx.globalAlpha = 0.7; ctx.fill(); ctx.globalAlpha = 1;
        if (showMuted) labels.push({ c, x, y, pri: 5, color: pal.text3, weight: 500 });
      }
    }

    // extra points (viewpoints)
    for (const p of points) {
      const x = toX(p.x), y = toY(p.z);
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
      const hov = hover?.type === 'point' && hover.item.id === p.id;
      const r = hov ? 6.5 : 5;
      ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
      ctx.fillStyle = p.state === 'selected' ? pal.accent : pal.text2; ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = pal.bg; ctx.stroke();
      if (hov) labels.push({ c: { name: p.title }, x, y, pri: 0, color: pal.text, weight: 600 });
    }

    // markers reserve their label space first
    const markerLabels = [];
    for (const m of markers) {
      const x = toX(m.x), y = toY(m.z);
      markerLabels.push({ m, x, y });
    }

    ctx.textBaseline = 'middle';
    const drawLabel = (text, x, y, color, weight, size = 12) => {
      ctx.font = `${weight} ${size}px Barlow, 'Segoe UI', sans-serif`;
      const tw = ctx.measureText(text).width;
      if (!fits(x, y, tw)) return;
      ctx.lineWidth = 3.5; ctx.strokeStyle = pal.halo; ctx.strokeText(text, x, y);
      ctx.fillStyle = color; ctx.fillText(text, x, y);
    };

    // markers
    for (const { m, x, y } of markerLabels) {
      const r = m.kind === 'stop' ? 9 : 10;
      ctx.beginPath(); ctx.arc(x, y, r + 2, 0, Math.PI * 2); ctx.fillStyle = pal.casing; ctx.fill();
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      if (m.kind === 'stop') {
        ctx.fillStyle = pal.light ? '#ffffff' : '#1c1d22'; ctx.fill();
        ctx.lineWidth = 2.5; ctx.strokeStyle = pal.accent; ctx.stroke();
        ctx.fillStyle = pal.text; ctx.font = `700 11px 'Barlow Condensed', Barlow, sans-serif`; ctx.textAlign = 'center';
        ctx.fillText(m.label ?? '', x, y + 0.5); ctx.textAlign = 'left';
      } else {
        ctx.fillStyle = pal.accent; ctx.fill();
        ctx.beginPath();
        if (m.kind === 'dest') { ctx.rect(x - 3.5, y - 3.5, 7, 7); } else { ctx.arc(x, y, 3.5, 0, Math.PI * 2); }
        ctx.fillStyle = '#ffffff'; ctx.fill();
      }
      placed.push([x - r - 2, y - r - 2, x + r + 2, y + r + 2]);
    }
    for (const { m, x, y } of markerLabels) if (m.title) drawLabel(m.title, x + 15, y, pal.text, 700, 13);

    labels.sort((a, b) => a.pri - b.pri);
    for (const l of labels) drawLabel(l.c.name, l.x + 8, l.y, l.color, l.weight);
  }

  // --- interaction ---

  const hitTest = (mx, my) => {
    if (!data || !view.current) return null;
    const { cx, cz, s } = view.current;
    const { w, h } = size.current;
    const toX = x => (x - cx) * s + w / 2, toY = z => (z - cz) * s + h / 2;
    let best = null, bd = 12 * 12;
    for (const p of props.current.points) {
      const d = (toX(p.x) - mx) ** 2 + (toY(p.z) - my) ** 2;
      if (d < bd) { bd = d; best = { type: 'point', item: p }; }
    }
    for (const c of data.cities) {
      if (!props.current.cityState[c.token]) continue;
      const d = (toX(c.x) - mx) ** 2 + (toY(c.z) - my) ** 2;
      if (d < bd) { bd = d; best = { type: 'city', item: c }; }
    }
    return best;
  };

  const local = e => { const r = canvasRef.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

  const onPointerDown = e => {
    if (e.button !== 0 || !view.current) return;
    const [x, y] = local(e);
    drag.current = { x, y, cx: view.current.cx, cz: view.current.cz, moved: false };
    canvasRef.current.setPointerCapture(e.pointerId);
  };
  const onPointerMove = e => {
    const [x, y] = local(e);
    const d = drag.current;
    if (d) {
      if (Math.abs(x - d.x) + Math.abs(y - d.y) > 4) d.moved = true;
      if (d.moved) {
        view.current = { ...view.current, cx: d.cx - (x - d.x) / view.current.s, cz: d.cz - (y - d.y) / view.current.s };
        redraw();
      }
      return;
    }
    const hit = hitTest(x, y);
    const key = hit ? hit.type + (hit.item.token || hit.item.id) : null;
    const cur = props.current.hover;
    if ((cur ? cur.type + (cur.item.token || cur.item.id) : null) !== key) setHover(hit);
  };
  const onPointerUp = e => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    const [x, y] = local(e);
    const hit = hitTest(x, y);
    const r = wrap.current.getBoundingClientRect();
    const at = { x: x, y: y, width: r.width, height: r.height };
    if (hit?.type === 'city') onCityClick?.(hit.item, at);
    if (hit?.type === 'point') onPointClick?.(hit.item, at);
  };
  const zoomAt = (factor, mx, my) => {
    const v = view.current;
    if (!v) return;
    const { w, h } = size.current;
    const ns = clampScale(v.s * factor);
    const wx = v.cx + (mx - w / 2) / v.s, wz = v.cz + (my - h / 2) / v.s;
    view.current = { s: ns, cx: wx - (mx - w / 2) / ns, cz: wz - (my - h / 2) / ns };
    redraw();
  };
  useEffect(() => {
    const cv = canvasRef.current;
    const onWheel = e => { e.preventDefault(); const [x, y] = local(e); zoomAt(Math.pow(1.0018, -e.deltaY), x, y); };
    cv.addEventListener('wheel', onWheel, { passive: false });
    return () => cv.removeEventListener('wheel', onWheel);
  }, [data]);

  const center = () => [size.current.w / 2, size.current.h / 2];

  return (
    <div className="gmap" ref={wrap} style={{ height }}>
      <canvas ref={canvasRef} className={hover ? 'pointer' : ''}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onPointerLeave={() => setHover(null)} />
      <div className="gmap-zoom">
        <button className="btn icon sm" onClick={() => zoomAt(1.6, ...center())} aria-label="zoom in"><Plus size={15} /></button>
        <button className="btn icon sm" onClick={() => zoomAt(1 / 1.6, ...center())} aria-label="zoom out"><Minus size={15} /></button>
        <button className="btn icon sm" onClick={() => fitContent(true)} aria-label="fit"><Maximize2 size={14} /></button>
      </div>
      {children}
    </div>
  );
}

// Shown while the map is being read from the game files
export function MapPlaceholder({ progress, error }) {
  const { t } = useT();
  if (error) {
    return (
      <div className="gmap-placeholder">
        <AlertTriangle size={26} strokeWidth={1.6} />
        <div className="item-title">{t('mapUnavailable')}</div>
        <div className="tiny faint">{error.code === 'NO_GAME_DIR' ? t('mapNoGame') : error.message}</div>
      </div>
    );
  }
  return (
    <div className="gmap-placeholder">
      <div className="spinner" />
      <div className="item-title">{progress == null ? t('mapLoading') : t('mapReading', { pct: Math.round(progress * 100) })}</div>
      {progress != null && <div className="bar" style={{ width: 220 }}><div style={{ width: Math.round(progress * 100) + '%' }} /></div>}
      <div className="tiny faint">{t('mapFirstTime')}</div>
    </div>
  );
}

// Small floating list anchored where the map was clicked
export function MapPopover({ at, title, onClose, children, width = 300 }) {
  const ref = useRef();
  useEffect(() => {
    const h = e => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    const k = e => e.key === 'Escape' && onClose();
    const id = setTimeout(() => document.addEventListener('mousedown', h));
    window.addEventListener('keydown', k);
    return () => { clearTimeout(id); document.removeEventListener('mousedown', h); window.removeEventListener('keydown', k); };
  }, [onClose]);
  if (!at) return null;
  const left = Math.max(8, Math.min(at.x + 12, at.width - width - 8));
  const top = Math.max(8, Math.min(at.y - 20, at.height - 260));
  return (
    <div ref={ref} className="gmap-pop" style={{ left, top, width }}>
      <div className="gmap-pop-head"><span className="grow ellipsis">{title}</span><button className="btn icon sm ghost" onClick={onClose} aria-label="close"><X size={14} /></button></div>
      <div className="gmap-pop-body">{children}</div>
    </div>
  );
}
