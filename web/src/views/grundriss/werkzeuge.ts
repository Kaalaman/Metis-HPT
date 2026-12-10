/** Werkzeuge des Grundriss-Editors mit Name, Taste und Hinweis. Reine Daten (auch für Tests). */

export type Werkzeug = "auswahl" | "wand" | "hilfslinie" | "tuer" | "fenster" | "mass" | "moebel" | "treppe" | "kamin" | "schacht";

export const WERKZEUGE: readonly { id: Werkzeug; name: string; taste: string; hinweis: string }[] = [
  { id: "auswahl", name: "Auswahl", taste: "Esc", hinweis: "Klick wählt, Umschalt wählt mehrere, Ziehen verschiebt, Entf löscht." },
  { id: "wand", name: "Wand", taste: "W", hinweis: "Klick setzt Ecken. Zahl + Enter setzt die Länge, Tab wechselt zum Winkel, Rücktaste nimmt die letzte Wand zurück, Leertaste kehrt die Seite um. Doppelklick, Enter oder Esc beendet." },
  { id: "hilfslinie", name: "Hilfslinie", taste: "H", hinweis: "Wie Wand, aber ohne Körper: Achsen und Fluchten, die nicht gebaut werden." },
  { id: "tuer", name: "Tür", taste: "T", hinweis: "Auf eine Wand klicken. Die Seite des Cursors bestimmt den Aufschlag." },
  { id: "fenster", name: "Fenster", taste: "F", hinweis: "Auf eine Wand klicken." },
  { id: "mass", name: "Maß", taste: "D", hinweis: "Linie anklicken und Maßlinie absetzen: Länge. Zwei Punkte oder Punkt + Linie: Abstand. Zwei Linien: Winkel (parallel: Abstand)." },
  { id: "moebel", name: "Möbel", taste: "M", hinweis: "Klick setzt das Möbel ab. Drehen am Griff oder rechts als Zahl." },
  { id: "treppe", name: "Treppe", taste: "R", hinweis: "Klick setzt die Treppe ab." },
  { id: "kamin", name: "Kamin", taste: "K", hinweis: "Klick setzt den Kamin ab." },
  { id: "schacht", name: "Schacht", taste: "S", hinweis: "Klick setzt den Schacht ab." },
];
