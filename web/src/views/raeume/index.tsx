import type { Ansicht } from "../typ.ts";
import { Links } from "./links.tsx";
import { Mitte } from "./mitte.tsx";
import "./raeume.css";
import { Rechts } from "./rechts.tsx";
import { raeumeBereichMenue } from "./kontextaktion.ts";

/**
 * Räume: je Raum Boden, Wände und Decke(n) aus dem Grundriss, mit Raumhöhe und Deckenprofil,
 * Aufbau je Fläche, eigenen Aussparungen und Verlegeplan je Platten- bzw. Lattungsschicht.
 * Die Flächen werden nie gespeichert, sondern aus dem Grundriss abgeleitet (modell/raumdaten.ts).
 */
export const raeumeAnsicht: Ansicht = { id: "raum", titel: "Räume", Links, Mitte, Rechts, kontext: raeumeBereichMenue };
