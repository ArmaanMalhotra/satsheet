#!/usr/bin/env python3
"""
Independent reference for imaging-target access (Satsheet src/orbit/targets.ts).
Access = off-nadir angle (geocentric nadir, Skyfield GCRS geometry) <= max AND satellite above the target's
horizon AND (optionally) DE421 apparent Sun elevation at the target > minimum. Same window search as
generate_orbit_fixtures.py. Writes validation/golden/orbit-xcheck-targets.json.
"""
import json
import os
import sys

import numpy as np
from skyfield.api import EarthSatellite, wgs84

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import generate_orbit_fixtures as G  # noqa: E402

DAYS = 14
CASES = [
    ("elem-500-51.6-raan0", [
        {"id": "chi", "name": "Chicago (daylight, 50 deg off-nadir)", "latDeg": 41.88, "lonDeg": -87.63, "maxOffNadirDeg": 50.0, "minSunElevationDeg": 10.0},
        {"id": "chi-any", "name": "Chicago (any light, 35 deg off-nadir)", "latDeg": 41.88, "lonDeg": -87.63, "maxOffNadirDeg": 35.0, "minSunElevationDeg": None},
        {"id": "nbo", "name": "Nairobi (any light, 45 deg off-nadir)", "latDeg": -1.29, "lonDeg": 36.82, "maxOffNadirDeg": 45.0, "minSunElevationDeg": None},
    ]),
    ("elem-550-sso-ltan1030", [
        {"id": "sah", "name": "Sahara (daylight, 40 deg off-nadir)", "latDeg": 23.4, "lonDeg": 25.7, "maxOffNadirDeg": 40.0, "minSunElevationDeg": 0.0},
    ]),
]


def main():
    out = {"id": "orbit-xcheck-targets", "provenance": None, "cases": []}
    for case_id, targets in CASES:
        case = next(c for c in G.CASES if c["id"] == case_id)
        rec, fed = G.make_sat(case)
        sat = EarthSatellite.from_satrec(rec, G.ts)
        jd0 = G.iso_to_jd(case["start"])
        ctx = G.Ctx(sat, jd0)
        res_targets = []
        for tg in targets:
            topo = wgs84.latlon(tg["latDeg"], tg["lonDeg"], elevation_m=0.0)

            def g(secs, tg=tg, topo=topo):
                t = ctx.t(secs)
                r = sat.at(t).position.km
                p = topo.at(t).position.km
                los = p - r
                cosang = np.sum(-r * los, axis=0) / (np.linalg.norm(r, axis=0) * np.linalg.norm(los, axis=0))
                eta = np.degrees(np.arccos(np.clip(cosang, -1, 1)))
                elev = (sat - topo).at(t).altaz()[0].degrees
                v = np.minimum(tg["maxOffNadirDeg"] - eta, elev)
                if tg["minSunElevationDeg"] is not None:
                    sun_el = (G.EARTH + topo).at(t).observe(G.SUN).apparent().altaz()[0].degrees
                    v = np.minimum(v, sun_el - tg["minSunElevationDeg"])
                return v

            wins = G.find_windows(g, DAYS * 86400.0)
            res_targets.append({"target": tg, "accesses": [dict(w, start=G.jd_to_iso(jd0 + w["startSec"] / 86400), end=G.jd_to_iso(jd0 + w["endSec"] / 86400)) for w in wins]})
            print(case_id, tg["id"], len(wins), "accesses")
        out["cases"].append({"caseId": case_id, "orbitSpec": G.orbit_spec(case, fed, DAYS, "conical-umbra"), "satelliteInput": fed, "targets": res_targets})
    out["provenance"] = {"generator": "validation/reference_python/generate_target_fixtures.py", "skyfield": G.skyfield.__version__, "sgp4": G.sgp4.__version__,
                         "ephemeris": "JPL DE421", "nadir": "geocentric (-r_sat)", "elevation": "geometric, no refraction", "search": "10 s sampling + golden-section + bisection to 1 ms"}
    out["tolerances"] = {"edgeSec": 2.0, "count": 0}
    with open(os.path.join(G.OUT, "orbit-xcheck-targets.json"), "w") as fh:
        json.dump(out, fh, indent=1)


if __name__ == "__main__":
    main()
