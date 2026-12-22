import math
R=6378.137; mu=398600.4418
print("h_km beta_deg beta*_deg period_min f_e T_ecl_min")
for h in (400,500,550,600):
    a=R+h; T=2*math.pi*math.sqrt(a**3/mu)/60
    bstar=math.degrees(math.asin(R/a))
    for b in (0,30,45,60,bstar-1):
        x=math.sqrt(h*h+2*R*h)/(a*math.cos(math.radians(b)))
        fe=math.degrees(math.acos(x))/180 if x<=1 else 0.0
        print(f"{h} {b:6.2f} {bstar:6.2f} {T:7.3f} {fe:.5f} {fe*T:7.3f}")
