"""Jalankan liga simulasi dengan angka sebenar dari src/data/supers.json.
Guna: python3 run.py [N]   (N = battle setiap pasangan, lalai 300)"""
import json, sys, os
import sim4
here = os.path.dirname(os.path.abspath(__file__))
data = json.load(open(os.path.join(here, "../../src/data/supers.json")))
sim4.GETHIT = data["meter"]["perHitTaken"]
sim4.TUNE.update({k: v["params"]["mult"] for k, v in data["supers"].items()})
sim4.ARCHF.update(data["archetypeFactor"])
os.chdir(here)
dew = sim4.roster()
wr = sim4.league(dew, N=int(sys.argv[1]) if len(sys.argv) > 1 else 300)
v = sorted(wr.values())
print(f"Kadar menang Dewasa: {v[0]*100:.0f}–{v[-1]*100:.0f}%  purata {sum(v)/len(v)*100:.0f}%  (sasaran 42–57%)")
for k, x in sorted(sim4.by_super(dew, wr).items(), key=lambda z: -z[1]): print(f"  {k:9s} {x*100:.0f}%")
bad = [n for n, x in wr.items() if not 0.42 <= x <= 0.57]
print("OK: semua dalam julat" if not bad else f"LUAR JULAT: {bad}")
