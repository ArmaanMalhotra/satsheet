/// <reference lib="webworker" />
/** Ground-station finder off the main thread: one survey, then one plan per provider and one across all of them. */
import { planSites, surveySites, type Need, type Site, type SitePlan } from '../../network';
import type { GroundStation, OrbitSpec } from '../../model/types';

export interface NetworkJob {
  orbit: OrbitSpec;
  sites: Site[];
  own: GroundStation[];
  minElevationDeg: number;
  need: Need;
}
export type NetworkMessage =
  | { ok: true; plans: { provider: string | null; plan: SitePlan }[]; own: SitePlan; sites: { site: Site; minPerDay: number; passesPerDay: number }[] }
  | { ok: false; error: string };

self.onmessage = (ev: MessageEvent<NetworkJob>) => {
  const post = (m: NetworkMessage) => (self as unknown as Worker).postMessage(m);
  try {
    const { orbit, sites, own, minElevationDeg, need } = ev.data;
    const s = surveySites(orbit, sites, own, minElevationDeg);
    const providers = [...new Set(sites.map((x) => x.provider))];
    const plans = [...providers, null].map((provider) => ({ provider, plan: planSites(provider ? s.rows.filter((r) => r.site.provider === provider) : s.rows, s.own, s.T, need) }));
    post({ ok: true, plans, own: planSites([], s.own, s.T, need), sites: s.rows.map(({ site, minPerDay, passesPerDay }) => ({ site, minPerDay, passesPerDay })) });
  } catch (e) {
    post({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
};
