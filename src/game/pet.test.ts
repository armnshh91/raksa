import { describe, expect, it } from "vitest";
import {
  battleCpu, DAYCARE_MAX_MS, daycareLeftMs, inDaycare, pickUpFromDaycare, sendToDaycare, CALL_GRACE_MS, CARE, catchUp, clean, creature, CREATURES, evolve, evolveExpDone, evolveOptions, evolveReady, evolveWaitMs, feed, hatch,
  HEARTS_MAX, HOUR, MAX_CATCHUP_MS, medicine, MINUTE, SICK_THRESHOLD, snack, step, toggleLights, train, wakeUp, tagGame, expMultiplier,
  type PetState,
} from "./pet";
import { ENERGY_MAX, expToNext } from "./rules";

const MY = 480; // UTC+8
/** 12 Dis 2026, 10:00 waktu Malaysia. */
const T0 = Date.UTC(2026, 11, 12, 2, 0);
/** Masa tempatan Malaysia pada hari T0 (boleh lebih 24 untuk hari esok). */
const at = (h: number, m = 0) => Date.UTC(2026, 11, 12, h - 8, m);

const newPet = (egg: "Leafy" | "Ember" | "Splash" | "Zap" | "Moonlit" = "Leafy", t = T0) => hatch(egg, "pet-1", t, MY);

/** Bagi EXP terus untuk ujian level (tanpa jagaan). */
/** Level & EXP tertentu; tahap dianggap sudah lama (lepas tempoh minimum evolve). */
function withExp(s: PetState, level: number, exp: number): PetState {
  return { ...s, level, exp, stageStartedAt: s.lastSeen - 30 * 24 * HOUR };
}

describe("hatch", () => {
  it("telur menetas jadi bayi telur itu, hati penuh", () => {
    const p = newPet("Ember");
    expect(p.species).toBe("sparkcik");
    expect(creature(p.species).stage).toBe("Bayi");
    expect(p).toMatchObject({ level: 1, exp: 0, path: "", hunger: HEARTS_MAX, happy: HEARTS_MAX, energy: ENERGY_MAX, poop: 0 });
  });
});

describe("step: lapar, gembira, tenaga, najis", () => {
  it("lapar turun ikut kadar telur (Ember lebih cepat dari Leafy)", () => {
    const leafy = step(newPet("Leafy"), CARE.Leafy.hungerEveryMin * MINUTE);
    const ember = step(newPet("Ember"), CARE.Leafy.hungerEveryMin * MINUTE);
    expect(leafy.hunger).toBe(HEARTS_MAX - 1);
    expect(ember.hunger).toBeLessThan(leafy.hunger);
  });

  it("hati tidak turun bawah 0", () => {
    const p = step(newPet("Ember"), 10 * HOUR);
    expect(p.hunger).toBe(0);
    expect(p.happy).toBe(0);
  });

  it("tenaga pulih +1 setiap minit (60 sejam) semasa berjaga dan tidak lebih 100", () => {
    expect(step({ ...newPet(), energy: 40 }, 20 * MINUTE).energy).toBeCloseTo(60, 5);
    const p = step({ ...newPet(), energy: 40 }, 2 * HOUR);
    expect(p.energy).toBeCloseTo(100, 5);
    expect(step({ ...newPet(), energy: 95 }, 2 * HOUR).energy).toBe(ENERGY_MAX);
  });

  it("najis muncul ikut kadar; Splash lebih kerap", () => {
    const dt = 2 * CARE.Splash.poopEveryMin * MINUTE;
    expect(step(newPet("Leafy"), dt).poop).toBe(1);
    expect(step(newPet("Splash"), dt).poop).toBe(2);
  });

  it("Zap: gembira turun lebih cepat bila belum training hari ini", () => {
    const lazy = step(newPet("Zap"), 3 * HOUR);
    const r = train(newPet("Zap"), 1, T0);
    const trained = step(r.state, 3 * HOUR);
    expect(lazy.happy).toBeLessThan(trained.happy);
  });

  it("tidak mengubah state asal (fungsi tulen)", () => {
    const p = newPet();
    const copy = structuredClone(p);
    step(p, 5 * HOUR);
    feed(p, T0 + HOUR);
    expect(p).toEqual(copy);
  });
});

describe("tidur", () => {
  it("tidur 21:00, bangun 07:00 dengan lampu terbuka; lapar beku semasa tidur", () => {
    const p = catchUp(newPet(), at(21, 30));
    expect(p.asleep).toBe(true);
    const night = catchUp(p, at(30, 59)); // 06:59 esok
    expect(night.asleep).toBe(true);
    expect(night.hunger).toBe(p.hunger);
    const morning = catchUp(night, at(31, 1));
    expect(morning.asleep).toBe(false);
    expect(morning.lightsOn).toBe(true);
  });

  it("bangunkan pet waktu malam: tenaga -20, berjaga 2 jam, tidur semula, esok bangun lewat", () => {
    const p = catchUp(newPet(), at(22));
    expect(p.asleep).toBe(true);
    const r = wakeUp(p, at(22));
    expect(r.ok).toBe(true);
    expect(r.state.asleep).toBe(false);
    expect(r.state.energy).toBeCloseTo(p.energy - 20, 5);
    const late = catchUp(r.state, at(23, 59));
    expect(late.asleep).toBe(false); // masih berjaga
    expect(late.energy).toBeCloseTo(r.state.energy, 5); // mengantuk: tenaga tak pulih semasa dikejut
    const back = catchUp(late, at(24, 2));
    expect(back.asleep).toBe(true); // tidur semula selepas 2 jam
    expect(back.sleepDebtMin).toBeGreaterThanOrEqual(119); // ~2 jam (sempadan tick)
    expect(catchUp(back, at(31, 30)).asleep).toBe(true); // 07:30: masih ganti tidur
    const up = catchUp(back, at(33, 2)); // 09:02: hutang 2 jam habis
    expect(up.asleep).toBe(false);
    expect(up.sleepDebtMin).toBe(0);
  });

  it("tak boleh bangunkan pet yang tak tidur; hutang tidur maks 4 jam", () => {
    expect(wakeUp(catchUp(newPet(), at(12)), at(12)).ok).toBe(false);
    let p = catchUp(newPet(), at(21, 30));
    for (const h of [21.5, 23.5, 25.5, 27.5]) { // kejut berulang sepanjang malam
      p = catchUp(p, at(Math.floor(h), (h % 1) * 60 + 1));
      if (p.asleep) p = wakeUp(p, at(Math.floor(h), (h % 1) * 60 + 1)).state;
    }
    p = catchUp(p, at(30));
    expect(p.sleepDebtMin).toBe(240);
  });

  it("Moonlit tidur waktu siang", () => {
    const p = catchUp(newPet("Moonlit", at(6)), at(12));
    expect(p.asleep).toBe(true);
    expect(catchUp(p, at(19)).asleep).toBe(false);
  });

  it("lampu dibiarkan menyala = satu care mistake semalam; lampu ditutup = tenaga penuh", () => {
    const asleep = catchUp({ ...newPet(), energy: 10 }, at(21, 1));
    const before = asleep.counters.careMistakes; // mistake lapar/najis sebelum tidur tidak dikira di sini
    const leftOn = catchUp(asleep, at(30));
    expect(leftOn.counters.careMistakes - before).toBe(1);

    const off = toggleLights(asleep, at(21, 2));
    expect(off.ok).toBe(true);
    const slept = catchUp(off.state, at(30));
    expect(slept.counters.careMistakes - before).toBe(0);
    expect(slept.energy).toBe(ENERGY_MAX);
  });

  it("buka lampu semasa pet tidur = ganggu tidur", () => {
    const asleep = catchUp(newPet(), at(21, 1));
    const off = toggleLights(asleep, at(21, 2)).state;
    const on = toggleLights(off, at(22)).state;
    expect(on.counters.sleepDisturb).toBe(1);
  });

  it("aksi makan ditolak semasa tidur", () => {
    const asleep = catchUp(newPet(), at(22));
    const r = feed(asleep, at(22));
    expect(r.ok).toBe(false);
    expect(r.fail).toBe("tidur");
  });

  it("pet baru menetas tidak terus tidur walaupun waktu malam", () => {
    const p = newPet("Leafy", at(23));
    expect(catchUp(p, at(24)).asleep).toBe(false);
    expect(catchUp(p, at(25, 30)).asleep).toBe(true);
  });
});

describe("care mistake", () => {
  const starving = (): PetState => ({ ...newPet(), hunger: 0 });

  it("lapar habis: tiada mistake dalam tempoh tangguh, satu mistake selepasnya", () => {
    expect(step(starving(), CALL_GRACE_MS - MINUTE).counters.careMistakes).toBe(0);
    expect(step(starving(), CALL_GRACE_MS + MINUTE).counters.careMistakes).toBe(1);
  });

  it("call yang terus diabaikan tambah satu mistake setiap jam", () => {
    const p = step(starving(), CALL_GRACE_MS + 2 * HOUR + 2 * MINUTE);
    expect(p.counters.careMistakes).toBe(3);
  });

  it("bagi makan sebelum tamat tempoh tangguh = tiada mistake", () => {
    const fed = feed(step(starving(), 10 * MINUTE), T0 + 10 * MINUTE).state;
    expect(step(fed, HOUR).counters.careMistakes).toBe(0);
  });

  it("najis tak dibersihkan = mistake; bersih membatalkan call", () => {
    const dirty = { ...newPet(), poop: 1 };
    expect(step(dirty, 20 * MINUTE).counters.careMistakes).toBe(1);
    const cleaned = clean(step(dirty, 5 * MINUTE), T0 + 5 * MINUTE).state;
    expect(step(cleaned, 20 * MINUTE).counters.careMistakes).toBe(0);
  });

  it("setiap mistake dalam 24 jam potong EXP 10%, paling rendah 50%", () => {
    const base = { ...newPet(), energy: 100, hunger: 4, happy: 4 };
    const two = { ...base, mistakes: [T0 - HOUR, T0 - 2 * HOUR] };
    expect(train(base, 1, T0).exp).toBe(30);
    expect(train(two, 1, T0).exp).toBe(24);
    const many = { ...base, mistakes: Array.from({ length: 9 }, (_, i) => T0 - i * MINUTE) };
    expect(train(many, 1, T0).exp).toBe(15);
  });

  it("mistake lebih 24 jam tidak dikira lagi", () => {
    const old = { ...newPet(), mistakes: [T0 - 25 * HOUR] };
    expect(train(old, 1, T0).exp).toBe(30);
  });
});

describe("sakit", () => {
  it("overfeed berulang buat pet sakit; sakit = EXP 0; ubat menyembuhkan", () => {
    let p = newPet();
    for (let i = 0; i < SICK_THRESHOLD; i++) p = feed(p, T0).state;
    expect(p.counters.overfeed).toBe(SICK_THRESHOLD);
    expect(p.sick).toBe(true);
    expect(train(p, 1, T0).exp).toBe(0);
    const cured = medicine(p, T0);
    expect(cured.ok).toBe(true);
    expect(train(cured.state, 1, T0).exp).toBe(30);
  });

  it("ubat ditolak jika pet tak sakit", () => {
    expect(medicine(newPet(), T0).fail).toBe("takSakit");
  });

  it("pet tidak mati walaupun diabaikan 7 hari", () => {
    const p = catchUp(newPet("Ember"), T0 + MAX_CATCHUP_MS);
    expect(p.species).toBe("sparkcik");
    expect(p.hunger).toBe(0);
  });
});

describe("aksi", () => {
  it("makan: +1 lapar, +5 EXP, +15 tenaga", () => {
    const r = feed({ ...newPet(), hunger: 2, energy: 50 }, T0);
    expect(r.state.hunger).toBe(3);
    expect(r.exp).toBe(5);
    expect(r.state.energy).toBe(65);
  });

  it("snek: +1 gembira, +2 berat, tiada EXP", () => {
    const r = snack({ ...newPet(), happy: 1 }, T0);
    expect(r.state.happy).toBe(2);
    expect(r.state.weight).toBe(7);
    expect(r.exp).toBe(0);
  });

  it("training: perlu 20 tenaga; EXP 10–30 ikut skor; separuh jika lapar", () => {
    expect(train({ ...newPet(), energy: 19 }, 1, T0).fail).toBe("penat");
    expect(train(newPet(), 0, T0).exp).toBe(10);
    const r = train(newPet(), 1, T0);
    expect(r.exp).toBe(30);
    expect(r.state.energy).toBe(80);
    expect(train({ ...newPet(), hunger: 0 }, 1, T0).exp).toBe(15);
  });

  it("battle CPU: perlu 25 tenaga; menang 40 EXP, kalah 15; kira battle & menang", () => {
    expect(battleCpu({ ...newPet(), energy: 24 }, true, T0).fail).toBe("penat");
    const w = battleCpu(newPet(), true, T0);
    expect(w.exp).toBe(40);
    expect(w.state.energy).toBe(75);
    expect(w.state.counters.battles).toBe(1);
    expect(w.state.counters.wins).toBe(1);
    const l = battleCpu(newPet(), false, T0);
    expect(l.exp).toBe(15);
    expect(l.state.counters.wins).toBe(0);
    expect(battleCpu({ ...newPet(), happy: 0 }, true, T0).exp).toBe(20);
  });
});

describe("catch-up offline", () => {
  it("live (setiap minit) dan catch-up sekali memberi state yang sama", () => {
    let live = newPet("Ember");
    for (let i = 1; i <= 36 * 60; i++) live = catchUp(live, T0 + i * MINUTE + 1234);
    const once = catchUp(newPet("Ember"), T0 + 36 * HOUR + 1234);
    expect(live).toEqual(once);
  });

  it("baki bawah 1 minit dibawa ke panggilan seterusnya", () => {
    const p = catchUp(newPet(), T0 + 90_000);
    expect(p.lastSeen).toBe(T0 + MINUTE);
    expect(catchUp(p, T0 + 120_000).lastSeen).toBe(T0 + 2 * MINUTE);
  });

  it("dihadkan kepada 7 hari", () => {
    const p = catchUp(newPet(), T0 + 30 * 24 * HOUR);
    expect(p.lastSeen).toBe(T0 + 30 * 24 * HOUR);
    // Masa yang dilangkau tidak memberi bonus harian berganda: paling banyak 7-8 hari bonus.
    expect(p.level).toBeLessThan(10);
  });

  it("jam peranti mundur: state tidak berubah", () => {
    const p = catchUp(newPet(), T0 + HOUR);
    expect(catchUp(p, T0)).toBe(p);
  });

  it("bonus 50 EXP untuk sehari tanpa care mistake", () => {
    let p = newPet("Leafy", at(20));
    p = catchUp(p, at(22)); // pet baru: mula tidur 2 jam selepas menetas
    expect(p.asleep).toBe(true);
    p = toggleLights(p, at(22)).state; // tutup lampu terus
    p = catchUp(p, at(24, 1)); // lepas tengah malam
    expect(p.counters.careMistakes).toBe(0);
    expect(p.level).toBeGreaterThan(1); // 50 EXP: Lv1 -> Lv5 dicapai (5+10+15+20 = 50)
  });
});

describe("level dan evolve", () => {
  it("level tersekat di Lv5 sehingga pemain pilih evolve", () => {
    const p = train(withExp(newPet(), 5, 20), 1, T0).state;
    expect(p.level).toBe(5);
    expect(p.exp).toBe(expToNext(5));
    expect(evolveReady(p)).toBe(true);
  });

  it("EXP lebih curam untuk Kecil, Remaja & Dewasa", () => {
    const total = (a: number, b: number) => { let n = 0; for (let lv = a; lv < b; lv++) n += expToNext(lv); return n; };
    expect(total(1, 6)).toBe(75);
    expect(total(6, 20)).toBe(2625);
    expect(total(20, 35)).toBe(12150);
    expect(total(35, 50)).toBe(25200);
  });

  it("Kecil perlu 1 hari & Remaja 3 hari dalam tahap itu sebelum evolve", () => {
    let p = evolve(withExp(newPet(), 5, expToNext(5)), "A", T0); // Kecil bermula T0
    p = { ...p, level: 19, exp: expToNext(19) };
    expect(evolveExpDone(p)).toBe(true);
    expect(evolveReady(p)).toBe(false);
    expect(evolveWaitMs(p)).toBe(24 * HOUR - (p.lastSeen - T0));
    expect(evolveReady({ ...p, lastSeen: T0 + 24 * HOUR })).toBe(true);
    p = evolve({ ...p, lastSeen: T0 + 24 * HOUR }, "A", T0 + 24 * HOUR); // Remaja
    p = { ...p, level: 34, exp: expToNext(34) };
    expect(evolveReady({ ...p, lastSeen: T0 + 3 * 24 * HOUR })).toBe(false);
    expect(evolveReady({ ...p, lastSeen: T0 + 4 * 24 * HOUR })).toBe(true);
  });

  it("evolve ditolak jika belum sedia", () => {
    expect(() => evolve(newPet(), "A", T0)).toThrow();
  });

  it("pilihan A dan B ikut evolvesTo dalam creatures.json", () => {
    const p = withExp(newPet("Leafy"), 5, expToNext(5));
    const opts = evolveOptions(p)!;
    const baby = creature("sproutcuk");
    expect(opts.A.id).toBe(baby.evolvesTo!.A);
    expect(opts.B.id).toBe(baby.evolvesTo!.B);
  });

  it("laluan ABA: Lv6, Lv20, Lv35 dan bentuk dewasa ikut kod laluan; pembilang di-reset", () => {
    let p: PetState = { ...newPet("Ember"), counters: { ...newPet().counters, training: 9 } };
    const steps: [number, "A" | "B", string][] = [[5, "A", "Kecil"], [19, "B", "Remaja"], [34, "A", "Dewasa"]];
    for (const [lv, choice, stage] of steps) {
      p = evolve(withExp(p, lv, expToNext(lv)), choice, T0);
      expect(p.level).toBe(lv + 1);
      expect(creature(p.species).stage).toBe(stage);
      expect(p.counters.training).toBe(0);
    }
    expect(p.path).toBe("ABA");
    const expected = CREATURES.find((c) => c.egg === "Ember" && c.path === "ABA")!;
    expect(p.species).toBe(expected.id);
    expect(evolveReady(withExp(p, 50, 0))).toBe(false);
  });

  it("dewasa terus naik level sehingga Lv50", () => {
    let p = evolve(withExp(newPet(), 5, 25), "A", T0);
    p = evolve(withExp(p, 19, expToNext(19)), "A", T0);
    p = evolve(withExp(p, 34, expToNext(34)), "A", T0);
    p = train(withExp(p, 49, expToNext(49) - 1), 1, T0).state;
    expect(p.level).toBe(50);
    expect(p.exp).toBe(0);
  });
});

describe("kejar-kejar", () => {
  it("guna 10 tenaga, EXP sama untuk semua (10)", () => {
    const p = catchUp({ ...newPet(), energy: 50 }, at(12));
    const r = tagGame(p, at(12));
    expect(r.ok).toBe(true);
    expect(r.state.energy).toBeCloseTo(p.energy - 10, 5);
    expect(r.exp).toBe(Math.round(10 * expMultiplier(p)));
    expect(tagGame({ ...p, energy: 5 }, at(12)).ok).toBe(false);
  });
});

describe("Mod Taska", () => {
  it("masa beku semasa di taska: tiada lapar, najis atau mistake", () => {
    const p = { ...newPet(), hunger: 1 };
    const r = sendToDaycare(p, T0);
    expect(r.ok).toBe(true);
    const later = catchUp(r.state, T0 + 6 * HOUR);
    expect(inDaycare(later)).toBe(true);
    expect(later.hunger).toBe(1);
    expect(later.poop).toBe(0);
    expect(later.mistakes.length).toBe(0);
    expect(daycareLeftMs(later, T0 + 6 * HOUR)).toBe(2 * HOUR);
  });

  it("tak boleh hantar pet yang sedang tidur", () => {
    expect(sendToDaycare({ ...newPet(), asleep: true }, T0).fail).toBe("tidur");
  });

  it("aksi tak boleh semasa pet di taska", () => {
    const r = sendToDaycare(newPet(), T0);
    expect(feed(r.state, T0 + MINUTE).fail).toBe("taska");
  });

  it("had 8 jam sehari: pet balik sendiri, masa berjalan semula", () => {
    // Ember (lapar setiap 40 min). Hantar 10:00 → balik sendiri 18:00 → semak 20:00 (masih berjaga).
    const r = sendToDaycare({ ...newPet("Ember"), hunger: 4 }, T0);
    const s = catchUp(r.state, T0 + DAYCARE_MAX_MS + 2 * HOUR);
    expect(inDaycare(s)).toBe(false);
    expect(s.daycare?.autoReturnedAt).not.toBeNull();
    expect(s.hunger).toBeLessThan(4); // 2 jam selepas balik, lapar turun
    expect(sendToDaycare(s, T0 + DAYCARE_MAX_MS + 2 * HOUR).fail).toBe("taskaPenuh");
  });

  it("ambil awal; baki kekal untuk hari sama dan reset esok", () => {
    const r = sendToDaycare(newPet(), T0);
    const back = pickUpFromDaycare(r.state, T0 + 2 * HOUR);
    expect(back.ok).toBe(true);
    expect(inDaycare(back.state)).toBe(false);
    expect(daycareLeftMs(back.state, T0 + 2 * HOUR)).toBe(6 * HOUR);
    expect(daycareLeftMs(back.state, at(24 + 10))).toBe(DAYCARE_MAX_MS);
  });
});
