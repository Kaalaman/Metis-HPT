import { bereich } from "./daten.ts";
import { HeizlastRechts } from "./heizlast.tsx";
import { HeizungRechts } from "./heizung.tsx";
import { LueftungRechts } from "./lueftung.tsx";
import { PvRechts } from "./pv.tsx";

export function Rechts() {
  const b = bereich.value;
  return b === "heizlast" ? <HeizlastRechts /> : b === "heizung" ? <HeizungRechts /> : b === "lueftung" ? <LueftungRechts /> : <PvRechts />;
}
