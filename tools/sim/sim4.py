"""Battle sim with Super meter (5 landed hits) and status effects.
Time unit: 1 second = 5 units (an SPD-20 pet acts once per second)."""
import random, json, copy, sys

K = 50
SEC = 5.0
TRAIT = {"Seimbang": dict(crit=0.15), "Penyerang": dict(crit=0.30), "Lincah": dict(dodge=0.15),
         "Kebal": dict(block=2), "Pejuang": dict(rage=1.5), "Penghentam": dict(pierce=0.5)}

# Super definitions. mult = damage multiplier of the super hit itself.
SUPER = {
    "Racun":    dict(mult=1.5, dot=0.03, dur=5),            # 3% maxHP / s
    "Akar":     dict(mult=1.8, slow=0.40, dur=2),           # SPD -40%
    "Ombak":    dict(mult=1.8, push=40),                    # target gauge -40
    "Basah":    dict(mult=1.5, defdown=0.20, dur=4),        # DEF -20%
    "Terbakar": dict(mult=1.5, dot=0.02, atkdown=0.10, dur=4),
    "Asap":     dict(mult=1.5, blind=0.25, dur=3),          # 25% miss
    "Kaku":     dict(mult=1.6, push=60),                    # stun ~0.6 action
    "Cas":      dict(mult=1.5, thorns=0.02, dur=4),         # 2% own maxHP per attack
    "Silau":    dict(mult=1.5, blind=0.30, dur=3),
    "Bayang":   dict(mult=1.2, invuln=0.5, autocrit=True),    # self: dodge everything 1s, super crits
}
TUNE = {}
GETHIT = 0.5
ARCHF = {}  # filled by tuner: per-super mult override

class F:
    def __init__(s, st):
        s.st = st; s.hp = st["hp"]; s.g = random.uniform(0, 100); s.hits = 0
        s.eff = {}      # name -> (until_time, params)
        s.immune = {}   # name -> until_time
        s.invuln_until = -1

def has(f, t, k):
    return k in f.eff and f.eff[k][0] > t

def spd(f, t):
    v = f.st["spd"]
    if has(f, t, "Akar"): v *= 1 - SUPER["Akar"]["slow"]
    return v

def apply_status(src, dst, name, t):
    p = SUPER[name]
    if "dur" not in p: return
    if dst.immune.get(name, -1) > t: return
    dur = p["dur"] * (0.5 if dst.st["arch"] == "Kebal" else 1.0)
    dst.eff[name] = (t + dur * SEC, p)
    dst.immune[name] = t + (dur + 3) * SEC

def hit(a, d, t, emult, sup=None):
    if d.invuln_until > t: return 0.0, False
    tr = a.st; td = d.st
    miss = 0.0
    for k in ("Asap", "Silau"):
        if has(a, t, k): miss = max(miss, SUPER[k]["blind"])
    if random.random() < miss: return 0.0, False
    if sup is None and random.random() < td.get("dodge", 0): return 0.0, False
    df = d.st["df"] * (1 - tr.get("pierce", 0))
    if has(d, t, "Basah"): df *= 1 - SUPER["Basah"]["defdown"]
    atk = a.st["atk"] * (tr.get("rage", 1) if a.hp < 0.35 * a.st["hp"] else 1)
    if has(a, t, "Terbakar"): atk *= 1 - SUPER["Terbakar"]["atkdown"]
    x = atk * K / (K + df) * random.uniform(0.85, 1.15) * emult
    crit = tr.get("crit", 0.10)
    if sup is not None:
        x *= TUNE.get(sup, SUPER[sup]["mult"]) * ARCHF.get(a.st["arch"], 1.0)
        if SUPER[sup].get("autocrit"): crit = 1.0
    if random.random() < crit: x *= 1.5
    return max(1.0, x - td.get("block", 0)), True

def battle(A, B, ea=1.0, eb=1.0, limit_t=60 * SEC):
    a, b = F(A), F(B); t = 0.0; last = {id(a): 0.0, id(b): 0.0}
    while t < limit_t:
        sa, sb = spd(a, t), spd(b, t)
        ta, tb = (100 - a.g) / sa, (100 - b.g) / sb
        dt = min(ta, tb)
        # damage over time for elapsed dt
        for f in (a, b):
            for k in ("Racun", "Terbakar"):
                if has(f, t, k):
                    end = min(t + dt, f.eff[k][0])
                    f.hp -= f.st["hp"] * SUPER[k]["dot"] * max(0, end - t) / SEC
        t += dt; a.g += sa * dt; b.g += sb * dt
        if a.hp <= 0 or b.hp <= 0: break
        if a.g >= 100 - 1e-9: att, dfn, em = a, b, ea
        else: att, dfn, em = b, a, eb
        att.g -= 100
        if has(att, t, "Cas"): att.hp -= att.st["hp"] * SUPER["Cas"]["thorns"]
        sup = None
        if att.hits >= 5:
            sup = att.st["super"]; att.hits = 0
        dmg, landed = hit(att, dfn, t, em, sup)
        dfn.hp -= dmg
        if landed and sup is None: att.hits += 1
        if landed and dmg > 0: dfn.hits += GETHIT
        if sup is not None:
            p = SUPER[sup]
            if landed and "push" in p:
                if dfn.immune.get(sup, -1) <= t:
                    dfn.g -= p["push"] * (0.5 if dfn.st["arch"] == "Kebal" else 1.0)
                    dfn.immune[sup] = t + 3 * SEC
            if sup == "Bayang":
                att.invuln_until = t + SUPER["Bayang"]["invuln"] * SEC
            elif landed:
                apply_status(att, dfn, sup, t)
        if a.hp <= 0 or b.hp <= 0: break
    if a.hp <= 0 and b.hp <= 0: return 0.5
    if b.hp <= 0: return 1.0
    if a.hp <= 0: return 0.0
    return 1.0 if a.hp / A["hp"] > b.hp / B["hp"] else 0.0

ASSIGN = {
 "Kumbattle":"Akar","Kumbawood":"Akar","Kupuqueen":"Racun","Ulatchonky":"Racun","Rafflezilla":"Akar","Toxishroom":"Racun","Pokokwalk":"Akar","Mossmoy":"Akar",
 "Samudrake":"Ombak","Penyushield":"Basah","Buntalblast":"Ombak","Buntalbloat":"Basah","Kerangtank":"Basah","Kerangcrack":"Ombak","Siputiron":"Basah","Bakaugard":"Ombak",
 "Infernaga":"Terbakar","Nagabara":"Terbakar","Lavawak":"Terbakar","Biawarang":"Asap","Arangster":"Terbakar","Ashkadal":"Asap","Chimnecak":"Asap","Abuboo":"Asap",
 "Thundawali":"Kaku","Elangstorm":"Kaku","Harimauvolt":"Kaku","Lazymusang":"Cas","Kalongzap":"Cas","Dizzykalong":"Cas","Champayam":"Cas","Thunderayam":"Kaku",
 "Eclipsakti":"Silau","Bluepelita":"Silau","Kucingnova":"Bayang","Sleepykucing":"Bayang","Shadowlayang":"Bayang","Topengcrack":"Silau","Bayangknight":"Bayang","Nightloom":"Silau",
}
BEATS = {"Splash": "Ember", "Ember": "Leafy", "Leafy": "Zap", "Zap": "Moonlit", "Moonlit": "Splash"}

def roster():
    rows = json.load(open("roster.json"))
    dew = []
    for r in rows:
        if r["stage"] != "Dewasa": continue
        r = dict(r); r["super"] = ASSIGN[r["name"]]
        if r["egg"] == "Moonlit": r["dodge_bonus"] = 0.08
        dew.append(r)
    return dew

def league(dew, N=200, seed=1):
    random.seed(seed)
    res = {r["name"]: [0, 0] for r in dew}
    for i, a in enumerate(dew):
        for b in dew[i + 1:]:
            ea = 1.1 if BEATS[a["egg"]] == b["egg"] else 1.0
            eb = 1.1 if BEATS[b["egg"]] == a["egg"] else 1.0
            w = sum(battle(a, b, ea, eb) for _ in range(N))
            res[a["name"]][0] += w; res[a["name"]][1] += N
            res[b["name"]][0] += N - w; res[b["name"]][1] += N
    return {k: v[0] / v[1] for k, v in res.items()}

def by_super(dew, wr):
    out = {}
    for r in dew: out.setdefault(r["super"], []).append(wr[r["name"]])
    return {k: sum(v) / len(v) for k, v in out.items()}

if __name__ == "__main__":
    dew = roster()
    if len(sys.argv) > 1: TUNE.update(json.loads(sys.argv[1]))
    wr = league(dew, N=int(sys.argv[2]) if len(sys.argv) > 2 else 150)
    v = sorted(wr.values())
    print(f"all: {v[0]*100:.0f}-{v[-1]*100:.0f}%  avg {sum(v)/len(v)*100:.0f}")
    for k, x in sorted(by_super(dew, wr).items(), key=lambda z: -z[1]): print(f"  {k:9s} {x*100:.0f}%")
    for r in sorted(dew, key=lambda r: -wr[r["name"]])[:5] + sorted(dew, key=lambda r: wr[r["name"]])[:5]:
        print(f"   {r['name']:13s} {r['arch']:10s} {r['super']:9s} {wr[r['name']]*100:.0f}%")
    json.dump(wr, open("wr_super.json", "w"))
