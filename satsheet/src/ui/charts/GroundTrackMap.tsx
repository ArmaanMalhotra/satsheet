/**
 * Equirectangular ground-track map (SVG). Track samples come from OrbitResults.groundTrack.
 * Station visibility circles are an APPROXIMATE display aid only (spherical Earth, circular orbit at the
 * mean altitude, station min-elevation mask); pass predictions in the tables come from the orbit module.
 */
import { useState } from 'react';
import { WORLD_LAND_PATH } from './worldLand';
import type { GroundStation, ImagingTarget, OrbitResults } from '../../model/types';
import { useWidth } from './BetaEclipseChart';

type TrackPt = OrbitResults['groundTrack'][number];

const RE_KM = 6378.137;
const D2R = Math.PI / 180;

/** Earth-central half-angle (deg) of the visibility footprint — display geometry only. */
function footprintDeg(altKm: number, minElDeg: number): number {
  const e = minElDeg * D2R;
  return (Math.acos((RE_KM / (RE_KM + altKm)) * Math.cos(e)) - e) / D2R;
}

function circlePoints(latDeg: number, lonDeg: number, radDeg: number, n = 96): [number, number][] {
  const p1 = latDeg * D2R;
  const l1 = lonDeg * D2R;
  const d = radDeg * D2R;
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const th = (i / n) * 2 * Math.PI;
    const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(th));
    const l2 = l1 + Math.atan2(Math.sin(th) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    let lon = (l2 / D2R + 540) % 360 - 180;
    if (lon === -180 && i > 0) lon = 180;
    pts.push([p2 / D2R, lon]);
  }
  return pts;
}

/** Split a lon/lat polyline wherever it jumps across the antimeridian. */
function splitWrap<T extends { lon: number }>(pts: T[]): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (i > 0 && Math.abs(pts[i].lon - pts[i - 1].lon) > 180) {
      if (cur.length > 1) out.push(cur);
      cur = [];
    }
    cur.push(pts[i]);
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

export function GroundTrackMap({
  track,
  stations,
  altitudeKm,
  highlightStationId,
  targets = [],
}: {
  track: TrackPt[];
  stations: GroundStation[];
  altitudeKm: number | null;
  highlightStationId?: string | null;
  /** Imaging targets drawn as diamonds (distinct from station triangles). */
  targets?: ImagingTarget[];
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<TrackPt | null>(null);
  const W = Math.max(200, width);
  const H = W / 2;
  const x = (lon: number) => ((lon + 180) / 360) * W;
  const y = (lat: number) => ((90 - lat) / 180) * H;

  // Segments: split by sunlit state and antimeridian wrap.
  const segs: { sunlit: boolean; pts: TrackPt[] }[] = [];
  for (let i = 0; i < track.length; i++) {
    const p = track[i];
    const last = segs[segs.length - 1];
    const wrap = i > 0 && Math.abs(p.lonDeg - track[i - 1].lonDeg) > 180;
    if (!last || last.sunlit !== p.sunlit || wrap) {
      const seg = { sunlit: p.sunlit, pts: [] as TrackPt[] };
      // connect to previous point for continuity if same side of the map
      if (last && !wrap) seg.pts.push(track[i - 1]);
      segs.push(seg);
    }
    segs[segs.length - 1].pts.push(p);
  }
  const d = (pts: TrackPt[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.lonDeg).toFixed(1)},${y(p.latDeg).toFixed(1)}`).join('');

  const start = track[0];

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    if (!track.length) return;
    const r = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const lon = ((e.clientX - r.left) / r.width) * 360 - 180;
    const lat = 90 - ((e.clientY - r.top) / r.height) * 180;
    let best: TrackPt | null = null;
    let bd = 64; // squared degrees
    for (const p of track) {
      const dl = Math.abs(p.lonDeg - lon);
      const dd = Math.min(dl, 360 - dl) ** 2 + (p.latDeg - lat) ** 2;
      if (dd < bd) {
        bd = dd;
        best = p;
      }
    }
    setHover(best);
  };

  return (
    <div ref={ref} className="gt-wrap" data-testid="ground-track">
      <svg className="chart gt-map" overflow="hidden" width={W} height={H} role="img" aria-label="Ground track map">
        <rect x={0} y={0} width={W} height={H} className="gt-ocean" />
        <path d={WORLD_LAND_PATH} transform={`scale(${W / 360} ${H / 180})`} className="gt-land" vectorEffect="non-scaling-stroke" />
        {[-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150].map((lon) => (
          <line key={`lo${lon}`} x1={x(lon)} x2={x(lon)} y1={0} y2={H} className={lon === 0 ? 'gt-grid gt-grid-major' : 'gt-grid'} />
        ))}
        {[-60, -30, 0, 30, 60].map((lat) => (
          <line key={`la${lat}`} x1={0} x2={W} y1={y(lat)} y2={y(lat)} className={lat === 0 ? 'gt-grid gt-grid-major' : 'gt-grid'} />
        ))}
        {[-60, -30, 0, 30, 60].map((lat) => (
          <text key={`lt${lat}`} x={4} y={y(lat) - 3} className="gt-label">
            {lat === 0 ? '0°' : `${Math.abs(lat)}°${lat > 0 ? 'N' : 'S'}`}
          </text>
        ))}
        {[-120, -60, 0, 60, 120].map((lon) => (
          <text key={`ln${lon}`} x={x(lon) + 3} y={H - 4} className="gt-label">
            {lon === 0 ? '0°' : `${Math.abs(lon)}°${lon > 0 ? 'E' : 'W'}`}
          </text>
        ))}

        {/* Station visibility footprints (approximate) */}
        {altitudeKm !== null &&
          stations.map((s) => {
            const rad = footprintDeg(altitudeKm, s.minElevationDeg);
            if (!Number.isFinite(rad) || rad <= 0) return null;
            const pts = circlePoints(s.latDeg, s.lonDeg, rad).map(([lat, lon]) => ({ lat, lon }));
            const hl = !highlightStationId || highlightStationId === s.id;
            const north = s.latDeg + rad > 90;
            const south = s.latDeg - rad < -90;
            let dPath: string;
            if (north || south) {
              // Footprint contains a pole: draw the cap boundary across the map and close along the map edge.
              const sorted = [...pts].sort((a, b) => a.lon - b.lon);
              const edgeY = north ? 0 : H;
              dPath =
                sorted.map((p, j) => `${j ? 'L' : 'M'}${x(p.lon).toFixed(1)},${y(p.lat).toFixed(1)}`).join('') +
                `L${x(180)},${y(sorted[sorted.length - 1].lat).toFixed(1)}L${x(180)},${edgeY}L${x(-180)},${edgeY}L${x(-180)},${y(sorted[0].lat).toFixed(1)}Z`;
            } else {
              const parts = splitWrap(pts);
              if (parts.length === 1) {
                dPath = parts[0].map((p, j) => `${j ? 'L' : 'M'}${x(p.lon).toFixed(1)},${y(p.lat).toFixed(1)}`).join('') + 'Z';
              } else {
                // Crosses the antimeridian: draw each side as its own shape, shifted copies closed at the edge.
                const shifted = (off: number) => pts.map((p, j) => `${j ? 'L' : 'M'}${x(((p.lon - s.lonDeg + 540) % 360) - 180 + s.lonDeg + off).toFixed(1)},${y(p.lat).toFixed(1)}`).join('') + 'Z';
                dPath = shifted(0) + shifted(s.lonDeg > 0 ? -360 : 360);
              }
            }
            return (
              <g key={`fp${s.id}`} opacity={hl ? 1 : 0.45}>
                <path d={dPath} className="gt-footprint" />
              </g>
            );
          })}

        {/* Track */}
        {segs.map((s, i) => (
          <path key={i} d={d(s.pts)} fill="none" className={s.sunlit ? 'gt-track-sun' : 'gt-track-dark'} />
        ))}
        {start && <circle cx={x(start.lonDeg)} cy={y(start.latDeg)} r={4.5} className="gt-start" />}

        {/* Stations */}
        {stations.map((s) => (
          <g key={s.id} transform={`translate(${x(s.lonDeg)},${y(s.latDeg)})`}>
            <path d="M0,-6 L5,3 L-5,3 Z" className="gt-station" />
            <text x={7} y={-4} className="gt-station-label">
              {s.name}
            </text>
          </g>
        ))}

        {/* Imaging targets */}
        {targets.map((t) => (
          <g key={t.id} transform={`translate(${x(t.lonDeg)},${y(t.latDeg)})`} data-testid="gt-target">
            <path d="M0,-6 L6,0 L0,6 L-6,0 Z" className="gt-target" />
            <circle r={1.6} className="gt-target-dot" />
            <text x={8} y={13} className="gt-target-label">
              {t.name}
            </text>
          </g>
        ))}

        {hover && (
          <g pointerEvents="none">
            <circle cx={x(hover.lonDeg)} cy={y(hover.latDeg)} r={5} fill="var(--bg-elev)" stroke="var(--text)" strokeWidth={2} />
          </g>
        )}
        <rect x={0} y={0} width={W} height={H} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
      </svg>
      {hover && (
        <div className="chart-tip" style={{ left: Math.min(Math.max(x(hover.lonDeg), 80), W - 80), top: Math.max(y(hover.latDeg) - 76, 4) }}>
          <div className="chart-tip-title">{hover.t.slice(0, 16).replace('T', ' ')} UTC</div>
          <div className="chart-tip-row">
            {Math.abs(hover.latDeg).toFixed(1)}°{hover.latDeg >= 0 ? 'N' : 'S'} · {Math.abs(hover.lonDeg).toFixed(1)}°{hover.lonDeg >= 0 ? 'E' : 'W'}
          </div>
          <div className="chart-tip-row">{hover.sunlit ? 'In sunlight' : 'In eclipse'}</div>
        </div>
      )}
    </div>
  );
}
