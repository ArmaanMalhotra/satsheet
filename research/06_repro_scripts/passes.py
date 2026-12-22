import math, numpy as np, sys
from skyfield.api import load, EarthSatellite, wgs84
from sgp4.api import Satrec, WGS72
ts = load.timescale()
R_E=6378.137; MU=398600.4418; J2=1.08262668e-3
jd0 = 2461395.5
def make_sat(h, inc, raan):
    a=R_E+h; n=math.sqrt(MU/a**3)*60
    s=Satrec(); s.sgp4init(WGS72,'i',99999,jd0-2433281.5,0,0,0,1e-7,0,math.radians(inc),0,n,math.radians(raan)); return s
uc = wgs84.latlon(41.7897, -87.5997, 180)   # UChicago campus approx
t0 = ts.utc(2026,12,21); t1 = ts.utc(2026,12,28)
for h,inc in [(450,51.6),(500,51.6),(550,51.6),(500,45),(500,97.4)]:
    sat = EarthSatellite.from_satrec(make_sat(h,inc,0), ts)
    out=[]
    for mask in (0,10,30):
        tt, ev = sat.find_events(uc, t0, t1, altitude_degrees=mask)
        durs=[]; maxel=[]
        i=0
        while i < len(ev)-2:
            if ev[i]==0 and ev[i+1]==1 and ev[i+2]==2:
                durs.append((tt[i+2]-tt[i])*86400)
                alt,_,_ = (sat-uc).at(tt[i+1]).altaz(); maxel.append(alt.degrees); i+=3
            else: i+=1
        durs=np.array(durs)
        a=R_E+h; P=2*math.pi*math.sqrt(a**3/MU)
        eps=math.radians(mask); eta=math.asin(R_E*math.cos(eps)/a); lam=math.pi/2-eps-eta
        Tmax=P*lam/math.pi
        out.append(f"mask {mask:2d}: {len(durs)/7:4.1f} passes/day, mean {durs.mean()/60:4.1f} min, max {durs.max()/60:4.1f} min (analytic overhead max {Tmax/60:4.1f}), contact {durs.sum()/7/60:5.1f} min/day")
    n=math.sqrt(MU/(R_E+h)**3)
    raan_rate=-1.5*n*J2*(R_E/(R_E+h))**2*math.cos(math.radians(inc))*86400*180/math.pi
    print(f"h={h} i={inc}: RAAN rate {raan_rate:.3f} deg/day; synodic beta cycle ~{360/abs(raan_rate-0.9856):.0f} days")
    for o in out: print("   ",o)
