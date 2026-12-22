/**
 * Minimal vector line charts for the PDF (jsPDF primitives only): axes with "nice" ticks,
 * gridlines, step or straight series, shaded x-bands, horizontal/vertical reference lines, legend.
 */
import { fmtNumber, hexToRgb, pdfSafe } from './format';
import type { ChartSpec } from './report-model';

type Doc = any;

/** "Nice" tick values covering [min, max] with about `count` intervals. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (max === min) {
    const d = Math.abs(min) > 0 ? Math.abs(min) * 0.1 : 1;
    min -= d;
    max += d;
  }
  const raw = (max - min) / Math.max(1, count);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const start = Math.ceil(min / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 1e-9; v += step) ticks.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return ticks;
}

export function tickDecimals(ticks: number[]): number {
  if (ticks.length < 2) return 1;
  const step = Math.abs(ticks[1] - ticks[0]);
  let d = 0;
  while (d < 6 && Math.abs(Math.round(step * 10 ** d) - step * 10 ** d) > 1e-6) d++;
  return d;
}

/** Data ranges for a chart (with 5 % padding on y unless fixed). Exported for tests. */
export function chartRanges(c: ChartSpec): { xMin: number; xMax: number; yMin: number; yMax: number } {
  const xs = c.series.flatMap((s) => s.points.map((p) => p[0])).filter(Number.isFinite);
  const ys = c.series.flatMap((s) => s.points.map((p) => p[1])).filter(Number.isFinite);
  for (const h of c.hLines ?? []) if (Number.isFinite(h.y)) ys.push(h.y);
  let xMin = c.xMin ?? Math.min(...xs);
  let xMax = c.xMax ?? Math.max(...xs);
  if (!Number.isFinite(xMin) || !Number.isFinite(xMax)) {
    xMin = 0;
    xMax = 1;
  }
  if (xMax <= xMin) xMax = xMin + 1;
  let lo = Math.min(...ys);
  let hi = Math.max(...ys);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = 0;
    hi = 1;
  }
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.05;
  const yMin = c.yMin ?? lo - pad;
  let yMax = c.yMax ?? hi + pad;
  if (yMax <= yMin) yMax = yMin + 1;
  return { xMin, xMax, yMin, yMax };
}

export function drawChart(doc: Doc, c: ChartSpec, x: number, y: number, w: number, h: number): void {
  const padL = 14;
  const padR = 3;
  const padT = 9;
  const padB = 11;
  const px = x + padL;
  const py = y + padT;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  const r = chartRanges(c);
  const xTicks = niceTicks(r.xMin, r.xMax, w > 120 ? 8 : 5).filter((v) => v >= r.xMin - 1e-9 && v <= r.xMax + 1e-9);
  const yTicks = niceTicks(r.yMin, r.yMax, 5).filter((v) => v >= r.yMin - 1e-9 && v <= r.yMax + 1e-9);
  const sx = (v: number) => px + ((v - r.xMin) / (r.xMax - r.xMin)) * pw;
  const sy = (v: number) => py + ph - ((v - r.yMin) / (r.yMax - r.yMin)) * ph;
  const clampX = (v: number) => Math.min(r.xMax, Math.max(r.xMin, v));
  const clampY = (v: number) => Math.min(r.yMax, Math.max(r.yMin, v));

  // Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(31, 58, 95);
  doc.text(pdfSafe(c.title), x, y + 4);

  // Legend (top right)
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  let lx = x + w - padR;
  const legend = [...c.series.map((s) => ({ name: s.name, color: s.color, band: false })), ...(c.bands ?? []).slice(0, 1).filter((b) => b.label).map((b) => ({ name: b.label!, color: b.color, band: true }))];
  for (const item of legend.reverse()) {
    const tw = doc.getTextWidth(pdfSafe(item.name));
    lx -= tw;
    doc.setTextColor(70, 70, 70);
    doc.text(pdfSafe(item.name), lx, y + 7.2);
    lx -= 6;
    if (item.band) {
      doc.setFillColor(...hexToRgb(item.color));
      doc.rect(lx, y + 5.4, 4.5, 2.4, 'F');
    } else {
      doc.setDrawColor(...hexToRgb(item.color));
      doc.setLineWidth(0.6);
      doc.line(lx, y + 6.6, lx + 4.5, y + 6.6);
    }
    lx -= 3;
  }

  // Bands
  for (const b of c.bands ?? []) {
    const x0 = sx(clampX(Math.min(b.x0, b.x1)));
    const x1 = sx(clampX(Math.max(b.x0, b.x1)));
    if (x1 - x0 <= 0) continue;
    doc.setFillColor(...hexToRgb(b.color));
    doc.rect(x0, py, x1 - x0, ph, 'F');
  }

  // Grid and tick labels
  doc.setLineWidth(0.1);
  doc.setDrawColor(215, 219, 225);
  doc.setFontSize(6.5);
  doc.setTextColor(90, 90, 90);
  const yd = tickDecimals(yTicks);
  for (const v of yTicks) {
    doc.line(px, sy(v), px + pw, sy(v));
    doc.text(fmtNumber(v, yd), px - 1.2, sy(v) + 1, { align: 'right' });
  }
  const xd = tickDecimals(xTicks);
  for (const v of xTicks) {
    doc.line(sx(v), py, sx(v), py + ph);
    doc.text(fmtNumber(v, xd), sx(v), py + ph + 3.6, { align: 'center' });
  }

  // Frame
  doc.setDrawColor(140, 150, 165);
  doc.setLineWidth(0.25);
  doc.rect(px, py, pw, ph, 'S');

  // Axis labels
  doc.setFontSize(7);
  doc.setTextColor(60, 60, 60);
  doc.text(pdfSafe(c.xLabel), px + pw / 2, y + h - 1.5, { align: 'center' });
  // Rotated text runs upwards from its start point, so centre it manually.
  let yl = pdfSafe(c.yLabel);
  while (yl.length > 4 && doc.getTextWidth(yl) > ph) yl = yl.slice(0, -2);
  if (yl !== pdfSafe(c.yLabel)) yl = yl.slice(0, -1) + '...';
  doc.text(yl, x + 3, py + ph / 2 + doc.getTextWidth(yl) / 2, { angle: 90 });

  // Reference lines
  doc.setLineDashPattern([1.2, 1], 0);
  for (const hl of c.hLines ?? []) {
    if (!Number.isFinite(hl.y) || hl.y < r.yMin || hl.y > r.yMax) continue;
    doc.setDrawColor(...hexToRgb(hl.color));
    doc.setLineWidth(0.35);
    doc.line(px, sy(hl.y), px + pw, sy(hl.y));
    doc.setFontSize(6.3);
    doc.setTextColor(...hexToRgb(hl.color));
    doc.text(pdfSafe(hl.label), px + pw - 1, sy(hl.y) - 1, { align: 'right' });
  }
  for (const vl of c.vLines ?? []) {
    if (!Number.isFinite(vl.x) || vl.x < r.xMin || vl.x > r.xMax) continue;
    doc.setDrawColor(...hexToRgb(vl.color));
    doc.setLineWidth(0.35);
    doc.line(sx(vl.x), py, sx(vl.x), py + ph);
    doc.setFontSize(6.3);
    doc.setTextColor(...hexToRgb(vl.color));
    doc.text(pdfSafe(vl.label), sx(vl.x) - 1, py + 3, { align: 'right' });
  }
  doc.setLineDashPattern([], 0);

  // Series
  for (const s of c.series) {
    const pts = s.points.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (pts.length < 2) continue;
    doc.setDrawColor(...hexToRgb(s.color));
    doc.setLineWidth(0.5);
    if (s.dashed) doc.setLineDashPattern([1.5, 1], 0);
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      const X0 = sx(clampX(x0));
      const X1 = sx(clampX(x1));
      const Y0 = sy(clampY(y0));
      const Y1 = sy(clampY(y1));
      if (s.step) {
        doc.line(X0, Y0, X1, Y0);
        doc.line(X1, Y0, X1, Y1);
      } else {
        doc.line(X0, Y0, X1, Y1);
      }
    }
    if (s.dashed) doc.setLineDashPattern([], 0);
  }
  doc.setLineWidth(0.2);
}
