/**
 * Kontextmenü des Reiters „Technik“ (rechte Maustaste). Reine Logik ohne DOM und Preact
 * (geprüft in `web/test/rechtsklick.test.ts`); ausgeführt wird in `kontextaktion.ts`.
 *
 *   überall      Teilbereich wechseln (Haken) · im Bereich PV: Dachfläche anlegen
 *   Raum         In „Räume“ öffnen · Im Grundriss zeigen · Auswahl
 *   Heizkreis    In „Installation“ zeigen · Auswahl
 *   Dachfläche   Auswahl · Löschen
 */
import { titel, trenner, type MenueEintrag } from "../../ui/menue.ts";

export type TkAktion =
  | { art: "bereich"; id: string }
  | { art: "pv_neu" }
  | { art: "waehlen"; was: "raum" | "kreis" | "pv"; id: string | null }
  | { art: "raum_in_raeume"; geschossId: string; raumKey: string }
  | { art: "raum_im_grundriss"; geschossId: string; raumKey: string }
  | { art: "kreis_in_installation"; id: string }
  | { art: "pv_loeschen"; id: string; name: string };

export type TkEintrag = MenueEintrag<TkAktion>;

export function technikKontext(l: { bereich: string; bereiche: readonly { id: string; titel: string }[] }): TkEintrag[] {
  const aus: TkEintrag[] = [titel("Teilbereich")];
  for (const b of l.bereiche) aus.push({ art: "punkt", text: b.titel, haken: b.id === l.bereich, aus: b.id === l.bereich, wert: { art: "bereich", id: b.id } });
  if (l.bereich === "pv") aus.push(trenner(), { art: "punkt", text: "Dachfläche anlegen", wert: { art: "pv_neu" } });
  return aus;
}

const auswahlPunkt = (was: "raum" | "kreis" | "pv", id: string, gewaehlt: boolean): TkEintrag => ({
  art: "punkt",
  text: gewaehlt ? "Auswahl aufheben" : "Auswählen",
  wert: { art: "waehlen", was, id: gewaehlt ? null : id },
});

export function raumKontext(r: { id: string; name: string; geschossId: string; raumKey: string; gewaehlt: boolean }): TkEintrag[] {
  return [
    titel(r.name),
    auswahlPunkt("raum", r.id, r.gewaehlt),
    { art: "punkt", text: "In „Räume“ öffnen", wert: { art: "raum_in_raeume", geschossId: r.geschossId, raumKey: r.raumKey } },
    { art: "punkt", text: "Im Grundriss zeigen", wert: { art: "raum_im_grundriss", geschossId: r.geschossId, raumKey: r.raumKey } },
  ];
}

export function kreisKontext(k: { id: string; name: string; gewaehlt: boolean; inInstallation: boolean }): TkEintrag[] {
  const aus: TkEintrag[] = [titel(k.name), auswahlPunkt("kreis", k.id, k.gewaehlt)];
  if (k.inInstallation) aus.push({ art: "punkt", text: "In „Installation“ zeigen", wert: { art: "kreis_in_installation", id: k.id } });
  return aus;
}

export function pvKontext(f: { id: string; name: string; gewaehlt: boolean }): TkEintrag[] {
  return [titel(f.name), auswahlPunkt("pv", f.id, f.gewaehlt), trenner(), { art: "punkt", text: "Löschen …", gefahr: true, wert: { art: "pv_loeschen", id: f.id, name: f.name } }];
}
