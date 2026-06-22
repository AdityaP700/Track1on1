'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  geoOrthographic,
  geoPath,
  geoGraticule,
  geoDistance,
  type GeoProjection,
  type GeoPermissibleObjects,
} from 'd3-geo';
import { COUNTRY_GEO, countryName } from './country-geo';

export interface CountryDatum {
  country: string;
  clicks: number;
  uniqueVisitors: number;
  conversions: number;
  revenue: number;
}

type Metric = 'clicks' | 'revenue' | 'conversions';

/* Module-level cache so the land geojson + halftone dots load once per session. */
const LAND_URL =
  'https://raw.githubusercontent.com/martynafford/natural-earth-geojson/refs/heads/master/110m/physical/ne_110m_land.json';
let landCache: GeoJSON.FeatureCollection | null = null;
let dotsCache: [number, number][] | null = null;
let loadPromise: Promise<void> | null = null;

function pointInRing(point: [number, number], ring: number[][]): boolean {
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function pointInFeature(point: [number, number], geometry: GeoJSON.Geometry): boolean {
  if (geometry.type === 'Polygon') {
    const c = geometry.coordinates;
    if (!pointInRing(point, c[0] as number[][])) return false;
    for (let i = 1; i < c.length; i++) if (pointInRing(point, c[i] as number[][])) return false;
    return true;
  }
  if (geometry.type === 'MultiPolygon') {
    for (const poly of geometry.coordinates) {
      if (pointInRing(point, poly[0] as number[][])) {
        let inHole = false;
        for (let i = 1; i < poly.length; i++) if (pointInRing(point, poly[i] as number[][])) { inHole = true; break; }
        if (!inHole) return true;
      }
    }
  }
  return false;
}

function buildDots(land: GeoJSON.FeatureCollection): [number, number][] {
  const dots: [number, number][] = [];
  const step = 1.7; // degrees between dots
  for (const feature of land.features) {
    const g = feature.geometry;
    if (!g) continue;
    let minLng = 180, minLat = 90, maxLng = -180, maxLat = -90;
    const scan = (coords: number[][][]) =>
      coords.forEach((ring) => ring.forEach(([lng, lat]) => {
        if (lng < minLng) minLng = lng; if (lng > maxLng) maxLng = lng;
        if (lat < minLat) minLat = lat; if (lat > maxLat) maxLat = lat;
      }));
    if (g.type === 'Polygon') scan(g.coordinates as number[][][]);
    else if (g.type === 'MultiPolygon') (g.coordinates as number[][][][]).forEach(scan);
    for (let lng = minLng; lng <= maxLng; lng += step) {
      for (let lat = minLat; lat <= maxLat; lat += step) {
        if (pointInFeature([lng, lat], g)) dots.push([lng, lat]);
      }
    }
  }
  return dots;
}

async function ensureLand(): Promise<void> {
  if (landCache && dotsCache) return;
  if (!loadPromise) {
    loadPromise = fetch(LAND_URL)
      .then((r) => { if (!r.ok) throw new Error('land fetch failed'); return r.json(); })
      .then((json: GeoJSON.FeatureCollection) => { landCache = json; dotsCache = buildDots(json); });
  }
  return loadPromise;
}

/** Heat 0..1 → dot colour: dim grey at 0, deep→bright orange as it climbs. */
function heatColor(h: number): string {
  if (h <= 0.02) return 'rgba(110,112,122,0.22)';
  const t = Math.min(1, h);
  const r = Math.round(180 + 75 * t);
  const g = Math.round(70 + 92 * t);
  const b = Math.round(20 + 60 * t);
  const a = 0.4 + 0.55 * t;
  return `rgba(${r},${g},${b},${a})`;
}

interface ScreenMarker {
  code: string;
  sx: number;
  sy: number;
  r: number;
  datum: CountryDatum;
}

function DottedGlobeImpl({
  countries,
  activeCountry,
  onHover,
  metric = 'clicks',
}: {
  countries: CountryDatum[];
  activeCountry: string | null;
  onHover: (country: string | null) => void;
  metric?: Metric;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState(0);
  const [ready, setReady] = useState(Boolean(landCache && dotsCache));
  const [tip, setTip] = useState<{ x: number; y: number; code: string; value: number } | null>(null);
  const tipRef = useRef(false);

  // Keep latest props in refs so the render loop reads fresh values without re-init.
  const propsRef = useRef({ countries, activeCountry, metric });
  propsRef.current = { countries, activeCountry, metric };

  const drawRef = useRef<() => void>(() => {});
  const markersRef = useRef<ScreenMarker[]>([]);
  const projRef = useRef<GeoProjection | null>(null);
  // Precomputed per-dot heat colour (aligned to dotsCache), recomputed when data changes.
  const dotColorsRef = useRef<string[] | null>(null);
  // Cached globe-line RGB triplet (read from CSS var; flips with the theme).
  const lineRef = useRef('255, 255, 255');

  // Only plot countries we can place on the map.
  const plottable = useMemo(
    () => countries.filter((c) => COUNTRY_GEO[c.country?.toUpperCase()]),
    [countries],
  );

  // Recompute the per-pixel heat colours whenever the data (or land) changes.
  useEffect(() => {
    if (!dotsCache) return;
    const valueOf = (c: CountryDatum) =>
      metric === 'revenue' ? c.revenue : metric === 'conversions' ? c.conversions : c.clicks;
    const maxV = Math.max(1, ...plottable.map(valueOf));
    const sigma = 0.3; // radians (~17°) influence radius per country
    const inv2s2 = 1 / (2 * sigma * sigma);
    const cutoff = sigma * 2.6;
    const colors = new Array<string>(dotsCache.length);
    for (let i = 0; i < dotsCache.length; i++) {
      const d = dotsCache[i];
      let heat = 0;
      for (const c of plottable) {
        const geo = COUNTRY_GEO[c.country.toUpperCase()];
        const dist = geoDistance(d, geo.coords);
        if (dist > cutoff) continue;
        const contrib = (valueOf(c) / maxV) * Math.exp(-dist * dist * inv2s2);
        if (contrib > heat) heat = contrib; // max-blend keeps hotspots crisp
      }
      colors[i] = heatColor(heat);
    }
    dotColorsRef.current = colors;
    drawRef.current?.();
  }, [ready, plottable, metric, countries]);

  // Track the square container size responsively.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setSize(Math.round(entries[0]?.contentRect.width ?? 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // (cached) land load
  useEffect(() => {
    let alive = true;
    ensureLand().then(() => { if (alive) setReady(true); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // Read the globe-line colour from CSS and redraw when the theme class flips.
  useEffect(() => {
    const readLine = () => {
      const el = wrapRef.current;
      if (!el) return;
      const v = getComputedStyle(el).getPropertyValue('--ef-globe-line').trim();
      if (v) lineRef.current = v;
      drawRef.current?.();
    };
    readLine();
    const mo = new MutationObserver(readLine);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, []);

  // Set up canvas, projection, draw fn and drag/zoom interaction.
  useEffect(() => {
    if (size <= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = size / 2;
    const cy = size / 2;
    const baseRadius = size * 0.46;

    // Orient the globe so the busiest country faces the viewer on first paint.
    const top = propsRef.current.countries.filter((c) => COUNTRY_GEO[c.country?.toUpperCase()])[0];
    const start = top ? COUNTRY_GEO[top.country.toUpperCase()].coords : [-30, 20];
    const rotation: [number, number] = [-start[0], -start[1]];

    const projection = geoOrthographic().translate([cx, cy]).clipAngle(90).rotate(rotation);
    projRef.current = projection;
    let scale = baseRadius;
    projection.scale(scale);
    const path = geoPath(projection, ctx);
    const graticule = geoGraticule();

    const draw = () => {
      const { countries: cs, activeCountry: active } = propsRef.current;
      const r = projection.scale();
      ctx.clearRect(0, 0, size, size);

      const line = lineRef.current; // "R, G, B" triplet (flips with theme)

      // sphere
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, 2 * Math.PI);
      ctx.fillStyle = `rgba(${line}, 0.02)`;
      ctx.fill();
      ctx.strokeStyle = `rgba(${line}, 0.14)`;
      ctx.lineWidth = 1;
      ctx.stroke();

      // graticule (faint)
      ctx.beginPath();
      path(graticule() as GeoPermissibleObjects);
      ctx.strokeStyle = `rgba(${line}, 0.06)`;
      ctx.lineWidth = 0.5;
      ctx.stroke();

      // land outline + heat-coloured pixels (once the land map has loaded)
      const center: [number, number] = [-rotation[0], -rotation[1]];
      if (landCache && dotsCache) {
        ctx.beginPath();
        landCache.features.forEach((f) => path(f as GeoPermissibleObjects));
        ctx.strokeStyle = `rgba(${line}, 0.08)`;
        ctx.lineWidth = 0.5;
        ctx.stroke();

        const colors = dotColorsRef.current;
        const dotR = Math.max(0.7, (r / baseRadius) * size * 0.0038);
        for (let i = 0; i < dotsCache.length; i++) {
          const d = dotsCache[i];
          if (geoDistance(d, center) > Math.PI / 2) continue;
          const p = projection(d);
          if (!p) continue;
          ctx.fillStyle = colors ? colors[i] : 'rgba(120,120,128,0.28)';
          ctx.beginPath();
          ctx.arc(p[0], p[1], dotR, 0, 2 * Math.PI);
          ctx.fill();
        }
      }

      // small per-country hit-targets (no big spots — the heat carries the signal)
      const plot = cs.filter((c) => COUNTRY_GEO[c.country?.toUpperCase()]);
      const markers: ScreenMarker[] = [];
      const hitR = Math.max(10, size * 0.032);
      for (const c of plot) {
        const geo = COUNTRY_GEO[c.country.toUpperCase()];
        if (geoDistance(geo.coords, center) > Math.PI / 2) continue; // far side
        const p = projection(geo.coords);
        if (!p) continue;
        const isActive = active === c.country;
        markers.push({ code: c.country, sx: p[0], sy: p[1], r: hitR, datum: c });

        ctx.beginPath();
        ctx.fillStyle = isActive ? '#fed7aa' : 'rgba(249,115,22,0.95)';
        ctx.arc(p[0], p[1], isActive ? 4 : 2.4, 0, 2 * Math.PI);
        ctx.fill();

        if (isActive) {
          ctx.beginPath();
          ctx.strokeStyle = 'rgba(255,255,255,0.9)';
          ctx.lineWidth = 1.5;
          ctx.arc(p[0], p[1], 8, 0, 2 * Math.PI);
          ctx.stroke();
        }
      }
      markersRef.current = markers;
    };
    drawRef.current = draw;
    draw();

    /* ---- interaction: drag to rotate, wheel to zoom (pointer events with
       capture so a drag keeps working even when the cursor leaves the canvas) ---- */
    let dragging = false;
    let moved = false;
    let lastX = 0;
    let lastY = 0;

    const toLocal = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return [e.clientX - rect.left, e.clientY - rect.top] as const;
    };

    const onDown = (e: PointerEvent) => {
      dragging = true;
      moved = false;
      [lastX, lastY] = toLocal(e);
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
    };
    const onMove = (e: PointerEvent) => {
      const [mx, my] = toLocal(e);
      if (dragging) {
        moved = true;
        const k = 0.38 * (baseRadius / projection.scale());
        rotation[0] += (mx - lastX) * k;
        rotation[1] = Math.max(-90, Math.min(90, rotation[1] - (my - lastY) * k));
        lastX = mx; lastY = my;
        projection.rotate(rotation);
        draw();
        if (tipRef.current) { tipRef.current = false; setTip(null); }
        return;
      }
      // hover hit-test against markers
      let hit: ScreenMarker | null = null;
      for (const mk of markersRef.current) {
        const dx = mx - mk.sx, dy = my - mk.sy;
        if (dx * dx + dy * dy <= (mk.r + 4) * (mk.r + 4)) { hit = mk; break; }
      }
      if (hit) {
        canvas.style.cursor = 'pointer';
        onHover(hit.code);
        const v = hit.datum;
        const val = propsRef.current.metric === 'revenue' ? v.revenue : propsRef.current.metric === 'conversions' ? v.conversions : v.clicks;
        tipRef.current = true;
        setTip({ x: hit.sx, y: hit.sy - hit.r - 6, code: hit.code, value: val });
      } else {
        canvas.style.cursor = 'grab';
        onHover(null);
        if (tipRef.current) { tipRef.current = false; setTip(null); }
      }
    };
    const onUp = (e: PointerEvent) => {
      dragging = false;
      try { canvas.releasePointerCapture(e.pointerId); } catch { /* noop */ }
      canvas.style.cursor = 'grab';
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      scale = Math.max(baseRadius * 0.8, Math.min(baseRadius * 3.2, projection.scale() * (e.deltaY > 0 ? 0.9 : 1.1)));
      projection.scale(scale);
      draw();
    };

    canvas.style.cursor = 'grab';
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size]);

  // Redraw on active-selection change (data/land changes redraw via the heat effect).
  useEffect(() => {
    drawRef.current?.();
  }, [activeCountry]);

  return (
    <div ref={wrapRef} className="relative w-full aspect-square max-w-[460px] mx-auto select-none">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />

      {/* hover tooltip */}
      {tip && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-medium shadow-lg"
          style={{
            left: tip.x,
            top: tip.y,
            background: '#18181b',
            borderColor: 'var(--ef-border)',
            color: 'var(--ef-text)',
          }}
        >
          <span className="font-semibold">{countryName(tip.code)}</span>
          <span style={{ color: 'var(--ef-text-faint)' }}>
            {' · '}
            {metric === 'revenue'
              ? `$${tip.value.toLocaleString()}`
              : `${tip.value.toLocaleString()} ${metric === 'conversions' ? 'conv' : 'clicks'}`}
          </span>
        </div>
      )}

      {/* empty state */}
      {ready && plottable.length === 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex items-center justify-center text-center text-[12px]" style={{ color: 'var(--ef-text-faint)' }}>
          No geographic data yet · drag to spin
        </div>
      )}
    </div>
  );
}

export const DottedGlobe = React.memo(DottedGlobeImpl);
