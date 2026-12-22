import type { LinkResult, OrbitSummary, Project } from '../../model/types';

export function fakeOrbit(over: Partial<OrbitSummary> = {}): OrbitSummary {
  return {
    periodMin: 94.6,
    altitudeKm: 500,
    inclinationDeg: 51.6,
    eclipseFractionMax: 0.378,
    eclipseFractionMean: 0.33,
    eclipseFractionMin: 0.0,
    eclipseDurationMaxMin: 35.8,
    betaMinDeg: -75,
    betaMaxDeg: 75,
    noEclipseDays: 10,
    contactMinPerDay: 32,
    passesPerDay: 4.5,
    maxGapHours: 10,
    model: 'test fixture',
    ...over,
  };
}

/** Plausible link results for every link of a project (test fixture, not computed). */
export function fakeLinks(p: Project, marginDb = 6): LinkResult[] {
  return p.links.map((l) => ({
    linkId: l.id,
    slug: l.slug,
    slantRangeKm: 1700,
    fsplDb: 150,
    eirpDbw: 0,
    gOverTDbK: -15,
    cn0DbHz: 57,
    ebn0Db: 17,
    marginDb,
    items: [],
    warnings: [],
  }));
}
