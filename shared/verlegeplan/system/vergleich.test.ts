/**
 * Vergleichstests: neuer Rechenkern gegen das Original (Verlegerechnung des früheren eigenen
 * Planers). Das Original liegt nicht mehr im Repo; verglichen wird mit seinen festen Werten in
 * `testdaten/original.json` (erzeugt aus planer.html, Stand Commit efb16e3; siehe
 * original.test.ts). Verglichen werden alle Kennzahlen, jedes Stück (Lage, Länge, Art, Nummer),
 * die Schnittlisten und der Wortlaut der Hinweise.
 *
 * Erwartung: bitgleich. Zufallsgenerator und Aufrufreihenfolge der Optimierung sind exakt
 * übernommen, deshalb gilt das auch mit eingeschalteter Optimierung.
 *
 * WELCHE FÄLLE VERGLICHEN WERDEN
 * Das Original rechnet jede Reihe als umschriebenes Rechteck. Der neue Kern rechnet schräge
 * Kanten und Hindernisse/Stufen auf einem Teil der Reihenhöhe mit der echten Schnittfläche
 * (gewollte Abweichung, siehe kern.ts). Verglichen wird deshalb genau dort, wo beide dasselbe
 * rechnen müssen: wenn die freie Fläche in JEDEM Band "Abschnitte × Bandhöhe" ist (rechtwinklige
 * Räume, Hindernisse über die volle Reihenhöhe). Alle anderen Fälle entfallen aus dem Vergleich.
 * Damit kein Fall ohne Grund entfällt, wird der Grund unabhängig vom neuen Kern aus dem Ergebnis
 * des ORIGINALS nachgerechnet: In mindestens einem Band muss die Rechteckfläche des Originals
 * (Abschnitte × Bandhöhe) um mehr als 1 mm² von der wirklich freien Fläche abweichen; umgekehrt
 * darf sie in keinem Band eines verglichenen Falls abweichen.
 * Mit "Schmale Streifen vermeiden" probiert das Verfahren viele Breiten der 1. Reihe durch; dort
 * wird nur verglichen, wenn keine Ecke von Raum oder Hindernis zwischen erster und letzter
 * Bandgrenze liegt (sonst träfe eine der Probe-Einteilungen eine Stufe auf Teilhöhe).
 * Für die entfallenen Fälle prüft dieser Test stattdessen die echte Geometrie: Die Stückflächen
 * jedes Bandes ergeben zusammen die freie Fläche des Bandes.
 *
 * Stand: Von den Fällen der 6 ursprünglichen Formen × 17 Varianten bleiben 17 im Vergleich
 * (das Rechteck in allen 17 Varianten); 85 entfallen:
 *   - 17 × "Schiefes Viereck": schräge Wände
 *   - 17 × "L-Form": die Stufe liegt in jeder Variante mitten in einer Reihe
 *   - 17 × "Rechteck mit Hindernis", 17 × "Rechteck mit Hindernis am Rand": das Hindernis endet
 *     in jeder Variante mitten in einer Reihe (Teilhindernis)
 *   - 17 × "Vieleck-Hindernis": schräge Hinderniskanten
 * Damit weiterhin Hindernisse verglichen werden, kommen 2 neue Formen × 17 Varianten dazu:
 * ein Hindernis über die ganze Tiefe und eines über die ganze Breite des Raums. Je nach
 * Reihenrichtung sperrt es alle Reihen voll (vergleichbar) oder liegt quer in einzelnen Reihen
 * (entfällt): von diesen 34 Fällen werden 17 verglichen, 17 entfallen.
 * Zusammen: 34 verglichene Fälle. Die früher zusätzlich verglichenen Räume mit echten Maßen
 * (eingebettet in planer.html, alle schiefwinklig und deshalb ohnehin entfallen) sind mit der
 * Datei weggefallen. Der Test "Zahl der verglichenen und der entfallenen Fälle"
 * prüft diese Zahlen.
 *
 * Bekannte, gewollte Abweichung (nicht Teil der verglichenen Fälle):
 *  - Ohne Leisten verlangt der neue Kern keine Leisten-Lieferlänge (Original: "Materialmaße
 *    unvollständig", wenn stripL fehlt, auch bei Systemen ohne Leisten).
 *
 * Mit METIS_VERGLEICH_TABELLE=1 wird je Fall eine Zeile Original | neu ausgegeben.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { EPS, freieIntervalle, kritischeHoehen, type P2 } from "./baender.ts";
import { gemeinsamerBedarf, planeSystem, type SystemErgebnis, type SystemPlatte, type SystemRaum } from "./kern.ts";
import { leistenZusatzabstand } from "./leisten.ts";
import { ausOriginal, FELDER, FORMEN, fallName, ladeFestwerte, POOLED_FORMEN, VARIANTEN, VARIANTEN_FORMEN, vorgabe, type OrigErgebnis, type OrigHindernis, type OrigPunkt, type OrigRaum } from "./original.test.ts";

const F = ladeFestwerte();

function raumNeu(r: OrigRaum): SystemRaum {
  const rect = (o: { x: number; y: number; w: number; h: number }): OrigPunkt[] => [
    { x: o.x, y: o.y },
    { x: o.x + o.w, y: o.y },
    { x: o.x + o.w, y: o.y + o.h },
    { x: o.x, y: o.y + o.h },
  ];
  return { punkte: r.pts, hindernisse: (r.obstacles ?? []).map((o: OrigHindernis) => (o.pts ? o.pts : rect(o as { x: number; y: number; w: number; h: number }))) };
}

/** Ergebnis des neuen Kerns in die Form des Originals bringen (nur die verglichenen Felder). */
function wieOriginal(n: SystemErgebnis): Record<string, unknown> {
  return {
    warn: n.hinweise,
    rip: n.laengsrest ? { hF: n.laengsrest.hF, hL: n.laengsrest.hL, fits: n.laengsrest.passt, used: n.laengsrest.genutzt, pooled: n.laengsrest.ausPool } : null,
    optInfo: n.optimierung ? { before: n.optimierung.vorher, after: n.optimierung.nachher, on: n.optimierung.an } : null,
    optS: n.leistenOptimierung ? { before: n.leistenOptimierung.vorher, after: n.leistenOptimierung.nachher } : null,
    narrow: { m: n.schmalster.m, what: n.schmalster.was },
    plateWaste: n.plattenVerschnittAnteil,
    firstRow: n.ersteReihe_mm,
    rowsP: n.reihenPlatten,
    rowsS: n.reihenLeisten,
    area: n.flaeche_m2,
    edge: n.umfang_m,
    lastRow: n.letzteReihe_mm,
    lastKind: n.letzteArt === "platte" ? "plate" : "strip",
    plateCount: n.plattenAnzahl,
    stripCount: n.leistenAnzahl,
    plateOrder: n.plattenBestellung,
    stripOrder: n.leistenBestellung,
    plateFull: n.plattenGanz,
    plateCutPieces: n.plattenZuschnitte,
    stripFull: n.leistenGanz,
    stripCutPieces: n.leistenZuschnitte,
    stripCutFrom: n.leistenAngeschnitten,
    stripMeters: n.leistenMeter,
    ruleStrips: n.leistenRichtwert,
    noStrips: n.ohneLeisten,
    butt: n.stumpf,
    plateCuts: n.plattenSchnittliste.map((x) => ({ k: x.nr, c: x.mass })),
    stripCuts: n.leistenSchnittliste.map((x) => ({ k: x.nr, c: x.mass })),
    plates: n.platten.map((x) => ({ u0: x.u0, u1: x.u1, v0: x.v0, v1: x.v1, len: x.len, h: x.h, part: x.teilbreite, type: x.type, seq: x.seq, nr: x.nr })),
    strips: n.leisten.map((x) => ({ u0: x.u0, u1: x.u1, v0: x.v0, v1: x.v1, len: x.len, h: x.h, full: x.full, seq: x.seq, nr: x.nr })),
    bands: n.baender.map((b) => ({ kind: b.art === "platte" ? "plate" : "strip", v0: b.v0, v1: b.v1, segs: b.abschnitte })),
    autoRow: n.autoErsteReihe_mm,
  };
}

const TABELLE = process.env["METIS_VERGLEICH_TABELLE"] === "1";
const zeilen: string[] = [];

/**
 * Wirklich freie Fläche im Band, unabhängig vom Schneideverfahren des Kerns: Querschnitte
 * (freie Länge je Höhe) aufsummiert. Zwischen zwei Eckenhöhen ist die freie Länge stückweise
 * linear; Knicke entstehen nur, wo sich Kanten kreuzen (Hindernis über den Rand hinaus). Deshalb
 * Mittelpunktregel mit 400 Scheiben je Abschnitt – der Fehler bleibt weit unter 1 mm².
 */
function freiImBand(R: readonly P2[], O: readonly (readonly P2[])[], v0: number, v1: number): number {
  const c = kritischeHoehen(R, O, v0, v1);
  const len = (v: number): number => freieIntervalle(R, O, v).reduce((t, i) => t + i[1] - i[0], 0);
  const N = 400;
  let s = 0;
  for (let i = 0; i + 1 < c.length; i++) {
    const dv = (c[i + 1]! - c[i]!) / N;
    for (let k = 0; k < N; k++) s += len(c[i]! + (k + 0.5) * dv) * dv;
  }
  return s;
}

/**
 * Unabhängig vom neuen Kern: größte Abweichung (mm²) zwischen der Rechteckfläche, mit der das
 * ORIGINAL ein Band rechnet (Abschnitte × Bandhöhe), und der wirklich freien Fläche des Bandes.
 * Leistenbänder: Die Abschnitte sind an beiden Enden um den Zusatzabstand gekürzt, der wird
 * wieder zugerechnet. 0 = das Original rechnet in allen Bändern die wirkliche Fläche.
 */
function rechteckAbweichung(o: OrigErgebnis, n: SystemErgebnis, raum: OrigRaum): number {
  const sd = leistenZusatzabstand(+raum.params.stripWall || 0, raum.params.gap);
  let m = 0;
  for (const b of o.bands) {
    const segs = b.segs ?? [];
    const zusatz = b.kind === "strip" ? 2 * sd : 0;
    const belegt = segs.reduce((t, q) => t + q[1] - q[0] + zusatz, 0) * (b.v1 - b.v0);
    m = Math.max(m, Math.abs(belegt - freiImBand(n.R, n.O, b.v0, b.v1)));
  }
  return m;
}

/** Liegt eine Ecke von Raum oder Hindernis echt zwischen der ersten und der letzten Bandgrenze? */
function eckeImInneren(n: SystemErgebnis): boolean {
  const vs = n.R.map((q) => q.y);
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  return [n.R, ...n.O].some((poly) => poly.some((q) => q.y > lo + EPS && q.y < hi - EPS));
}

/** Zähler: wie viele Fälle verglichen wurden und wie viele entfallen sind (je Gruppe). */
const zaehler: Record<string, { verglichen: number; entfallen: number }> = {};

function vergleiche(name: string, raum: OrigRaum, gruppe: string): { o: OrigErgebnis; n: SystemErgebnis; verglichen: boolean } {
  const sys = F.SYS[raum.params.system] ?? F.SYS["steico40"]!;
  const o = F.faelle[name];
  assert.ok(o, `${name}: kein fester Wert des Originals`);
  const { p, grenzen } = ausOriginal(raum.params, sys);
  const n = planeSystem(raumNeu(raum), p, grenzen);
  assert.equal(n.ok, true, `${name}: neuer Kern rechnet`);
  if (!n.ok) throw new Error("unreachable");
  const z = (zaehler[gruppe] ??= { verglichen: 0, entfallen: 0 });
  const abweichung = rechteckAbweichung(o, n, raum);
  const probiert = !!raum.params.avoidNarrow && eckeImInneren(n);
  if (n.echteGeometrie || probiert) {
    // Entfällt aus dem Vergleich – mit unabhängig nachgerechnetem Grund.
    z.entfallen++;
    if (!probiert) assert.ok(abweichung > 1, `${name}: entfällt, obwohl das Original in jedem Band die wirkliche Fläche rechnet`);
    // Echte Geometrie: Die Stückflächen jedes Plattenbandes ergeben die freie Fläche des Bandes
    // (bis auf weggelassene Splitter unter 1 mm Länge bzw. 1 mm² je Stück).
    for (const band of n.baender.filter((x) => x.art === "platte" && x.echt)) {
      const stuecke: SystemPlatte[] = n.platten.filter((x) => x.band === band);
      const summe: number = stuecke.reduce((t: number, x: SystemPlatte) => t + x.flaeche_mm2, 0);
      const frei = freiImBand(n.R, n.O, band.v0, band.v1);
      // Toleranz: je Bandende darf ein Splitter bis 1 mm Länge fehlen, dazu der Fehler der Summierung.
      const tol = 2 * (band.v1 - band.v0) * band.abschnitte.length + 1e-6 * frei + 2;
      assert.ok(Math.abs(summe - frei) <= tol, `${name}: Band ${Math.round(band.v0)}…${Math.round(band.v1)} Stückflächen ${summe} ≠ frei ${frei}`);
      for (const st of stuecke) assert.ok(st.flaeche_mm2 <= st.len * st.h + 1e-6, `${name}: Stück ${st.nr} größer als sein Materialrechteck`);
    }
    assert.ok(n.plattenVerlegt_m2 <= n.plattenGekauft_m2 + 1e-9, `${name}: verlegt ≤ gekauft`);
    return { o, n, verglichen: false };
  }
  z.verglichen++;
  assert.ok(abweichung <= 1, `${name}: wird verglichen, obwohl das Original nicht die wirkliche Fläche rechnet (${abweichung} mm²)`);
  assert.ok(Array.isArray(o.warn), `${name}: feste Werte enthalten nur die Bänder, der Fall wird aber verglichen`);
  const a = o as unknown as Record<string, unknown>;
  const b = JSON.parse(JSON.stringify(wieOriginal(n))) as Record<string, unknown>;
  for (const k of FELDER) assert.deepEqual(b[k], a[k], `${name}: ${k}`);
  if (TABELLE) {
    const f = (x: number): string => (Math.round(x * 1000) / 1000).toString();
    zeilen.push(
      `| ${name} | ${o.plateCount} / ${n.plattenAnzahl} | ${o.plateCutPieces} / ${n.plattenZuschnitte} | ${o.plateFull} / ${n.plattenGanz} | ${o.stripCount} / ${n.leistenAnzahl} | ${f(o.stripMeters)} / ${f(n.leistenMeter)} | ${f(o.plateWaste * 100)} / ${f(n.plattenVerschnittAnteil * 100)} | ${o.warn.length} / ${n.hinweise.length} | ${n.plattenReste.length} / ${n.leistenReste.length} |`,
    );
  }
  return { o, n, verglichen: true };
}

for (const form of VARIANTEN_FORMEN) {
  const geo = FORMEN[form]!;
  test(`Vergleich mit dem Original: ${form}`, () => {
    for (const [variante, v] of Object.entries(VARIANTEN)) {
      const params = { ...vorgabe(v.basis), ...v.aenderung };
      vergleiche(fallName(form, variante), { pts: geo.pts, obstacles: geo.obstacles ?? [], params }, form);
    }
  });
}

test("Vergleich mit dem Original: flächenübergreifende Restnutzung (pooled)", () => {
  // Rechtwinklige Räume mit voll sperrendem Hindernis.
  for (const basis of ["floor", "base"] as const) {
    const liste: OrigRaum[] = POOLED_FORMEN.map((f) => ({ pts: FORMEN[f]!.pts, obstacles: FORMEN[f]!.obstacles ?? [], params: vorgabe(basis) }));
    const orig = F.pooled[basis];
    const neu = gemeinsamerBedarf(
      liste.map((r) => {
        const { p, grenzen } = ausOriginal(r.params, F.SYS[r.params.system]!);
        const e = planeSystem(raumNeu(r), p, grenzen);
        assert.equal(e.ok, true);
        assert.equal((e as SystemErgebnis).echteGeometrie, false, "nur rechteckige Bänder");
        return e as SystemErgebnis;
      }),
    );
    assert.deepEqual({ plates: neu.platten, strips: neu.leisten }, orig, basis);
    if (TABELLE) zeilen.push(`| pooled ${basis} | ${orig.plates} / ${neu.platten} | | | ${orig.strips} / ${neu.leisten} | | | | |`);
  }
});

test("Vergleich mit dem Original: Fehlerfälle", () => {
  const p = vorgabe("floor");
  const sys = F.SYS["steico40"]!;
  const zuWenig: OrigRaum = { pts: [{ x: 0, y: 0 }, { x: 1000, y: 0 }], params: p };
  const n1 = planeSystem(raumNeu(zuWenig), ausOriginal(p, sys).p);
  assert.deepEqual(n1, { ok: false, grund: F.fehler.zuWenigPunkte });
  const ohneMass: OrigRaum = { pts: [{ x: 0, y: 0 }, { x: 3000, y: 0 }, { x: 3000, y: 2000 }, { x: 0, y: 2000 }], params: { ...p, plateL: 0 } };
  const n2 = planeSystem(raumNeu(ohneMass), ausOriginal(ohneMass.params, sys).p);
  assert.deepEqual(n2, { ok: false, grund: F.fehler.ohnePlattenmass });
});

test("Vergleich mit dem Original: Zahl der verglichenen und der entfallenen Fälle", () => {
  // Begründung je Gruppe im Kopf der Datei. Ändert sich eine Zahl, hat sich geändert, welche Fälle
  // der Kern über den Rechenweg des Originals rechnet – das soll auffallen.
  assert.deepEqual(zaehler, {
    Rechteck: { verglichen: 17, entfallen: 0 },
    "Rechteck mit Hindernis": { verglichen: 0, entfallen: 17 },
    "Rechteck mit Hindernis am Rand": { verglichen: 0, entfallen: 17 },
    "Schiefes Viereck": { verglichen: 0, entfallen: 17 },
    "L-Form": { verglichen: 0, entfallen: 17 },
    "Rechteck, Hindernis über die ganze Tiefe": { verglichen: 2, entfallen: 15 },
    "Rechteck, Hindernis über die ganze Breite": { verglichen: 15, entfallen: 2 },
    "Vieleck-Hindernis": { verglichen: 0, entfallen: 17 },
  });
  const alt = ["Rechteck", "Rechteck mit Hindernis", "Rechteck mit Hindernis am Rand", "Schiefes Viereck", "L-Form", "Vieleck-Hindernis"];
  const alle: Record<string, { verglichen: number; entfallen: number }> = { ...zaehler };
  const summe = (namen: string[], feld: "verglichen" | "entfallen"): number => namen.reduce((t, n) => t + alle[n]![feld], 0);
  assert.equal(summe(alt, "verglichen"), 17);
  assert.equal(summe(alt, "entfallen"), 85);
  assert.equal(summe(Object.keys(alle), "verglichen"), 34);
});

test("Vergleichstabelle ausgeben", () => {
  if (!TABELLE) return;
  console.log("| Fall | Platten O/N | Zuschnitte O/N | ganze O/N | Leisten O/N | Leisten m O/N | Verschnitt % O/N | Hinweise O/N | Reste Platten/Leisten (nur neu) |");
  console.log("|---|---|---|---|---|---|---|---|---|");
  for (const z of zeilen) console.log(z);
});
