/**
 * Einfaches 3D (Etappe 9): eigener kleiner Renderer ohne zusätzliches Paket.
 * Alles an einer Stelle: `import { Ansicht3D, prisma, ist3D } from "../../drei/index.ts"`.
 *
 * - typen.ts       Vertrag: Szene aus Flächen, Linien und Marken
 * - bau.ts         Geometriehelfer (Prisma, Quader, Wandfläche, Ebene)
 * - kamera.ts      Umlaufkamera: drehen, verschieben, zoomen, einpassen
 * - projektion.ts  Welt ↔ Bildschirm, Kappen an der Nahebene, Licht
 * - sortierung.ts  Zeichenreihenfolge (Maler-Verfahren mit Ebenenprüfung)
 * - bild.ts        Szene vorbereiten und ein Bild berechnen
 * - treffer.ts     Was liegt unter dem Zeiger?
 * - merken.ts      2D/3D und Kamera je Schlüssel im Browser
 * - Ansicht3D.tsx  Zeichenfläche (Canvas) mit Bedienung
 */
export * from "./typen.ts";
export { ebene, flaecheninhalt, prisma, quader, wandflaeche, type P2, type Stil } from "./bau.ts";
export { Ansicht3D } from "./Ansicht3D.tsx";
export { Umschalter3D } from "./Umschalter3D.tsx";
export { ist3D, setze3D } from "./merken.ts";
