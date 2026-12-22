import math, numpy as np, sys
from skyfield.api import load, EarthSatellite, wgs84
from sgp4.api import Satrec, WGS72
ts=load.timescale(); eph=load(sys.argv[1])
R_E=6378.137; MU=398600.4418; jd0=2461395.5
def make_sat(h,inc,raan):
    a=R_E+h; n=math.sqrt(MU/a**3)*60
    s=Satrec(); s.sgp4init(WGS72,'i',99999,jd0-2433281.5,0,0,0,1e-7,0,math.radians(inc),0,n,math.radians(raan)); return s
uc=wgs84.latlon(41.7897,-87.5997,180)
days=63
for h,inc in [(500,51.6),(450,45)]:
    sat=EarthSatellite.from_satrec(make_sat(h,inc,0),ts)
    t=ts.utc(2026,12,21,0,0,np.arange(0,days*86400,10.0))
    alt,_,_=(sat-uc).at(t).altaz()
    above=alt.degrees>30
    dark=~sat.at(t).is_sunlit(eph)
    sunalt,_,_=(eph['earth']+uc).at(t).observe(eph['sun']).apparent().altaz()
    gs_night=sunalt.degrees< -12
    ok=above&dark&gs_night
    # count distinct windows
    def windows(m):
        e=np.diff(m.astype(int)); return int((e==1).sum()), m.sum()*10/60
    print(f"h={h} i={inc}, {days} days from 2026-12-21:")
    for name,m in [(">30deg",above),(">30deg & sat in shadow",above&dark),(">30deg & shadow & GS sun<-12deg",ok)]:
        n,mins=windows(m); print(f"   {name:35s} windows {n:4d} ({n/days:.2f}/day) total {mins:7.1f} min ({mins/days:.2f} min/day)")
