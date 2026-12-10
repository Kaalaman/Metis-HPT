import { bereich } from "./daten.ts";
import { HeizlastMitte } from "./heizlast.tsx";
import { HeizungMitte } from "./heizung.tsx";
import { LueftungMitte } from "./lueftung.tsx";
import { PvMitte } from "./pv.tsx";

export function Mitte() {
  const b = bereich.value;
  return <div class="tk-mitte">{b === "heizlast" ? <HeizlastMitte /> : b === "heizung" ? <HeizungMitte /> : b === "lueftung" ? <LueftungMitte /> : <PvMitte />}</div>;
}
