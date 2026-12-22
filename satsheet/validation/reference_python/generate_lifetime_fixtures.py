#!/usr/bin/env python3
"""
Independent cross-check of Satsheet's circular-orbit lifetime integrator.

Same physics (circular-orbit drag decay da/dt = -rho*sqrt(mu*a)/B), different implementation:
  * density from pymsis (NRLMSIS 2.1) evaluated on a FINE 2-km grid with the same global/seasonal/local-time
    averaging as generate_atmosphere_table.py (TS uses a 10-20 km table with log-linear interpolation);
  * lifetime by direct quadrature t = integral B / (rho(h) sqrt(mu (R+h))) dh (trapezoid, 0.1 km), not RK4.
Writes validation/golden/orbit-lifetime-xcheck.json.
"""
import importlib.metadata as md
import json
import os

import numpy as np
import pymsis

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "golden", "orbit-lifetime-xcheck.json")
R_E = 6378.137
MU = 398600.4418e9
YEAR = 365.25 * 86400
LEVELS = {"low": (70.0, 4.0), "moderate": (140.0, 9.0), "high": (220.0, 20.0)}
LATS = np.arange(-87.5, 90, 5.0)
LONS = np.arange(0, 360, 15.0)
DATES = np.array(["2020-03-20T00:00", "2020-06-21T00:00", "2020-09-22T00:00", "2020-12-21T00:00"], dtype="datetime64[m]")
GRID = np.arange(120.0, 802.0, 2.0)

CASES = [
    {"id": "3u-400-moderate", "massKg": 4.0, "dragAreaM2": 0.03, "cd": 2.2, "altitudeKm": 400, "solarActivity": "moderate"},
    {"id": "3u-500-low", "massKg": 4.0, "dragAreaM2": 0.03, "cd": 2.2, "altitudeKm": 500, "solarActivity": "low"},
    {"id": "3u-500-moderate", "massKg": 4.0, "dragAreaM2": 0.03, "cd": 2.2, "altitudeKm": 500, "solarActivity": "moderate"},
    {"id": "3u-500-high", "massKg": 4.0, "dragAreaM2": 0.03, "cd": 2.2, "altitudeKm": 500, "solarActivity": "high"},
    {"id": "6u-550-moderate", "massKg": 8.0, "dragAreaM2": 0.03, "cd": 2.2, "altitudeKm": 550, "solarActivity": "moderate"},
    {"id": "1u-350-high", "massKg": 1.3, "dragAreaM2": 0.01, "cd": 2.2, "altitudeKm": 350, "solarActivity": "high"},
]


def density_grid(f107, ap):
    n = len(DATES)
    out = pymsis.calculate(DATES, LONS, LATS, GRID, f107s=np.full(n, f107), f107as=np.full(n, f107), aps=np.full((n, 7), ap), version=2.1)
    rho = out[..., pymsis.Variable.MASS_DENSITY]
    w = np.cos(np.radians(LATS))[None, None, :, None]
    return (rho * w).sum(axis=(0, 1, 2)) / (w.sum() * n * len(LONS))


def main():
    grids = {k: density_grid(*v) for k, v in LEVELS.items()}
    res = []
    for c in CASES:
        B = c["massKg"] / (c["cd"] * c["dragAreaM2"])
        h = np.arange(120.0, c["altitudeKm"] + 1e-9, 0.1)
        rho = np.exp(np.interp(h, GRID, np.log(grids[c["solarActivity"]])))
        integrand = B / (rho * np.sqrt(MU * (R_E + h) * 1000.0)) * 1000.0  # s per km
        t = float(np.sum(0.5 * (integrand[1:] + integrand[:-1]) * np.diff(h))) / YEAR
        res.append(dict(c, ballisticCoefficientKgM2=B, lifetimeYears=t))
        print(c["id"], f"{t:.3f} yr")
    doc = {
        "id": "orbit-lifetime-xcheck",
        "description": "Circular-orbit lifetime: independent quadrature with a fine NRLMSIS 2.1 global-mean grid (same physics as Satsheet, different implementation).",
        "provenance": {"generator": "validation/reference_python/generate_lifetime_fixtures.py", "pymsis": md.version("pymsis"), "msisVersion": 2.1,
                       "numpy": np.__version__, "levels": {k: {"f107": v[0], "ap": v[1]} for k, v in LEVELS.items()}, "reentryAltitudeKm": 120},
        "toleranceRelative": 0.05,
        "cases": res,
    }
    with open(OUT, "w") as fh:
        json.dump(doc, fh, indent=1)


if __name__ == "__main__":
    main()
