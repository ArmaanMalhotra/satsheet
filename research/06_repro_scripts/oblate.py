import math, numpy as np, sys
from skyfield.api import load, EarthSatellite
from sgp4.api import Satrec, WGS72
ts=load.timescale(); eph=load(sys.argv[1]); earth,sun=eph['earth'],eph['sun']
R_E=6378.137; F=1/298.257223563; R_P=R_E*(1-F); MU=398600.4418; jd0=2461395.5
def make_sat(h,inc,raan):
    a=R_E+h; n=math.sqrt(MU/a**3)*60
    s=Satrec(); s.sgp4init(WGS72,'i',99999,jd0-2433281.5,0,0,0,1e-7,0,math.radians(inc),0,n,math.radians(raan)); return s
def cyl(r,rs):
    sh=rs/np.linalg.norm(rs,axis=0); p=np.sum(r*sh,axis=0); perp=np.linalg.norm(r-p*sh,axis=0); return (p<0)&(perp<R_E)
def durs(m):
    e=np.diff(m.astype(int)); s=np.where(e==1)[0]; t=np.where(e==-1)[0]
    if len(t) and len(s) and t[0]<s[0]: t=t[1:]
    k=min(len(s),len(t)); return (t[:k]-s[:k])
secs=np.arange(0,86400,1.0); t=ts.tt_jd(jd0+69.184/86400+secs/86400)
for h,inc,raan in [(500,97.4,270),(500,51.6,0),(500,51.6,90)]:
    sat=EarthSatellite.from_satrec(make_sat(h,inc,raan),ts)
    r=sat.at(t).position.km; rs=(sun.at(t)-earth.at(t)).position.km
    k=np.array([[1],[1],[R_E/R_P]])  # stretch z: ellipsoid -> sphere (GCRS z ~ Earth axis; ignores precession ~0.3 deg)
    d_s=durs(cyl(r,rs)); d_o=durs(cyl(r*k,rs*k))
    print(f"h={h} i={inc} raan={raan}: spherical mean {d_s.mean():.1f}s, oblate(cyl) mean {d_o.mean():.1f}s, diff {d_s.mean()-d_o.mean():.1f}s (max per-orbit diff {np.max(np.abs(d_s[:len(d_o)]-d_o[:len(d_s)])):.0f}s)")
