/**
 * Einfaches 3D (Etappe 9): eigener kleiner Renderer ohne zusätzliches Paket.
 * Alles an einer Stelle: `import { Ansicht3D, prisma, ist3D } from "../../drei/index.ts"`.
 *
 * - typen.ts       Vertrag: Szene aus Flächen, Linien und Marken
 * - bau.ts         Geometriehelfer (Prisma, Quader, Wandfläche, Ebene)
 * - kamera.ts      Umlaufkamera: drehen, verschieben, zoomen, einpassen
 * - projektion.ts  Welt ↔ Bildschirm, Sehstrahl, Licht
 * - dreiecke.ts    Flächen (nicht-konvex, mit Löchern) in Dreiecke zerlegen
 * - netz.ts        Dreiecksnetz der Szene, Sehstrahl gegen Dreiecke, Verdeckungstest
 * - auswahl.ts     Was liegt unter dem Zeiger? (Sehstrahl)
 * - gl.ts          WebGL-Darstellung mit Tiefenpuffer (Flächen, Kanten, Linien)
 * - farben.ts      CSS-Farben zu Zahlen auflösen
 * - merken.ts      2D/3D und Kamera je Schlüssel im Browser
 * - Ansicht3D.tsx  Zeichenfläche mit Bedienung; Marken und Beschriftungen als Überlagerung
 * Nur für den Rückfall ohne WebGL (Canvas 2D, Flächen nach Entfernung geordnet):
 * - bild.ts, sortierung.ts, treffer.ts
 */
export * from "./typen.ts";
export { ebene, flaecheninhalt, prisma, quader, wandflaeche, type P2, type Stil } from "./bau.ts";
export { Ansicht3D } from "./Ansicht3D.tsx";
export { Umschalter3D } from "./Umschalter3D.tsx";
export { ist3D, setze3D } from "./merken.ts";
