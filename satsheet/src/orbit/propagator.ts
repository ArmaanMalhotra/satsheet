/** SGP4 propagation wrapper and fast topocentric observer (shared by compute, targets). */
import { sgp4, gstime, geodeticToEcf, type SatRec } from 'satellite.js';
import { DEG, RAD, SEC_PER_DAY } from './constants';
import type { BuiltSatellite } from './elements';
import type { Vec3 } from './sun';
import { jdToIso } from './time';

/** SGP4 wrapper with time measured in seconds from a base Julian date. */
export class Propagator {
  readonly satrec: SatRec;
  readonly jd0: number;
  private readonly minOffset: number;
  constructor(sat: BuiltSatellite, jd0: number) {
    this.satrec = sat.satrec;
    this.jd0 = jd0;
    this.minOffset = (jd0 - sat.epochJd) * 1440;
  }
  jd(t: number): number {
    return this.jd0 + t / SEC_PER_DAY;
  }
  /** TEME position (km) at t seconds after jd0. Throws if SGP4 fails (e.g. decay). */
  pos(t: number): Vec3 {
    const r = sgp4(this.satrec, this.minOffset + t / 60);
    if (!r) {
      const why = this.satrec.error === 6 ? 'the orbit has decayed (satellite below the surface)' : `SGP4 error ${this.satrec.error}`;
      throw new Error(`Propagation failed at ${jdToIso(this.jd(t))}: ${why}. Shorten the analysis window or use fresher elements.`);
    }
    return r.position as Vec3;
  }
  gmst(t: number): number {
    return gstime(this.jd(t));
  }
}

/** Observer for fast topocentric elevation (geodetic WGS-84 station, ECF frame). */
export class Observer {
  readonly ecf: Vec3;
  readonly up: Vec3;
  constructor(latDeg: number, lonDeg: number, altM: number) {
    const lat = latDeg * DEG;
    const lon = lonDeg * DEG;
    this.ecf = geodeticToEcf({ latitude: lat, longitude: lon, height: altM / 1000 }) as Vec3;
    this.up = { x: Math.cos(lat) * Math.cos(lon), y: Math.cos(lat) * Math.sin(lon), z: Math.sin(lat) };
  }
  /** Elevation (deg) of an ECF position (km). Geometric, no refraction. */
  elevationDegEcf(x: number, y: number, z: number): number {
    const dx = x - this.ecf.x;
    const dy = y - this.ecf.y;
    const dz = z - this.ecf.z;
    const rho = Math.sqrt(dx * dx + dy * dy + dz * dz);
    return Math.asin((dx * this.up.x + dy * this.up.y + dz * this.up.z) / rho) * RAD;
  }
  /** Elevation (deg) of a TEME/ECI position at Greenwich sidereal angle gmst (rad). */
  elevationDeg(r: Vec3, gmst: number): number {
    const c = Math.cos(gmst);
    const s = Math.sin(gmst);
    return this.elevationDegEcf(r.x * c + r.y * s, -r.x * s + r.y * c, r.z);
  }
}

