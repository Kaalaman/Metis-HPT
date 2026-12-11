/**
 * Weitergabe der drei Spalten und des Kontextmenüs des Reiters Grundriss je Modus
 * („Rohbau | Ausbau“, Signal `modus` in ausbau/daten.ts, steht in der Adresse).
 */
import { ausbauBereichMenue } from "./ausbau/kontext.ts";
import { modus } from "./ausbau/daten.ts";
import { AusbauMitte } from "./ausbau/mitte.tsx";
import { AusbauLinks, AusbauRechts } from "./ausbau/spalten.tsx";
import "./ausbau/ausbau.css";
import { grundrissBereichMenue } from "./kontextaktion.ts";
import { Links as RohbauLinks } from "./links.tsx";
import { Mitte as RohbauMitte } from "./mitte.tsx";
import { Rechts as RohbauRechts } from "./rechts.tsx";
import type { Bereich } from "../../ui/menue.ts";

function Links() {
  return modus.value === "ausbau" ? <AusbauLinks /> : <RohbauLinks />;
}
function Mitte() {
  return modus.value === "ausbau" ? <AusbauMitte /> : <RohbauMitte />;
}
function Rechts() {
  return modus.value === "ausbau" ? <AusbauRechts /> : <RohbauRechts />;
}

export const modusAnsicht = {
  Links,
  Mitte,
  Rechts,
  kontext: (_b: Exclude<Bereich, "kopf">) => (modus.peek() === "ausbau" ? ausbauBereichMenue() : grundrissBereichMenue()),
};
