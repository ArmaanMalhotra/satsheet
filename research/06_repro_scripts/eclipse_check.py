import math, numpy as np, sys
from skyfield.api import load, EarthSatellite
from sgp4.api import Satrec, WGS72
ts = load.timescale()
eph = load(sys.argv[1])
earth, sun = eph['earth'], eph['sun']
R_E = 6378.137; R_S = 695700.0; MU = 398600.4418
jd0 = 2461395.5  # 2026-12-21 00:00 UTC
def make_sat(h, inc, raan):
    a = R_E + h
    n = math.sqrt(MU / a**3) * 60.0  # rad/min
    s = Satrec()
    s.sgp4init(WGS72, 'i', 99999, jd0 - 2433281.5, 0.0, 0.0, 0.0, 1e-7,
               0.0, math.radians(inc), 0.0, n, math.radians(raan))
    return s
def lowprec_sun(jd):
    n = jd - 2451545.0
    L = np.radians((280.460 + 0.9856474*n) % 360)
    g = np.radians((357.528 + 0.9856003*n) % 360)
    lam = L + np.radians(1.915)*np.sin(g) + np.radians(0.020)*np.sin(2*g)
    eps = np.radians(23.439 - 4e-7*n)
    r = (1.00014 - 0.01671*np.cos(g) - 0.00014*np.cos(2*g)) * 149597870.7
    return np.array([r*np.cos(lam), r*np.cos(eps)*np.sin(lam), r*np.sin(eps)*np.sin(lam)])
def shadow(r, rs, model):
    # r, rs: 3xN km geocentric
    if model == 'cyl':
        sh = rs/np.linalg.norm(rs, axis=0)
        p = np.sum(r*sh, axis=0)
        perp = np.linalg.norm(r - p*sh, axis=0)
        return (p < 0) & (perp < R_E)          # True = in shadow
    d = rs - r
    a = np.arcsin(R_S/np.linalg.norm(d, axis=0))
    b = np.arcsin(R_E/np.linalg.norm(r, axis=0))
    c = np.arccos(np.clip(np.sum(-r*d, axis=0)/(np.linalg.norm(r,axis=0)*np.linalg.norm(d,axis=0)), -1, 1))
    if model == 'umbra':  return c < (b - a)
    if model == 'penumbra_outer': return c < (a + b)   # any part of sun blocked
    if model == 'center': return c < b                  # sun centre blocked
def durations(mask, dt):
    m = mask.astype(int); edges = np.diff(m)
    starts = np.where(edges == 1)[0]+1; ends = np.where(edges == -1)[0]+1
    if len(ends) and len(starts) and ends[0] < starts[0]: ends = ends[1:]
    k = min(len(starts), len(ends)); return (ends[:k]-starts[:k])*dt, starts[:k]
def analytic(h, beta):
    x = math.sqrt(h*h+2*R_E*h)/((R_E+h)*math.cos(beta))
    T = 2*math.pi*math.sqrt((R_E+h)**3/MU)
    return (math.acos(x)/math.pi*T if x <= 1 else 0.0), T
dt = 1.0
N = int(86400*1/dt)
secs = np.arange(N)*dt
t = ts.tt_jd(jd0 + 69.184/86400 + secs/86400)   # approx UTC->TT
jd_utc = jd0 + secs/86400
for (h, inc, raan) in [(500, 51.6, 0), (500, 51.6, 90), (500, 51.6, 180), (500, 97.4, 0), (500,97.4,270), (400, 51.6, 270)]:
    s = make_sat(h, inc, raan)
    sat = EarthSatellite.from_satrec(s, ts)
    r = sat.at(t).position.km
    rs = (sun.at(t) - earth.at(t)).position.km
    # TEME path
    e, rteme, v = s.sgp4_array(np.floor(jd_utc), jd_utc - np.floor(jd_utc))
    rteme = rteme.T
    rs_lp = lowprec_sun(jd_utc)
    rmean = np.mean(np.linalg.norm(r, axis=0)) - R_E
    # beta at start
    hvec = np.cross(r[:,0], (sat.at(t[0]).velocity.km_per_s))
    beta = math.asin(np.dot(hvec/np.linalg.norm(hvec), rs[:,0]/np.linalg.norm(rs[:,0])))
    an, T = analytic(rmean, beta)
    print(f"\nh_nom={h} inc={inc} raan={raan}: mean alt {rmean:.1f} km, beta0 {math.degrees(beta):.2f} deg, period {T/60:.2f} min, analytic cylindrical eclipse {an:.1f} s")
    for name, rr, ss, model in [('DE421 cyl', r, rs, 'cyl'), ('DE421 umbra', r, rs, 'umbra'), ('DE421 sun-centre', r, rs, 'center'),
                                ('DE421 umbra+penumbra', r, rs, 'penumbra_outer'),
                                ('TEME+lowprecSun cyl', rteme, rs_lp, 'cyl'), ('TEME+DE421(GCRS) cyl [frame mismatch]', rteme, rs, 'cyl')]:
        d, st = durations(shadow(rr, ss, model), dt)
        if len(d): print(f"  {name:40s} n={len(d):2d} mean {d.mean():7.1f} s  first {d[0]:6.0f} s  start idx {st[0]}  frac {shadow(rr,ss,model).mean():.4f}")
        else: print(f"  {name:40s} no eclipse")
    sk = ~sat.at(t).is_sunlit(eph)
    d, st = durations(sk, dt)
    if len(d): print(f"  {'skyfield is_sunlit':40s} n={len(d):2d} mean {d.mean():7.1f} s  first {d[0]:6.0f} s  start idx {st[0]}  frac {sk.mean():.4f}")
    # Sun direction error of low-precision model vs DE421 (in TEME vs of-date: compare with GCRS->TEME rotation via skyfield?)
