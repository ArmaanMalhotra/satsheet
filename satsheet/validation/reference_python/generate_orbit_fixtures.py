#!/usr/bin/env python3
"""
Independent reference generator for Satsheet's orbit module.

Uses python-sgp4 (Vallado C++ SGP4, MIT) + Skyfield (MIT) with the JPL DE421 ephemeris to
compute, for a handful of reference orbits:
  * eclipse events over 2 days for three shadow models (cylindrical, conical umbra, conical
    penumbra) with a spherical Earth R = 6378.137 km and R_sun = 695700 km;
  * ground-station passes over 7 days for a Chicago station (41.79 N, 87.60 W, 200 m, 10 deg mask):
    AOS / LOS / TCA / max elevation (geometric, no refraction).

Independence from the TypeScript implementation:
  * satellite position: Skyfield converts SGP4 TEME -> GCRS with its own precession/nutation and
    Earth-orientation models (UT1 from its bundled IERS table), not GMST-only rotation;
  * Sun: JPL DE421 apparent geocentric position (light time + aberration), not the USNO formula;
  * topocentric elevation: Skyfield's wgs84 observer and ITRS frame;
  * event search: 10 s sampling + local-maximum refinement + bisection to 1 ms, written here.
Only the SGP4 element inputs are shared (fed identically: same mean elements to sgp4init, or the
same TLE), because comparing two propagations of *different* orbits would be meaningless.

Run:  validation/.venv/bin/python validation/reference_python/generate_orbit_fixtures.py
Writes validation/golden/orbit-xcheck-<case>.json. DE421 is downloaded to validation/.cache.
"""
import datetime as _dt
import json
import math
import os
import platform
import sys

import numpy as np
import sgp4
import skyfield
from sgp4.api import WGS72, Satrec
from skyfield.api import EarthSatellite, Loader, wgs84

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)  # satsheet/validation
CACHE = os.path.join(ROOT, ".cache")
OUT = os.path.join(ROOT, "golden")
os.makedirs(CACHE, exist_ok=True)
load = Loader(CACHE)
ts = load.timescale()
eph = load("de421.bsp")
EARTH, SUN = eph["earth"], eph["sun"]

R_E = 6378.137          # km, WGS-84 equatorial radius (spherical Earth for shadow tests)
R_S = 695700.0          # km, IAU 2015 nominal solar radius
MU = 398600.4418        # km^3/s^2 (used only to turn altitude into SGP4 mean motion)
J2 = 1.08262668e-3
TROPICAL_YEAR_DAYS = 365.2421897
TT_MINUS_UTC = 69.184

STATION = {"id": "chicago", "name": "Chicago (UChicago campus)", "latDeg": 41.79, "lonDeg": -87.60, "altM": 200.0, "minElevationDeg": 10.0}
ECLIPSE_DAYS = 2
PASS_DAYS = 7
SAMPLE_S = 10.0
TOL_S = 1e-3

# ISS element set fetched once from CelesTrak (GP, 2026-12-21) and frozen here.
ISS_TLE = (
    "1 25544U 98067A   26355.57619859  .00004169  00000+0  81143-4 0  9991",
    "2 25544  51.6323  92.6251 0006942 152.4222 207.7137 15.49941858600801",
)

# Real element sets for well-known small satellites, fetched once from CelesTrak GP on 2026-12-22 and frozen here.
CUTE1_TLE = (
    "1 27844U 03031E   26355.80361569  .00000127  00000+0  73924-4 0  9999",
    "2 27844  98.6740   2.0222 0009602   7.2138 352.9177 14.24431526218385",
)
KNACKSAT2_OMM = {"OBJECT_NAME": "KNACKSAT-2", "OBJECT_ID": "1998-067YA", "EPOCH": "2026-12-20T05:48:00.230976", "MEAN_MOTION": 15.9239551, "ECCENTRICITY": 0.00031294, "INCLINATION": 51.6186, "RA_OF_ASC_NODE": 62.4846, "ARG_OF_PERICENTER": 332.2124, "MEAN_ANOMALY": 27.8715, "EPHEMERIS_TYPE": 0, "CLASSIFICATION_TYPE": "U", "NORAD_CAT_ID": 67683, "ELEMENT_SET_NO": 999, "REV_AT_EPOCH": 4953, "BSTAR": 0.00046407632, "MEAN_MOTION_DOT": 0.00158016, "MEAN_MOTION_DDOT": 2.0511552e-05}
QB50P1_OMM = {"OBJECT_NAME": "QB50P1", "OBJECT_ID": "2014-033R", "EPOCH": "2026-12-21T19:56:31.858656", "MEAN_MOTION": 15.20643465, "ECCENTRICITY": 0.000708, "INCLINATION": 98.087, "RA_OF_ASC_NODE": 20.4144, "ARG_OF_PERICENTER": 309.5121, "MEAN_ANOMALY": 50.5486, "EPHEMERIS_TYPE": 0, "CLASSIFICATION_TYPE": "U", "NORAD_CAT_ID": 40025, "ELEMENT_SET_NO": 999, "REV_AT_EPOCH": 68152, "BSTAR": 0.00014504, "MEAN_MOTION_DOT": 3.105e-05, "MEAN_MOTION_DDOT": 0}

CASES = [
    {"id": "elem-500-51.6-raan0", "title": "500 km circular, 51.6 deg, RAAN 0", "alt": 500, "e": 0.0, "i": 51.6, "raan": 0.0, "argp": 0.0, "ma": 0.0,
     "epoch": "2026-12-21T00:00:00Z", "start": "2026-12-21T00:00:00Z"},
    {"id": "elem-500-51.6-raan90", "title": "500 km circular, 51.6 deg, RAAN 90", "alt": 500, "e": 0.0, "i": 51.6, "raan": 90.0, "argp": 0.0, "ma": 0.0,
     "epoch": "2026-12-21T00:00:00Z", "start": "2026-12-21T00:00:00Z"},
    {"id": "elem-400-51.6-raan270", "title": "400 km circular, 51.6 deg, RAAN 270", "alt": 400, "e": 0.0, "i": 51.6, "raan": 270.0, "argp": 0.0, "ma": 0.0,
     "epoch": "2026-12-21T00:00:00Z", "start": "2026-12-21T00:00:00Z"},
    {"id": "elem-550-sso-ltan1030", "title": "550 km sun-synchronous, LTAN 10:30", "alt": 550, "e": 0.0, "ltan": 10.5, "argp": 0.0, "ma": 0.0,
     "epoch": "2026-12-21T00:00:00Z", "start": "2026-12-21T00:00:00Z"},
    {"id": "elem-500-45-raan200", "title": "500 km circular, 45 deg, RAAN 200", "alt": 500, "e": 0.0, "i": 45.0, "raan": 200.0, "argp": 0.0, "ma": 0.0,
     "epoch": "2026-12-21T00:00:00Z", "start": "2026-12-21T00:00:00Z"},
    {"id": "elem-ecc-1200-63.4", "title": "Eccentric: a = R+1200 km, e = 0.05, 63.4 deg", "alt": 1200, "e": 0.05, "i": 63.4, "raan": 30.0, "argp": 270.0, "ma": 10.0,
     "epoch": "2026-12-21T00:00:00Z", "start": "2026-12-21T00:00:00Z"},
    {"id": "tle-iss", "title": "ISS (ZARYA) real TLE, epoch 2026-12-21 13:49 UTC", "tle": ISS_TLE,
     "start": "2026-12-21T14:00:00Z"},
    {"id": "tle-cute1", "title": "CUTE-1 (CO-55, Tokyo Tech 1U, 2003) real TLE, ~800 km SSO", "tle": CUTE1_TLE, "name": "CUTE-1 (CO-55)",
     "start": "2026-12-22T00:00:00Z"},
    {"id": "omm-qb50p1", "title": "QB50P1 (2U, 2014) real OMM, ~600 km SSO", "omm": QB50P1_OMM, "start": "2026-12-22T00:00:00Z"},
    {"id": "omm-knacksat2", "title": "KNACKSAT-2 (ISS-deployed, decaying ~270 km) real OMM", "omm": KNACKSAT2_OMM, "start": "2026-12-20T06:00:00Z"},
]


def iso_to_jd(iso):
    d = _dt.datetime.fromisoformat(iso.replace("Z", "+00:00"))
    epoch = _dt.datetime(1970, 1, 1, tzinfo=_dt.timezone.utc)
    return (d - epoch).total_seconds() / 86400.0 + 2440587.5


def jd_to_iso(jd):
    secs = (jd - 2440587.5) * 86400.0
    d = _dt.datetime(1970, 1, 1, tzinfo=_dt.timezone.utc) + _dt.timedelta(seconds=secs)
    return d.isoformat(timespec="microseconds").replace("+00:00", "Z")


def mean_sun_ra_deg(jd_utc):
    """USNO mean longitude of the Sun = RA of the mean Sun (same convention Satsheet documents)."""
    n = jd_utc + TT_MINUS_UTC / 86400.0 - 2451545.0
    return (280.459 + 0.98564736 * n) % 360.0


def sso_inclination_deg(a, e):
    n = math.sqrt(MU / a ** 3)
    p = a * (1 - e * e)
    rate = 2 * math.pi / (TROPICAL_YEAR_DAYS * 86400.0)
    return math.degrees(math.acos(-rate / (1.5 * n * J2 * (R_E / p) ** 2)))


def make_sat(case):
    if "omm" in case:
        from sgp4 import omm as _omm
        s = Satrec()
        _omm.initialize(s, {k: str(v) for k, v in case["omm"].items()})
        return s, {"source": "omm (python-sgp4 sgp4.omm.initialize)", "omm": case["omm"]}
    if "tle" in case:
        s = Satrec.twoline2rv(*case["tle"], WGS72)
        return s, {"source": "tle", "line1": case["tle"][0], "line2": case["tle"][1]}
    a = R_E + case["alt"]
    n_rad_min = math.sqrt(MU / a ** 3) * 60.0
    epoch_jd = iso_to_jd(case["epoch"])
    if "ltan" in case:
        inc = sso_inclination_deg(a, case["e"])
        raan = (mean_sun_ra_deg(epoch_jd) + (case["ltan"] - 12.0) * 15.0) % 360.0
    else:
        inc, raan = case["i"], case["raan"]
    s = Satrec()
    s.sgp4init(WGS72, "i", 0, epoch_jd - 2433281.5, 0.0, 0.0, 0.0, case["e"],
               math.radians(case["argp"]), math.radians(inc), math.radians(case["ma"]), n_rad_min, math.radians(raan))
    fed = {"source": "sgp4init", "gravity": "WGS72", "opsmode": "i", "epochJd": epoch_jd, "noKozaiRadPerMin": n_rad_min,
           "meanMotionRevPerDay": n_rad_min * 1440 / (2 * math.pi), "eccentricity": case["e"], "inclinationDeg": inc,
           "raanDeg": raan, "argPerigeeDeg": case["argp"], "meanAnomalyDeg": case["ma"], "bstar": 0.0}
    return s, fed


def orbit_spec(case, fed, days, model):
    an = {"startUtc": case["start"], "durationDays": days, "missionDays": 30, "shadowModel": model}
    if "omm" in case:
        return {"source": "omm", "omm": case["omm"], "noradId": case["omm"]["NORAD_CAT_ID"], "analysis": an}
    if "tle" in case:
        return {"source": "tle", "tle": {"line1": case["tle"][0], "line2": case["tle"][1], "name": case.get("name", "ISS (ZARYA)")}, "analysis": an}
    el = {"altitudeKm": case["alt"], "eccentricity": case["e"], "inclinationDeg": case.get("i", 0.0), "raanDeg": case.get("raan", 0.0),
          "argPerigeeDeg": case["argp"], "meanAnomalyDeg": case["ma"], "epoch": case["epoch"]}
    if "ltan" in case:
        el["ssoLtanHours"] = case["ltan"]
    return {"source": "elements", "elements": el, "analysis": an}


# ---------------------------------------------------------------- shadow functions (g > 0: in shadow)
def shadow_g(model, r, s):
    """r, s: (3, N) km geocentric GCRS satellite and apparent Sun positions."""
    if model == "cylindrical":
        sh = s / np.linalg.norm(s, axis=0)
        p = np.sum(r * sh, axis=0)
        perp = np.sqrt(np.maximum(0.0, np.sum(r * r, axis=0) - p * p))
        return np.where(p < 0, R_E - perp, R_E - perp - p)
    d = s - r
    dn = np.linalg.norm(d, axis=0)
    rn = np.linalg.norm(r, axis=0)
    a = np.arcsin(R_S / dn)
    b = np.arcsin(R_E / rn)
    c = np.arccos(np.clip(np.sum(-r * d, axis=0) / (rn * dn), -1, 1))
    if model == "conical-umbra":
        return b - a - c
    if model == "conical-penumbra":
        return a + b - c
    raise ValueError(model)


class Ctx:
    def __init__(self, sat, jd0):
        self.sat = sat
        self.jd0 = jd0
        self.obs = wgs84.latlon(STATION["latDeg"], STATION["lonDeg"], elevation_m=STATION["altM"])

    def t(self, secs):
        secs = np.atleast_1d(np.asarray(secs, dtype=float))
        # UTC Julian date -> Skyfield Time (Skyfield handles leap seconds / TT / UT1 itself)
        return ts.utc(2000, 1, 1.5 + (self.jd0 - 2451545.0) + secs / 86400.0)

    def shadow(self, model, secs):
        t = self.t(secs)
        r = self.sat.at(t).position.km
        s = EARTH.at(t).observe(SUN).apparent().position.km
        return shadow_g(model, r, s)

    def elev(self, secs):
        t = self.t(secs)
        alt, _, _ = (self.sat - self.obs).at(t).altaz()
        return alt.degrees

    def sun_elev_at_station(self, secs):
        t = self.t(secs)
        alt, _, _ = (EARTH + self.obs).at(t).observe(SUN).apparent().altaz()
        return alt.degrees


def bisect(f, lo, hi, lo_inside):
    while hi - lo > TOL_S:
        m = 0.5 * (lo + hi)
        if (f(m) > 0) == lo_inside:
            lo = m
        else:
            hi = m
    return 0.5 * (lo + hi)


def golden_max(f, lo, hi, tol=TOL_S):
    g = (math.sqrt(5) - 1) / 2
    a, b = lo, hi
    c, d = b - g * (b - a), a + g * (b - a)
    fc, fd = f(c), f(d)
    while b - a > tol:
        if fc > fd:
            b, d, fd = d, c, fc
            c = b - g * (b - a)
            fc = f(c)
        else:
            a, c, fc = c, d, fd
            d = a + g * (b - a)
            fd = f(d)
    t = 0.5 * (a + b)
    return t, f(t)


def find_windows(fvec, T):
    """Windows where f > 0 on [0, T]; fvec maps an array of seconds to values."""
    ts_ = np.arange(0.0, T + 1e-9, SAMPLE_S)
    if ts_[-1] < T:
        ts_ = np.append(ts_, T)
    v = fvec(ts_)
    f = lambda x: float(fvec(np.array([x]))[0])
    roots = []
    inside = v > 0
    for k in np.nonzero(inside[:-1] != inside[1:])[0]:
        roots.append((bisect(f, ts_[k], ts_[k + 1], bool(inside[k])), not inside[k]))
    for k in range(1, len(v) - 1):
        if v[k] <= 0 and v[k] > v[k - 1] and v[k] >= v[k + 1]:
            tm, fm = golden_max(f, ts_[k - 1], ts_[k + 1])
            if fm > 0:
                roots.append((bisect(f, ts_[k - 1], tm, False), True))
                roots.append((bisect(f, tm, ts_[k + 1], True), False))
    roots.sort()
    out, cur, start, clipped = [], bool(inside[0]), 0.0, bool(inside[0])
    for t, rising in roots:
        if rising and not cur:
            cur, start, clipped = True, t, False
        elif not rising and cur:
            cur = False
            out.append({"startSec": start, "endSec": t, "startClipped": clipped, "endClipped": False})
    if cur:
        out.append({"startSec": start, "endSec": T, "startClipped": clipped, "endClipped": True})
    return out


def run_case(case):
    sat_rec, fed = make_sat(case)
    sat = EarthSatellite.from_satrec(sat_rec, ts)
    jd0 = iso_to_jd(case["start"])
    ctx = Ctx(sat, jd0)
    t0 = ctx.t(0.0)
    ut1_utc = float(np.atleast_1d(t0.dut1)[0])

    eclipse = {}
    for model in ("cylindrical", "conical-umbra", "conical-penumbra"):
        wins = find_windows(lambda s, m=model: ctx.shadow(m, s), ECLIPSE_DAYS * 86400.0)
        eclipse[model] = [dict(w, start=jd_to_iso(jd0 + w["startSec"] / 86400), end=jd_to_iso(jd0 + w["endSec"] / 86400),
                               durationSec=w["endSec"] - w["startSec"]) for w in wins]

    mask = STATION["minElevationDeg"]
    T = PASS_DAYS * 86400.0
    wins = find_windows(lambda s: ctx.elev(s) - mask, T)
    passes = []
    for w in wins:
        tca, maxel = golden_max(lambda x: float(ctx.elev(np.array([x]))[0]), w["startSec"], w["endSec"], 0.01)
        passes.append(dict(w, aos=jd_to_iso(jd0 + w["startSec"] / 86400), los=jd_to_iso(jd0 + w["endSec"] / 86400),
                           tca=jd_to_iso(jd0 + tca / 86400), tcaSec=tca, maxElevationDeg=maxel, durationSec=w["endSec"] - w["startSec"],
                           sunElevAtStationDeg=float(ctx.sun_elev_at_station(np.array([tca]))[0])))
    # Skyfield's own find_events, as a count cross-check of the hand-written search above.
    tt, ev = sat.find_events(ctx.obs, ctx.t(0.0)[0], ctx.t(T)[0], altitude_degrees=mask)
    n_rise = int(np.sum(ev == 0))
    n_set = int(np.sum(ev == 2))

    # mean altitude (time-average of |r| - R over the first day, 10 s)
    tt_ = np.arange(0, 86400.0, SAMPLE_S)
    rr = np.linalg.norm(sat.at(ctx.t(tt_)).position.km, axis=0)

    return {
        "id": f"orbit-xcheck-{case['id']}",
        "title": case["title"],
        "provenance": {
            "generator": "validation/reference_python/generate_orbit_fixtures.py",
            "generatedAtUtc": _dt.datetime.now(_dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
            "python": platform.python_version(),
            "sgp4": sgp4.__version__,
            "skyfield": skyfield.__version__,
            "numpy": np.__version__,
            "ephemeris": "JPL DE421 (de421.bsp)",
            "sgp4Accelerated": bool(sgp4.api.accelerated),
            "ut1MinusUtcSecAtStart": ut1_utc,
            "models": {
                "propagation": "python-sgp4 (Vallado C++), WGS72, opsmode 'i'; TEME->GCRS by Skyfield (IAU 2000A/2006, bundled IERS UT1, no polar motion)",
                "sun": "DE421 apparent geocentric Sun (light time + aberration), Skyfield",
                "shadow": "spherical Earth R=6378.137 km, R_sun=695700 km; cylindrical (behind Earth & within R of Sun axis), conical umbra (c < b-a), conical penumbra (c < a+b)",
                "elevation": "Skyfield wgs84 topocentric altitude, geometric (no refraction)",
                "search": f"{SAMPLE_S:.0f} s sampling + local-maximum golden-section refinement + bisection to {TOL_S*1000:.0f} ms",
            },
        },
        "satelliteInput": fed,
        "orbitSpecEclipse": orbit_spec(case, fed, ECLIPSE_DAYS, "cylindrical"),
        "orbitSpecPasses": orbit_spec(case, fed, PASS_DAYS, "conical-umbra"),
        "station": STATION,
        "meanAltitudeKmDay1": float(np.mean(rr) - R_E),
        "eclipse": {"windowStartUtc": case["start"], "durationDays": ECLIPSE_DAYS, "events": eclipse},
        "passes": {"windowStartUtc": case["start"], "durationDays": PASS_DAYS, "maskDeg": mask, "list": passes,
                   "skyfieldFindEvents": {"rises": n_rise, "sets": n_set}},
        "tolerances": {"eclipseEdgeSec": 2.0, "eclipseDurationSec": 2.0, "passEdgeSec": 2.0, "maxElevationDeg": 0.1, "passCount": 0},
    }


def main():
    only = set(sys.argv[1:])
    for case in CASES:
        if only and case["id"] not in only:
            continue
        res = run_case(case)
        path = os.path.join(OUT, f"{res['id']}.json")
        with open(path, "w") as fh:
            json.dump(res, fh, indent=1)
        ev = res["eclipse"]["events"]
        print(f"{res['id']}: eclipses cyl={len(ev['cylindrical'])} umbra={len(ev['conical-umbra'])} pen={len(ev['conical-penumbra'])}; "
              f"passes={len(res['passes']['list'])} (find_events rises={res['passes']['skyfieldFindEvents']['rises']}); "
              f"UT1-UTC={res['provenance']['ut1MinusUtcSecAtStart']:.3f}s -> {path}")


if __name__ == "__main__":
    main()
