import math, numpy as np
R=6378.137; MU=398600.4418; J2=1.08262668e-3
def sun(jd):
    n=jd-2451545.0; g=math.radians((357.529+0.98560028*n)%360); q=(280.459+0.98564736*n)%360
    L=math.radians(q+1.915*math.sin(g)+0.020*math.sin(2*g)); e=math.radians(23.439-3.6e-7*n)
    return np.array([math.cos(L), math.cos(e)*math.sin(L), math.sin(e)*math.sin(L)])
def fe(h,b):
    x=math.sqrt(h*h+2*R*h)/((R+h)*math.cos(b)); return math.acos(x)/math.pi if x<=1 else 0
def run(h,inc,raan0=None,ltan=None,days=365):
    a=R+h; n=math.sqrt(MU/a**3); inc_r=math.radians(inc)
    rate=-1.5*n*J2*(R/a)**2*math.cos(inc_r)  # rad/s
    jd0=2461395.5; betas=[]; fes=[]
    for d in np.arange(0,days,0.25):
        jd=jd0+d; s=sun(jd)
        if ltan is not None:
            ra_sun=math.atan2(s[1],s[0]); raan=ra_sun+math.radians((ltan-12)*15)
        else:
            raan=math.radians(raan0)+rate*d*86400
        hn=np.array([math.sin(raan)*math.sin(inc_r), -math.cos(raan)*math.sin(inc_r), math.cos(inc_r)])
        b=math.asin(np.dot(hn,s)); betas.append(math.degrees(b)); fes.append(fe(h,b))
    betas=np.array(betas); fes=np.array(fes); P=2*math.pi*math.sqrt(a**3/MU)/60
    print(f"h={h} i={inc} {'LTAN '+str(ltan) if ltan is not None else 'RAAN0 '+str(raan0)}: beta range {betas.min():.1f}..{betas.max():.1f} deg; eclipse frac min {fes.min():.3f} mean {fes.mean():.3f} max {fes.max():.3f}; max eclipse {fes.max()*P:.1f} min; days with no eclipse {np.sum(fes==0)*0.25:.0f}/365")
run(500,51.6,raan0=0); run(450,45,raan0=0); run(550,51.6,raan0=0)
for lt in (6,18,10.5,13.5,22.5): run(550,97.59,ltan=lt)
