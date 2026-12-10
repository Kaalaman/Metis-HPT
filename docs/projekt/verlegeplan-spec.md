# Verlegeplan-Rechenkern – Spezifikation (aus `planer.html`, Script-Block `floor`)

Stand: 2026-12-09. Quelle: `edb77c72-planer.html` (1340 Zeilen). Analysiert wurden `<script id="floor">` (HTML-Zeilen 122–396, vollständig gelesen), die Parameter in `<script id="app">` (Zeilen 785–793, Feldliste, Aufrufstellen `Floor.plan`/`Floor.pooled`) und – knapp – `<script id="heat">`. Skizzen-Löser und Oberfläche wurden nicht betrachtet.

Begleitdateien im selben Ordner:
- `planer-floor.js` – der floor-Block unverändert (Referenzimplementierung, 1:1 lauffähig in Node, siehe Abschnitt 10).
- `planer-params.js` – SYS, SYSK, PROD, sysParams, defP, MAT, FIELDS, Heat.DEF unverändert kopiert.

Kennzeichnung in diesem Dokument:
- **[Fakt]** = direkt aus dem Code abgelesen bzw. durch Ausführen bestätigt (Standard, wenn nichts dasteht).
- **[Deutung]** = meine Interpretation der fachlichen Absicht.
- **[Unsicher]** = Deutung nicht gesichert, bitte prüfen.

Alle Längen in mm, Flächen in m² (Ergebnis), Winkel kommen nicht vor.

---

## 1. Überblick

Der Kern belegt eine Polygonfläche (Raum, optional Hindernisse) mit **parallelen Bändern** konstanter Breite quer zur Verlegerichtung:

```
Plattenreihe(1., Breite fr) | Leiste | Plattenreihe (W) | Leiste | ... | letzte Plattenreihe (Rest)
```

Bei Systemen ohne Leisten (stripW = 0) folgen die Plattenreihen direkt aufeinander. Jedes Band wird auf **freie Intervalle** entlang der Laufrichtung reduziert (1D-Problem je Reihe). In jeder Reihe liegen die Stücke auf einem **periodischen Raster** (Periode P = Stücklänge + Stirnfuge); einzige Freiheit je Reihe ist die **Phase** (Lage des Rasters). Die Phasen werden so gewählt, dass (a) Stoßfugen zur Vorreihe mindestens `minOff` versetzt sind, (b) keine zu kurzen Stücke entstehen, (c) – optional – möglichst wenig Platten/Leisten gebraucht werden. Danach werden die Stücke zu Platten/Leisten gruppiert (Reststück-Verwendung), nummeriert und Kennzahlen gebildet.

Öffentliche Funktionen: `compute(room,opt)`, `plan(room,opt)`, `pooled(list)`; außerdem exportiert: `SYS, offsetPoly, band, areaOf, layRow, layRows, optimize, groupPlates, groupStrips`.

---

## 2. Datenmodell

### 2.1 Eingabe `room`

```ts
type Pt = {x:number, y:number};                 // Plan-Koordinaten, mm
type Obstacle = {pts: Pt[]} | {x:number,y:number,w:number,h:number};  // Polygon oder achsparalleles Rechteck
interface Room { pts: Pt[]; obstacles?: Obstacle[]; params: Params; }
interface Opt  { fast?: boolean }               // fast = keine neue Optimierung (beim Ziehen in der Oberfläche)
```

- `pts`: einfacher geschlossener Polygonzug (ohne Wiederholung des ersten Punkts), Umlaufsinn beliebig. Konkave Räume sind erlaubt.
- Hindernisse = Wände/Stützen aus der Skizze (Polygone) plus Sperrflächen (Rechtecke).

### 2.2 Parameter `params` (alle mm, außer wo vermerkt)

| Schlüssel | Bedeutung | Wirkung im Code |
|---|---|---|
| `system` | Systemschlüssel (`steico40`, `steico60`, `base40`, `gutex40`) | wählt `SYS[system]` (Fallback `steico40`) für Flags `butt`, `noStrips`, Warn-Grenzen, `rulePcs` |
| `thick` | Dicke (Text) | nur Anzeige, nicht in der Rechnung |
| `plateL` (L) | Platte Deckmaß Länge | Rasterlänge der Plattenreihen |
| `plateW` (W) | Platte Deckmaß Breite | Höhe der Plattenbänder |
| `stripW` (SW) | Leiste Deckbreite | Höhe der Leistenbänder; 0 = keine Leisten |
| `stripL` (SL) | Leistenlänge | Rasterlänge der Leistenreihen |
| `gap` | Randabstand der Platten zu Wand/Hindernis | Polygon-Offset (Raum nach innen, Hindernisse nach außen) |
| `stripWall` | Abstand Leistenende zur Wand (absolut ab Wand) | Leisten-Segmente werden an beiden Enden um `max(0, stripWall − gap)` gekürzt |
| `stripGap` | Stirnfuge zwischen zwei Leisten | Rasterperiode Leisten = SL + stripGap |
| `minStrip` | Mindestlänge Leistenstück | Strafterm/Warnung |
| `offStrip` | Mindest-Stoßversatz Leiste zur vorigen Leistenreihe | Strafterm/Warnung |
| `minPlate` | Mindestlänge Plattenstück | Strafterm/Warnung |
| `offPlate` | Mindest-Stoßfugenversatz Platte zur vorigen Plattenreihe | Strafterm/Warnung |
| `minEdgeRow` | Mindestbreite Anfangs-/Endreihe | **nur Warnung und Vorschlagsrechnung**, wird nicht erzwungen |
| `firstRow` | Breite der 1. Plattenreihe | begrenzt auf ≤ W; bei `symm` überschrieben |
| `symm` (bool) | Randreihen gleich breit | berechnet `fr` aus Raumtiefe (Abschnitt 4.3) |
| `dielen` (`'x'`/`'y'`) | Richtung der späteren Dielen im Plan | `'x'` ⇒ Koordinaten werden getauscht (Abschnitt 4.1) |
| `flip` (`'0'`/`'1'`, String!) | Verlegebeginn: 0 = oben/links, 1 = unten/rechts | spiegelt die Querachse v |
| `kerf` | Sägeschnittbreite | Reststück-Längen, Gruppierung |
| `reuse` (bool) | Reststücke weiterverwenden | ohne: jedes Stück = eigene Platte/Leiste |
| `opt` (bool) | Verschnitt optimieren (Platten) | Simulated Annealing über Phasen (nur mit `reuse`) |
| `optStrip` (bool) | Leisten-Zuschnitt optimieren | dito für Leisten (nur mit `reuse`) |
| `poolEdge` (bool) | Randreihen aus Platten/Resten besäumen | Teilbreite Randreihen teilen den Restepool mit den Vollreihen |
| `halves` (bool) | Längsrest der 1. Reihe in der letzten Reihe nutzen | 1. und letzte Reihe teilen sich Platten, wenn `hF + hL + kerf ≤ W` |
| `waste` (%) | Verschnittzuschlag | nur Bestellmenge: `ceil(Anzahl·(1+waste/100) − 1e-9)` |
| `avoidNarrow` (bool), `narrowMin` | schmale Streifen vermeiden, Mindest-Streifenbreite | `plan()` sucht `firstRow` automatisch (Abschnitt 7) |
| `edge` | nur in Altdaten (`"nf"`) | **im Rechenkern nicht verwendet** [Unsicher: vermutlich früher Kantenart Nut+Feder; heute ersetzt durch `SYS.butt`] |

Hinweis: Der Auftrag nennt `first` und `opt` als Parameter. `first` ist ein **System**-Feld (Faktor), kein Raum-Parameter: `firstRow = plateW · first` beim Systemwechsel.

### 2.3 Systemwerte `SYS` (exakt wie im Code)

| Feld | steico40 | steico60 | base40 | gutex40 |
|---|---|---|---|---|
| name | STEICOfloor 40 mm | STEICOfloor 60 mm | STEICObase 40 mm (stumpf, ohne Leisten) | GUTEX Thermosafe-nf 40 mm |
| thick | '40' | '60' | '40' | '40' |
| plateL | 1186 | 1183 | 1350 | 1170 |
| plateW | 366 | 363 | 600 | 360 |
| stripW | 50 | 50 | 0 | 54 |
| stripL | 2000 | 2000 | 2000 | 2000 |
| gap | 10 | 10 | 10 | 10 |
| stripWall | 10 | 10 | 0 | 20 |
| stripGap | 3 | 3 | 0 | 2 |
| minStrip | 500 | 500 | 0 | 500 |
| offStrip | 500 | 500 | 0 | 1000 |
| minPlate | 250 | 250 | 250 | 250 |
| offPlate | 250 | 250 | 250 | 250 |
| minEdgeRow | 0 | 0 | 0 | 120 |
| first (Faktor für firstRow) | 0.5 → 183 | 0.5 → 181.5 | 1 → 600 | 1 → 360 |
| gapR (zul. Randabstand, nur Warnung) | [5,12] | [5,12] | null | null |
| sgR (zul. Stirnfuge Leiste, nur Warnung) | [1,5] | [1,5] | null | [1,3] |
| rulePcs (Faustwert Leisten/m²) | 1.3 | 1.3 | 0 | 1.35 |
| ruleTxt | 1,3 Leisten/m² | 1,3 Leisten/m² | – | 2,7 lfm Leiste/m² |
| src | STEICO-Anleitung | STEICO-Anleitung | STEICObase-Merkblatt | GUTEX-Datenblatt |
| butt / noStrips | – | – | true / true | – |

Code-Kommentare zu den Quellen: STEICObase „Merkblatt 12/2023: 1350 × 600, Verband mit mind. 250 mm Versatz“. In der Oberfläche sind `minPlate` und (bei GUTEX) `offPlate` als „Annahme“ markiert; bei base auch `gap`. Die Materialliste nennt das Nennmaß der STEICOfloor-Platte als 1200 × 380 (Deckmaß 1186 × 366). **Die Herstellerwerte sind aus dem Code übernommen, nicht gegen die Herstellerunterlagen geprüft – vor Verwendung fachlich freigeben lassen.**

`SYSK = ['thick','plateL','plateW','stripW','stripL','gap','stripWall','stripGap','minStrip','offStrip','minPlate','offPlate','minEdgeRow']` – diese Schlüssel werden beim Systemwechsel aus `SYS` in die Raum-Parameter kopiert (`sysParams`); zusätzlich `firstRow = plateW·first` und bei `noStrips`: `symm = false`.

### 2.4 Vorgaben `defP`

| | floor (STEICOfloor) | base (STEICObase) |
|---|---|---|
| System | steico40 | base40 |
| dielen | 'x' | 'x' |
| flip | '0' | '0' |
| kerf | 3 | 3 |
| reuse | true | true |
| opt | true | true |
| poolEdge | true | true |
| halves | true | true |
| symm | true | false |
| waste | 0 | 0 |
| optStrip | true | false |
| avoidNarrow | false | false |
| narrowMin | 150 | 200 |

`PROD = {floor:{name:'STEICOfloor',kind:'boden'}, base:{name:'STEICObase',kind:'boden'}, heat:{name:'Heizplatten',kind:'decke'}}`. `gutex40` ist in `SYS` definiert, aber in der Systemauswahl der Oberfläche nicht angeboten.

### 2.5 Ergebnis von `compute`

```ts
{ ok:false, warn:string[] }  |
{ ok:true, warn:string[], sys, rip, optInfo, optS, narrow, pool,
  firstRow,                  // tatsächlich verwendete Breite der 1. Reihe (fr)
  T, Ti,                     // Transformation Plan→(u,v) und zurück
  R, O,                      // versetztes Raumpolygon / Hindernisse in (u,v)
  bands,                     // [{kind:'plate'|'strip', v0, v1, segs:[[u0,u1],...], part?, sep?}]
  plates,                    // [{u0,u1,v0,v1,len,h,type:'full'|'start'|'end'|'both',part,seq,nr,bd}]
  strips,                    // [{u0,u1,v0,v1,len,h,full,seq,nr}]
  rowsP, rowsS, area, edge, lastRow, lastKind,
  plateCount, stripCount, plateOrder, stripOrder,
  plateFull, plateCutPieces, stripFull, stripCutPieces, stripCutFrom,
  stripMeters, ruleStrips, noStrips, butt, plateWaste,
  plateCuts:[{k:nr,c:'Länge × Breite'}], stripCuts:[{k:nr,c:'Länge'}] }
```

---

## 3. Geometrie-Bausteine

Konstante `EPS = 0.01` mm.

### 3.1 `clean(p)`
Entfernt aufeinanderfolgende Punkte mit Abstand ≤ EPS und einen Schlusspunkt, der auf dem ersten liegt.

### 3.2 `offsetPoly(pts, d)` – d > 0 verkleinert, d < 0 vergrößert
1. `p = clean(pts)`; weniger als 3 Punkte → `[]`.
2. Umlaufsinn normieren: doppelte Fläche `area2 = Σ(a.x·b.y − b.x·a.y)`; wenn negativ, Punktfolge umkehren.
3. Für jede Ecke b mit Vorgänger a und Nachfolger c: Einheitsrichtungen `d1 = (b−a)/|b−a|`, `d2 = (c−b)/|c−b|`; Normalen `n1 = (−d1.y, d1.x)`, `n2 = (−d2.y, d2.x)`; `cr = d1.x·d2.y − d1.y·d2.x`.
   - `p1 = b + n1·d`. Wenn `|cr| < 1e-9` (kollinear): Ecke = p1.
   - sonst `p2 = b + n2·d`, `t = ((p2.x−p1.x)·d2.y − (p2.y−p1.y)·d2.x)/cr`, Ecke = `p1 + t·d1` (Schnitt der beiden parallel verschobenen Kanten, Gehrungsecke).

Vereinfachung: keine Behandlung von Selbstüberschneidungen, verschwindenden Kanten oder Abrundung; bei sehr spitzen Ecken wandert die Ecke weit. Für übliche Räume mit kleinem `gap` unkritisch.

### 3.3 `xsect(poly, v)` – Querschnitt bei v
Für jede Kante p→q: schneidet, wenn `(p.y > v) !== (q.y > v)`; Schnitt-u = `p.x + (v − p.y)/(q.y − p.y)·(q.x − p.x)`. Schnittstellen sortieren, paarweise zu Intervallen zusammenfassen (Even-Odd), Intervalle ≤ EPS verwerfen.

### 3.4 `sub(A, B)` / `free(room, obs, v)` / `merge(iv)`
- `free` = `xsect(room,v)` abzüglich `xsect(o,v)` aller Hindernisse.
- `sub`: für jedes b aus B und jedes a: ohne Überlappung (`b1 ≤ a0` oder `b0 ≥ a1`) bleibt a; sonst linker Rest `[a0,b0]`, falls `b0 − a0 > EPS`, und rechter Rest `[b1,a1]`, falls `a1 − b1 > EPS`.
- `merge`: sortieren, zusammenfassen wenn `s0 ≤ l1 + EPS`.

### 3.5 `crit(room, obs, v0, v1)` – kritische Höhen
`[v0, v1]` plus alle Eckpunkt-y von Raum und Hindernissen mit `v0+EPS < y < v1−EPS`; sortiert, Werte näher als `2·EPS` am Vorgänger entfernt.

### 3.6 `band(room, obs, v0, v1)` – freie Segmente einer Reihe (**Vereinigung**, entspricht `bandAny` im heat-Block)

```
c = crit(...); all = []
für jedes Teilintervall [c[i], c[i+1]]:
    A = free(c[i] + EPS);  B = free(c[i+1] − EPS)
    wenn A.length == B.length:  paarweise Hülle [min(a0,b0), max(a1,b1)] → all
    sonst:                      alle A und alle B → all
return merge(all).filter(Länge > 1)
```

**Behandlung schräger Kanten und Hindernisse [Fakt, durch Test bestätigt]:**
- Der floor-Block kennt nur diese eine Variante (Vereinigung). `bandFull` (Schnittmenge = Bereich, in dem das Band über die **volle** Breite frei ist) existiert nur im heat-Block; `bandMin/bandMax` gibt es nicht.
- Ein Segment reicht also so weit, wie das Band **irgendwo** frei ist. An einer schrägen Wand endet das Rechteck der Platte an der längsten Stelle; die Platte wird real schräg abgeschnitten, gerechnet wird aber das umschließende Rechteck (Länge = größte Ausdehnung). Der Schrägschnitt selbst ist nicht modelliert.
- Ein Hindernis, das nur einen Teil der Bandhöhe belegt, **teilt die Reihe nicht** – die Platte läuft rechnerisch durch und wird real ausgeklinkt. Erst wenn das Hindernis das Band über die ganze Höhe sperrt, entstehen zwei Segmente (siehe Beispiele B4/B5).
- Folge: Materialbedarf ist eher auf der sicheren Seite; Flächen in Hindernissen innerhalb teilbelegter Reihen werden nicht abgezogen.

### 3.7 `areaOf(room, obs)` – Nettofläche (mm²)
Trapezregel zwischen allen kritischen Höhen über die gesamte Raumhöhe: `Σ (len(c[i]+EPS) + len(c[i+1]−EPS))/2 · (c[i+1] − c[i])`, `len(v)` = Summe der freien Intervalle. Für Polygone exakt bis auf EPS-Effekte.

---

## 4. `compute(room, opt)` Schritt für Schritt

### 4.1 Koordinaten / Drehung

```
swap = (dielen === 'x');   sg = (+flip) ? −1 : 1
T(q)  = { x: swap ? q.y : q.x,   y: (swap ? q.x : q.y) · sg }      // Plan → (u, v)
Ti(q) = swap ? { x: q.y·sg, y: q.x } : { x: q.x, y: q.y·sg }       // (u, v) → Plan
```

- **u** = Laufrichtung der Platten/Leisten (Reihe), **v** = Stapelrichtung der Reihen. Verlegebeginn bei kleinstem v.
- `dielen='y'`: u = Plan-x, Reihen liegen waagrecht und stapeln sich in Plan-y. `dielen='x'`: u = Plan-y, Reihen laufen senkrecht und stapeln sich in Plan-x.
- **[Deutung]** „Dielenrichtung“ meint die später quer auf die Leisten geschraubten Dielen; Platten und Leisten laufen also **rechtwinklig** zur gewählten Dielenrichtung. Die base-Oberfläche beschriftet denselben Parameter mit „Plattenreihen quer zu“.
- `flip='1'` negiert v: Beginn an der gegenüberliegenden Seite (Plan unten bzw. rechts). u wird nie gespiegelt – in Laufrichtung beginnt jede Reihe immer am kleinen u (Plan links bzw. oben). **[Unsicher]** ob „oben“ in der Oberfläche kleinem y entspricht (SVG-üblich, nicht geprüft).
- `flip` ist ein String; `+'0'` ist 0. In TypeScript besser als boolean modellieren.
- Rechtecke `{x,y,w,h}` werden vor der Transformation in 4 Eckpunkte umgewandelt.

### 4.2 Randabstand

```
rawRoom = pts.map(T);   rawObs = obstacles.map(→Polygon).map(T)
R = offsetPoly(rawRoom, +gap)        // Raum nach innen
O = rawObs.map(o => offsetPoly(o, −gap))   // Hindernisse nach außen
vmin = min(R.y), vmax = max(R.y)
```

Fehler: `pts` < 3 → `ok:false, 'Noch kein Raum gezeichnet.'`; `R` < 3 Punkte → `'Raumgeometrie ungültig.'`; Materialprüfung `L>0 && W>0 && (SW>0 || sys.noStrips) && SL>0 && (symm || firstRow>0)` sonst `'Materialmaße unvollständig.'`.

Flags: `butt = !!sys.butt` (stumpfe Kante, Reste frei verwendbar), `noStrips = !!sys.noStrips || !(SW>0)`.

### 4.3 Breite der ersten Reihe

```
fr = min(firstRow, W)
wenn symm:
    H0 = vmax − vmin
    k  = max(0, ceil((H0 − SW − 2·W)/(W + SW) − 1e-9))      // Anzahl voller Innenreihen
    f  = (H0 − (k+1)·SW − k·W) / 2
    wenn f ≥ 20:  fr = min(f, W)
```

Herleitung laut Code-Kommentar: `Raumtiefe = 2·f + k·W + (k+1)·SW`; kleinstes k mit f ≤ W, d. h. breitestmögliche gleiche Randreihen. Bei f < 20 bleibt es beim eingegebenen `firstRow`. Für Systeme ohne Leisten gilt dieselbe Formel mit SW = 0. Die Symmetrie bezieht sich auf die Gesamthöhe des versetzten Polygons (Bounding-Box in v), nicht auf lokale Raumtiefen.

### 4.4 Bänder

```
v = vmin; first = true
solange v < vmax − EPS:
    h = first ? fr : W;  first = false
    bands.push({kind:'plate', v0:v, v1:min(v+h, vmax)});  v += h
    wenn v ≥ vmax − EPS: break
    wenn SW > 0:  bands.push({kind:'strip', v0:v, v1:min(v+SW, vmax)});  v += SW
```

Die letzte Reihe ist der Rest (abgeschnitten bei vmax). Endet die Folge mit einer Leiste, gibt es eine Warnung (Abschnitt 6.3), gerechnet wird trotzdem.

### 4.5 Freie Segmente je Band

```
sd = max(0, stripWall − gap)
für jedes Band b:
    b.segs = band(R, O, b.v0, b.v1)
    wenn Leiste:  b.segs = b.segs.map([x,y] → [x+sd, y−sd]).filter(Länge > 1)
```

Die Leisten-Enden haben damit `stripWall` Abstand zur Wand **und** zu Hindernissen (Kürzung an jedem Segmentende). Bänder ohne Segmente fallen aus der weiteren Rechnung.

### 4.6 Zuordnung der Plattenreihen zu Restepools

```
pbs = Plattenbänder mit Segmenten;  fB = erstes, lB = letztes
b.part = (b.v1 − b.v0 < W − EPS)                         // Reihe mit Teilbreite
rip = null
wenn !butt && fB !== lB && fB.part && lB.part:
    hF, hL = Höhen;  fits = hF + hL + kerf ≤ W + EPS
    rip = { hF, hL, fits, used: fits && halves, pooled: poolEdge && !(fits && halves) }
paired(b) = rip?.used && (b === fB || b === lB)
b.sep = !butt && b.part && (!poolEdge || paired(b))
```

Bedeutung:
- **sep = false** → Stücke der Reihe gehen in den gemeinsamen Pool („wide“).
- **sep = true, nicht paired** → die Reihe hat einen eigenen Pool (Paarung nur innerhalb der Reihe).
- **paired** (Option `halves`) → erste und letzte Reihe teilen sich Platten: aus einer Platte wird längs ein Streifen der Breite hF und einer der Breite hL geschnitten. Bedarf = `max(Bedarf erste, Bedarf letzte)`.
- Bei `butt` gibt es keine Trennung; alles wird zweidimensional gepackt (`packButt`).

### 4.7 Reihen legen

Für `kind` in `['plate','strip']` (Platten zuerst):

```
rows = Bänder dieser Art mit Segmenten
Platten:  res = layRows(segs, L,  0,        minPlate, offPlate, kerf)
Leisten:  res = layRows(segs, SL, stripGap, minStrip, offStrip, kerf)
Leisten, wenn optStrip && reuse:  res = optimize(..., costS, key, fast);  optS = {before, after}
Platten:  before = cost(res);  wenn opt && reuse: res = optimize(..., cost, key, fast)
          optInfo = {before, after: cost(res), on: opt && reuse}
```

Platten liegen ohne Stirnfuge (g = 0), Leisten mit `stripGap`. Platten- und Leistenreihen werden **unabhängig** voneinander gelegt: der Versatz wird jeweils nur gegen die vorige Reihe **derselben Art** geprüft; Plattenstöße und Leistenstöße werden nicht gegeneinander abgestimmt.

Danach je Reihe Stücke übernehmen:
- Platte: `{u0,u1,v0,v1,len,h, type}` mit `type = full` (kein Schnitt), `start` (nur links geschnitten, `cs`), `end` (nur rechts geschnitten, `ce`), `both`.
- Leiste: `{…, full: !cs && !ce}`.
- Zähler: `rowsP/rowsS`, `badP/badS += offV`, `shortP/shortS += short`.

---

## 5. Reihen-Algorithmen

### 5.1 `place(segs, phase, L, P, minPiece)`

Rasterlinien bei `s = phase + k·P`; ein Rasterstück belegt `[s, s+L]`, danach Fuge `P − L`.

```
für jedes Segment [a,b]:
    sp = []
    für k = floor((a − phase)/P), k+1, ...:
        s = phase + k·P;  wenn s ≥ b − EPS: break
        x0 = max(a, s);  x1 = min(b, s + L);  wenn x1 − x0 ≤ EPS: continue
        sp.push({a:x0, b:x1, len:x1−x0, cs: x0 > s + EPS, ce: x1 < s + L − EPS})
    joints += (sp[i].a + sp[i−1].b)/2  für i ≥ 1          // Fugenmitte
    wenn sp.length > 1:  short += Anzahl Stücke mit len < minPiece − EPS
    pieces += sp
return {pieces, joints, short}
```

- `cs` = am Anfang (links) geschnitten, `ce` = am Ende (rechts) geschnitten.
- Die Phase gilt für **alle** Segmente einer Reihe gemeinsam (durchgehendes Raster auch über Hindernisse hinweg).
- Ein einzelnes Stück in einem Segment gilt nie als „zu kurz“ (Nische ist eben so kurz).

### 5.2 `offCount(r, prev, minOff)`
Anzahl der Fugen j von r, zu denen es in `prev.joints` eine Fuge q mit `|q − j| < minOff − EPS` gibt (0, wenn keine Vorreihe/keine Fugen). Geprüft wird nur der u-Abstand, nicht ob die Stücke sich tatsächlich berühren.

### 5.3 `layRow(segs, L, g, minPiece, minOff, prev, kerf)` – eine Reihe (Greedy)

```
P = L + g
keine Segmente → {pieces:[], joints:[], short:0, offV:0, score:0, left:null, phase:0}
main = längstes Segment (bei Gleichstand das erste)
Kandidaten f (= Länge des ersten Stücks im Hauptsegment; phase = main[0] + f − L), in dieser Reihenfolge:
  1. prev.left, falls vorhanden, ≥ minPiece und < L − EPS            // Reststück der Vorreihe
  2. L, L/2, 2L/3, L/3
  3. für jede Fuge q der Vorreihe und d ∈ {minOff, −minOff, minOff+g, −minOff−g}:
        f = ((q + d − main[0]) mod P + P) mod P;  nur wenn EPS < f ≤ L
  4. f = L−10, L−20, ... bis max(minPiece, 10)
für jedes f:  r = place(segs, main[0]+f−L, ...);  r.offV = offCount(r, prev, minOff)
              r.score = r.offV·1000 + r.short·100
              erstes r mit strikt kleinerem score gewinnt; bei score 0 sofort abbrechen
left:  inMain = Stücke innerhalb des Hauptsegments;  last = letztes davon
       best.left = (last && last.ce && inMain.length > 1) ? L − last.len − kerf : null
```

`left` ist die Länge des Reststücks der letzten Platte dieser Reihe; die nächste Reihe versucht, damit zu beginnen („Reststück-Verlegung“).

### 5.4 `layRows(rows, L, g, minPiece, minOff, kerf)` – alle Reihen einer Art

1. **Greedy**: `prev = null; für jede Reihe: prev = layRow(..., prev, kerf)`.
2. Wenn alle `score === 0` (oder keine Reihen): Greedy-Ergebnis zurück.
3. Sonst **dynamische Programmierung (kürzester Weg / Viterbi)** über Phasen-Kandidaten:
   - `mod(x) = ((x mod P)+P) mod P`, Schlüssel `key(x) = round(mod(x)·100)`; Kandidatenmenge (eindeutig nach Schlüssel):
     - `base + k·10` für `k·10 < P`, mit `base = rows[0][0][0]` (Anfang des ersten Segments der ersten Reihe);
     - je Reihe i: Greedy-Phase und `m[0] + f − L + d` für `f ∈ {L, L/2, 2L/3, L/3}`, `d ∈ {0, ±minOff, ±(minOff+g)}` (m = Hauptsegment der Reihe).
   - Knotenkosten Reihe i, Phase x: `short·100 + (key(x) === key(greedy[i].phase) ? 0 : 0.3)`.
   - Kantenkosten: `1000 · offCount(r_i(x), r_{i−1}(y), minOff)`.
   - Minimum über alle Pfade; Rückverfolgung; danach `offV`/`score` je Reihe neu berechnen.
4. Das DP-Ergebnis wird nur übernommen, wenn seine Score-Summe **kleiner** ist als die des Greedy-Ergebnisses.

### 5.5 Kostenfunktionen für die Optimierung

**Platten, nicht stumpf:**
```
cnt(ps):  wenn !reuse: ps.length
          n = Anzahl Stücke mit cs === ce            // 'full' UND 'both' zählen je 1
          st = Längen der 'start'-Stücke absteigend; en = Längen der 'end'-Stücke absteigend
          für jedes x in st:  i = erstes en mit en[i] + x + kerf ≤ L + EPS;  wenn gefunden: entfernen;  n++
          return n + verbleibende en
cost(rp): c  = Σ cnt(Reihe) über sep-Reihen, die nicht paired sind
          cf/cl = cnt(erste) / cnt(letzte), wenn paired
          return c + cnt(alle Nicht-sep-Stücke gemeinsam) + max(cf, cl)
```
**Platten, stumpf:** `cost = packButt(alle Stücke {len, h = Reihenhöhe}, L, W, kerf, reuse).length`.

**Leisten:** `costS = Anzahl ganzer Leisten + Anzahl Behälter` bei First-Fit-Decreasing der geschnittenen Längen in Behälter SL (Rest nach Einlegen `−= c + kerf`, neuer Behälter `SL − c − kerf`).

Abweichung `cnt` ↔ `groupPlates`: `cnt` zählt jedes `both`-Stück als eigene Platte, `groupPlates` legt sie in vorhandene Reste. Die Zielgröße überschätzt daher bei Räumen mit Hindernissen leicht; die ausgegebene Stückzahl stammt aus `groupPlates`.

### 5.6 `optimize(rows, init, L, g, minPiece, minOff, kerf, cost, key, fast)` – Simulated Annealing

```
n = rows.length;  P = L + g;  wenn n < 2: return init
build(ph) = Reihen mit place() legen, offV/score neu berechnen
wenn memo.has(key): return build(memo.get(key))
wenn fast: return init
mains[i] = längstes Segment der Reihe i
score(st) = Σ_i [ offCount(st[i], st[i−1])·1000 + st[i].short·100 ] + cost(st.map(pieces))
Zufall (deterministisch):  seed = 987654321
    rnd() = (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
cur = build(init.phasen);  s0 = score(cur);  IT = min(12000, 1500·n);  cs = bs = s0;  best = Phasen
für it = 0 .. IT−1:
    i = floor(rnd()·n);  old = cur[i];  m = mains[i];  u = rnd()
    wenn u < 0.45:                                     // gezielt: an ein Reststück einer anderen Reihe anpassen
        pj = cur[(i + 1 + floor(rnd()·(n−1))) mod n].pieces
        e  = letztes Stück von pj mit ce && !cs;   st = erstes Stück von pj mit cs && !ce
        wenn rnd() < 0.5 && e:   ph = m[0] − e.len − kerf           // 1. Stück der Reihe i = Rest von e (L − e.len − kerf)
        sonst wenn st:           f = (((m[1]−m[0]) − (L − st.len − kerf)) mod P + P) mod P;  ph = m[0] + f − L
                                                                    // letztes Stück der Reihe i = Rest von st
        sonst: continue                                             // Iteration verbraucht
    sonst wenn u < 0.75:  ph = m[0] − floor(rnd()·P)                // beliebige Phase (1-mm-Raster)
    sonst:                ph = old.phase + round((rnd() − 0.5)·120) // kleine Verschiebung ±60 mm
    cur[i] = place(rows[i], ph, ...);  c2 = score(cur);  T = 0.8·(1 − it/IT)
    wenn c2 ≤ cs || rnd() < exp((cs − c2)/max(T, 0.02)):  cs = c2;  wenn c2 < bs: bs = c2, best = Phasen
    sonst: cur[i] = old
ph = (bs < s0) ? best : init.phasen
memo: höchstens ca. 80 Einträge (ältester wird entfernt), memo.set(key, ph);  return build(ph)
```

- Reihenfolge der `rnd()`-Aufrufe ist ergebnisrelevant (im Zweig u < 0.45 wird `rnd() < 0.5` immer ausgewertet; die Akzeptanz-Zufallszahl nur bei `c2 > cs`). Wer bitgleiche Ergebnisse will, muss den Generator (32-Bit-LCG mit `Math.imul`) und die Aufrufreihenfolge exakt nachbauen.
- Übernommen wird nur ein Ergebnis mit **kleinerem** Gesamtscore als der Start; Regelverletzungen (1000/100) wiegen immer schwerer als eine Platte (1).
- Abbruch: feste Iterationszahl, kein Frühabbruch.
- Memo-Schlüssel Platten: `JSON([Segmente je Reihe auf 0,1 mm gerundet, sep-Kennung je Reihe (0/1/2), bei butt Reihenhöhen ×10 sonst 0, L, W, minPlate, offPlate, kerf])`; Leisten: `'S' + JSON([Segmente, SL, stripGap, minStrip, offStrip, kerf])`. `reuse/halves/poolEdge` stecken nur indirekt (sep-Kennung) im Schlüssel.

---

## 6. Stückliste, Nummerierung, Kennzahlen

### 6.1 Gruppierung

`seq` = laufender Index in Verlegereihenfolge (Reihe für Reihe, in der Reihe von kleinem u nach großem).

**`groupPlates(ps, L, kerf, reuse)`** (Nut+Feder-Logik: eine Platte liefert höchstens ein Endstück und ein Anfangsstück):
```
!reuse → jedes Stück eine Gruppe
ends = 'end'-Stücke absteigend nach Länge
für jedes 'start'-Stück s (absteigend):  b = erstes unbenutztes end mit e.len + s.len + kerf ≤ L + EPS → Paar
in seq-Reihenfolge:
    full  → {ps:[p], rem:0}
    start → mit Paar: {ps:[e,p], rem: L − p.len − e.len − 2·kerf};  ohne: {ps:[p], rem: L − p.len − kerf}
    end ohne Paar → {ps:[p], rem: L − p.len − kerf}
'both'-Stücke absteigend:  erste Gruppe mit rem ≥ len − EPS → hinein, rem −= len + kerf;  sonst neue Gruppe {rem: L − len − kerf}
```
[Deutung] `end` = rechts abgeschnittenes Stück behält das linke Profil; der Rest der Platte (mit rechtem Profil) kann nur als `start` (links geschnitten) weiterverwendet werden. `both` hat kein Profil und passt in jeden Mittelrest.

**`packButt(ps, L, W, kerf, reuse)`** (stumpfe Platten, 2D-Guillotine, keine Drehung):
```
Stücke {len, h} sortiert nach h absteigend, dann len absteigend
!reuse oder volles Stück (len ≥ L−EPS && h ≥ W−EPS) → eigene Platte
sonst: bestpassendes freies Rechteck f mit f.len ≥ len−EPS && f.wid ≥ h−EPS, minimal (f.wid−h)·1e4 + (f.len−len);
       keins → neue Platte {len:L, wid:W}
       Reste:  a = {len: f.len − len − kerf, wid: f.wid}        // in Längsrichtung, volle Breite
               b = {len: len,               wid: f.wid − h − kerf}   // neben dem Stück
       behalten nur, wenn len ≥ 50 und wid ≥ 20
```

**`groupStrips(ps, SL, kerf, reuse)`**: ganze Leisten (oder `!reuse`) je eine Gruppe (`rem:0`); geschnittene Stücke absteigend per First-Fit in Gruppen mit `rem ≥ len − EPS` (`rem −= len + kerf`), sonst neue Gruppe `rem = SL − len − kerf`. Leisten haben keine Profilenden.

**Zusammenbau in `compute`:**
```
wideG = butt ? packButt(alle Platten) : groupPlates(Platten aus Nicht-sep-Reihen)
lanes = je sep-Reihe groupPlates(Stücke der Reihe), sortiert nach erstem seq
narG  = wenn rip.used: i-te Gruppe der ersten Reihe + i-te Gruppe der letzten Reihe = eine Platte
        (Anzahl = max(|A|,|B|)); dazu alle übrigen lanes
plateG = number([...wideG, ...narG], '');   stripG = number(groupStrips(strips, SL, kerf, reuse), 'L')
```

**`number(G, pre)`**: Gruppen nach kleinstem `seq` sortieren; Nummer `pre + (i+1)`, bei mehreren Stücken einer Gruppe zusätzlich `a, b, c …` in seq-Reihenfolge (z. B. `7a`, `7b`, Leisten `L3a`).

### 6.2 Kennzahlen

| Feld | Formel |
|---|---|
| `plateCount`, `stripCount` | Anzahl Gruppen |
| `plateOrder`, `stripOrder` | `ceil(count · (1 + waste/100) − 1e-9)` |
| `area` | `areaOf(rawRoom, rawObs)/1e6` – Nettofläche **ohne** Randabstand, Hindernisse abgezogen |
| `edge` | Umfang Raum + Umfang aller Hindernisse (unversetzt) in m [Deutung: Länge Randdämmstreifen] |
| `plateWaste` | `1 − Σ(len·h)/(plateCount·L·W)` – mit Rechteckmaßen der Stücke (NaN, wenn plateCount = 0) |
| `plateFull` | Gruppen mit genau einem Stück, das `full` ist und `h ≥ W − EPS` |
| `plateCutPieces` | Stücke mit `type ≠ full` oder `h < W − EPS` |
| `stripFull`, `stripCutPieces` | Stücke ganz / geschnitten |
| `stripCutFrom` | Leisten-Gruppen, die geschnitten werden (erstes Stück nicht ganz oder mehrere Stücke) |
| `stripMeters` | Σ Leistenstück-Längen / 1000 |
| `ruleStrips` | `ceil(area · rulePcs − 1e-9)` (Faustwert zum Vergleich), `null` wenn rulePcs = 0 |
| `lastRow`, `lastKind` | Höhe und Art des letzten Bandes |
| `plateCuts`, `stripCuts` | Zuschnittliste `{k: Nummer, c: 'Länge × Breite'}` (gerundet auf mm) |
| `pool` | Stücke für raumübergreifende Restnutzung: butt `{butt:true, pieces:[{len,h}], sep:0}`, sonst `{wide:[{type,len}], sep: narG.length}`; dazu `strips:[{len,full}]` |

### 6.3 Warnungen (Texte im Code, hier sinngemäß)

- Randabstand außerhalb `gapR`; Stirnfuge außerhalb `sgR`; `stripWall`, `offPlate`, `offStrip` kleiner als Systemwert.
- Erste Reihe schmaler als `minEdgeRow` (`min(fr, vmax−vmin) < minEdgeRow − EPS`).
- `badP`/`badS` Stöße mit zu wenig Versatz; `shortP`/`shortS` zu kurze Stücke.
- Leistenstücke in Nischen kürzer als `minStrip` (Stücke < minStrip, die nicht als `short` gezählt wurden).
- Verlegung endet mit Leiste am Rand; oder letzte Plattenreihe schmaler als `max(50, minEdgeRow)`. Dazu Vorschlag für `firstRow`: mit `H = vmax−vmin`, `pitch = W+SW`, `endOk(f) = f ≥ H || (r = (H−f) mod pitch; r < EPS || r − SW ≥ max(80, minEdgeRow))` wird für d = 1…W−1 der erste Wert aus `[W/2 − d, W/2 + d]` genommen, der `≥ max(80, minEdgeRow)`, `≤ W` und `endOk` ist.

### 6.4 `narrow` – schmalster Streifen

`m` = Minimum aus: Höhe erste/letzte Plattenreihe (`what='Randreihe'`) und – für jedes Band und jede Eckpunkt-Höhe v (auf 0,1 gerundet) von R und O, die mehr als 1 mm innerhalb des Bandes liegt und an der sich die freie Länge sprunghaft ändert (`|len(v−0.07..v−0.03) − len(v+0.03..v+0.07)| > 30`) – bei Plattenband `min(v − v0, v1 − v)`, bei Leistenband 0 (Leiste läuft in eine Stufe). Ergebnis `{m, what}`.

---

## 7. `plan(room, opt)` – automatische Breite der 1. Reihe

Nur wenn `avoidNarrow && narrowMin > 0`, sonst `compute`.

```
Kandidaten x = min(W, max(lim, 60)), +2, ... ≤ W + EPS:
    r = compute({...params, symm:false, firstRow:x}, {fast:true});  Abbruch bei !ok
    merke {x, m: lastKind === 'plate' ? r.narrow.m : 0, n: r.plateCount}
ok = Kandidaten mit m ≥ lim − EPS
wenn ok: sortiere nach n aufsteigend, dann m absteigend; die ersten 3 voll (mit Optimierung) rechnen;
         wähle kleinste plateCount, bei Gleichstand größeres m
sonst:   Kandidat mit größtem m
Ergebnis je Geometrie/Parameter gemerkt (memoN, ca. 60 Einträge); bei opt.fast ohne Memo: normales compute
r = compute(firstRow = f, symm = false);  r.autoRow = f;  ggf. Warnung 'Mindest-Streifenbreite … nicht erreichbar'
```

`symm` wird in diesem Modus ausgeschaltet.

## 8. `pooled(list)` – raumübergreifende Restnutzung

Eingabe: `[{r: Ergebnis von compute/plan, p: Parameter}]` für Räume **gleichen Systems**; Maße aus dem ersten Eintrag.
```
butt:   plates += packButt(alle pieces, L, W, kerf, true).length
sonst:  plates  = Σ r.pool.sep  +  groupPlates(alle wide-Stücke, L, kerf, true).length
strips  = groupStrips(alle Leistenstücke, stripL, kerf, true).length
```
Die Oberfläche bildet daraus `ceil(n · (1 + waste/100) − 1e-9)` (waste = Maximum der Räume) und nimmt das Minimum mit der Summe der Einzelräume.

---

## 9. Randfälle, Toleranzen, Vereinfachungen

**Toleranzen:** `EPS = 0.01` überall; kollinear `|cr| < 1e-9`; Segmente ≤ 1 mm werden verworfen; kritische Höhen näher als `2·EPS` zusammengefasst; Symmetrie nur bei `f ≥ 20`; packButt-Reste nur ab 50 × 20; Aufrunden mit `− 1e-9`; Phasenschlüssel im DP auf 0,01 mm, Memo-Schlüssel auf 0,1 mm.

**Vereinfachungen / bekannte Grenzen:**
1. Schräge Kanten und teilweise ins Band ragende Hindernisse: gerechnet wird das umschließende Rechteck (Abschnitt 3.6). Kein Abzug, kein Schrägschnitt-Modell, Reste aus Schrägschnitten werden nicht bewertet.
2. Versatzprüfung nur gegen die vorige Reihe derselben Art und nur über den u-Abstand – auch wenn die Reihen an der Stelle durch ein Hindernis getrennt sind oder eine leere Reihe dazwischen ausgefallen ist.
3. Platten- und Leistenstöße sind nicht aufeinander abgestimmt.
4. Ein Raster je Reihe über alle Segmente; Segmente hinter einem Hindernis können nicht separat verschoben werden.
5. `minEdgeRow`, `gapR`, `sgR` sind reine Warnungen.
6. Längsreste von Teilbreite-Reihen werden nur über `halves` (erste + letzte Reihe) genutzt; bei `poolEdge` wird nur in der Länge gepaart.
7. Längsrest-Paarung `halves` paart die i-te Platte der ersten mit der i-ten der letzten Reihe ohne Längenprüfung [Deutung: zulässig, weil beide Reihen aus ganzen Plattenlängen geschnitten werden; **[Unsicher]**, ob das bei sehr unterschiedlichen Segmentlängen der beiden Reihen immer aufgeht].
8. `offsetPoly` ohne Schutz gegen Selbstüberschneidung; konkave Engstellen < 2·gap können fehlerhafte Polygone geben.
9. `xsect` nutzt die Halboffen-Regel `(y > v)`; Abtastung immer bei `±EPS` neben Eckpunkten, dadurch keine Sonderfälle auf Eckhöhe.
10. Optimierung ist heuristisch und deterministisch (fester Startwert), kein Optimalitätsnachweis. Ergebnis hängt vom exakten Zufallsgenerator ab.
11. `cnt` (Zielgröße) und `groupPlates` (Ausgabe) behandeln `both`-Stücke unterschiedlich (Abschnitt 5.5).
12. `plateWaste` ist NaN ohne Platten; `flip` als String; `layRows` greift ohne Prüfung auf `rows[0][0][0]` zu (Reihen ohne Segmente sind vorher gefiltert).
13. Module-globale Memos (`memo`, `memoN`) – in einer Neuimplementierung als expliziter Cache führen.

---

## 10. Zahlenbeispiele (durch Ausführen des Originalcodes erzeugt)

**Ausführung real erfolgt:** `planer-floor.js` wurde unverändert mit Node v22 per `vm` geladen und `Floor.plan(room, {})` aufgerufen. Alle Zahlen unten sind Programmausgaben, nichts geschätzt. Aufbau der Parameter wie `defP` + `sysParams` (Abschnitt 2), Abweichungen sind je Beispiel genannt. Harness:

```js
const vm=require('vm'),fs=require('fs');const ctx={};vm.createContext(ctx);
vm.runInContext(fs.readFileSync('planer-floor.js','utf8')+';globalThis.Floor=Floor;',ctx);
const r=ctx.Floor.plan({pts,obstacles,params},{});
```

Koordinaten in den Tabellen sind (u,v) nach Transformation; Schreibweise `Nr[u0..u1 = Länge Typ]`. Überall `dielen='y'` (u = Plan-x), außer B7.

### B1 – STEICObase 40, Rechteck 4000 × 3000, ohne Leisten

Parameter: `defP.base()` mit `dielen='y'`, `opt=false` (L 1350, W 600, gap 10, kerf 3, minPlate 250, offPlate 250, firstRow 600, symm false).

Bänder (v): 10–610, 610–1210, 1210–1810, 1810–2410, 2410–2990 (letzte Reihe 580).

| Reihe | Stücke |
|---|---|
| 10–610 | 1[10..1360 = 1350 full] 2[1360..2710 = 1350 full] 3[2710..3990 = 1280 end] |
| 610–1210 | 4a[10..685 = 675 start] 5[685..2035 = 1350 full] 6[2035..3385 = 1350 full] 4b[3385..3990 = 605 end] |
| 1210–1810 | 7[1350 full] 8[1350 full] 9[1280 end] (wie Reihe 1) |
| 1810–2410 | 10a[675 start] 11[1350 full] 12[1350 full] 10b[605 end] |
| 2410–2990 | 13[1350 full] 14[1350 full] 15[1280 end] |

Erwartet: `plateCount 15`, `plateOrder 15`, `plateFull 8`, `plateCutPieces 9`, 17 Stücke, `plateWaste 0.02384`, `area 12`, `edge 14`, `rowsP 5`, `rowsS 0`, `stripCount 0`, `ruleStrips null`, `lastRow 580`, `rip null`, `narrow {m:580, what:'Randreihe'}`, keine Warnungen.
Mit `opt=true` identisch (`optInfo {before:15, after:15}`).
Nachvollzug Reihe 2: Rest der Reihe 1 = 1350 − 1280 − 3 = 67 < 250 → kein Kandidat; f = L gibt 2 Versatzfehler; f = L/2 = 675 passt (Fugen 685/2035/3385 gegen 1360/2710).

### B2 – STEICOfloor 40 mit Leisten, Rechteck 4000 × 3000, symmetrisch

Parameter: `defP.floor()` mit `dielen='y'`, `opt=false`, `optStrip=false` (L 1186, W 366, SW 50, SL 2000, gap 10, stripWall 10, stripGap 3, minStrip 500, offStrip 500, kerf 3, symm true).

`firstRow = 217` (H0 = 2980, k = 6, f = (2980 − 7·50 − 6·366)/2 = 217).
Bänder: p 10–227 | s 227–277 | p 277–643 | s 643–693 | p 693–1059 | s 1059–1109 | p 1109–1475 | s 1475–1525 | p 1525–1891 | s 1891–1941 | p 1941–2307 | s 2307–2357 | p 2357–2723 | s 2723–2773 | p 2773–2990.

Plattenreihen wechseln zwischen zwei Mustern:
- ungerade Reihen (1, 3, 5, 7): `[10..1196 full] [1196..2382 full] [2382..3568 full] [3568..3990 = 422 end]`
- gerade Reihen (2, 4, 6, 8): `[10..771 = 761 start] [771..1957 full] [1957..3143 full] [3143..3990 = 847 end]`
- Nummern: Reihe 1: 1, 2, 3, 4a; Reihe 2: 4b, 5, 6, 7; Reihe 3: 8, 9, 10, 11a; Reihe 4: 11b, 12, 13, 14; … Reihe 8: 25b, 26, 27, 28. (761 = 1186 − 422 − 3: Rest der Vorreihe.)

Leistenreihen wechseln ebenfalls:
- Reihen 1, 3, 5, 7: `[10..2010 = 2000 ganz] [2013..3990 = 1977]`
- Reihen 2, 4, 6: `[10..1010 = 1000] [1013..3013 = 2000 ganz] [3016..3990 = 974]` (1000 + 974 aus einer Leiste: L3a/L3b, L7a/L7b, L11a/L11b)

Erwartet: `plateCount 28`, `plateFull 15`, `plateCutPieces 17`, 32 Stücke, `plateWaste 0.13878`, `stripCount 14`, `stripFull 7`, `stripCutPieces 10`, `stripCutFrom 7`, `stripMeters 27.83`, `ruleStrips 16`, `rowsP 8`, `rowsS 7`, `lastRow 217`, `rip {hF:217, hL:217, fits:false, used:false, pooled:true}`, `pool.sep 0`, keine Warnungen.
Mit Vorgaben (`opt=true`, `optStrip=true`) identisch: `optInfo {28→28}`, `optS {14→14}`.
Varianten desselben Raums:
- `reuse=false`, `waste=10`: `plateCount 32`, `plateOrder 36`, `plateWaste 0.24643`, `stripCount 17`, `stripOrder 19`, `stripCutFrom 10`.
- `symm=false`, `firstRow=183`, `flip='1'`: Bänder von v = −2990 bis −10 (erste Reihe −2990..−2807, letzte −261..−10, `lastRow 251`), Stückmuster und alle Mengen wie oben (`plateCount 28`, `stripCount 14`), `rip {hF:183, hL:251, fits:false}`.
- `symm=false`, `avoidNarrow=true`, `narrowMin=150` (über `plan`): `autoRow 216`, `lastRow 218`, `plateCount 28`.
- zweimal derselbe Raum in `pooled`: `{plates:56, strips:28}`; zweimal B1: `{plates:30, strips:0}`.

### B3 – Längsrest-Paarung (`halves`), STEICOfloor 40, Rechteck 4000 × 2500

Parameter wie B2. `firstRow = 175`, 7 Plattenreihen (10–185 … 2315–2490), 6 Leistenreihen; `rip {hF:175, hL:175, fits:true, used:true, pooled:false}` (175 + 175 + 3 ≤ 366).

Erste Reihe: 1a, 2a, 3a (je 1186 full), 4a (422 end); letzte Reihe: 1b, 2b, 3b, 4b – dieselben vier Platten, längs geteilt. Dazwischen z. B. 5a[761 start] in Reihe 2 und 5b[422 end] in Reihe 3; 12a/12b in Reihe 4/5.

Erwartet: `plateCount 22`, `plateFull 12`, `plateCutPieces 16`, 28 Stücke, `plateWaste 0.09145`, `pool.sep 4`, `stripCount 12`, `stripFull 6`, `stripCutPieces 9`, `stripCutFrom 6`, `stripMeters 23.853`, `ruleStrips 13`, `area 10`, `edge 13`.

### B4 – Hindernis, das Reihen nur teilweise sperrt

Wie B2, zusätzlich Hindernis `{x:1500, y:1000, w:600, h:400}` (versetzt: u 1490–2110, v 990–1410).

- Plattenreihen 693–1059 und 1109–1475 werden **nicht** geteilt (Hindernis deckt jeweils nur einen Teil der Bandhöhe) – Plattenbild und `plateCount 28` unverändert gegenüber B2.
- Leistenreihe 1059–1109 liegt ganz im Hindernisbereich und wird geteilt: `L5[10..1490 = 1480] L6[2110..3990 = 1880]`; danach verschiebt sich das Wechselmuster (Reihe 1475–1525: `L7[10..2010 ganz] L8[2013..3990 = 1977]`, Reihe 1891–1941: `L9a[1000] L10[2000 ganz] L9b[974]` usw.).

Erwartet: `area 11.76`, `edge 16`, `plateCount 28`, `plateWaste 0.13878`, `stripCount 14`, `stripFull 6`, `stripCutPieces 11`, `stripCutFrom 8`, `stripMeters 27.213`, `narrow {m:65, what:'Stufe oder Vorsprung in einer Plattenreihe'}`, keine Warnungen.

### B5 – Hindernis über mehrere volle Reihen

Wie B2, Hindernis `{x:1500, y:800, w:600, h:1200}` (versetzt: u 1490–2110, v 790–2010).

| Reihe | Stücke |
|---|---|
| 693–1059 | ungeteilt (Hindernis beginnt erst bei 790): 8, 9, 10 full, 11a[422 end] |
| 1109–1475 | 12a[10..499 = 489 start] 13[499..1490 = 991 end] ‖ 11b[2110..2871 = 761 start] 14[2871..3990 = 1119 end] |
| 1525–1891 | 15[10..924 = 914 start] 16a[924..1490 = 566 end] ‖ 17[2110..3296 = 1186 full] 12b[3296..3990 = 694 end] |
| 1941–2307 | ungeteilt (Hindernis endet bei 2010): 16b[10..499 = 489 start] 18[full] 19[full] 20[2871..3990 = 1119 end] |

Leisten: 1059–1109: `L5[10..1490 = 1480] L6[2110..3990 = 1880]`; 1475–1525: `L7a[10..773.67 = 763.67] L8a[776.67..1490 = 713.33] L8b[2110..2776.67 = 666.67] L7b[2779.67..3990 = 1210.33]`; 1891–1941: `L9[1480] L10[1880]`.

Erwartet: `area 11.28`, `edge 17.6`, `plateCount 27`, `plateFull 11`, `plateCutPieces 21`, 32 Stücke, `plateWaste 0.1456`, `stripCount 14`, `stripFull 4`, `stripCutPieces 14`, `stripCutFrom 10`, `stripMeters 25.976`, `ruleStrips 15`, `narrow.m 69`, keine Warnungen.

### B6 – schiefes Viereck (Trapez), STEICObase 40

Punkte (0,0) (4000,0) (3400,3000) (0,3000); Parameter wie B1 (`opt=false`).
`offsetPoly(…, 10)` = (10,10) (3987.8,10) (3391.8,2990) (10,2990) (gerundet auf 0,01).

| Reihe | Stücke |
|---|---|
| 10–610 | 1[1350 full] 2[1350 full] 3[2710..3987.8 = 1277.8 end] |
| 610–1210 | 4a[10..685 = 675 start] 5[full] 6[full] 7a[3385..3867.8 = 482.8 end] |
| 1210–1810 | 8[full] 9[full] 10a[2710..3747.8 = 1037.8 end] |
| 1810–2410 | 10b[10..319.2 = 309.2 start] 11[319.2..1669.2 full] 12[1669.2..3019.2 full] 4b[3019.2..3627.8 = 608.6 end] |
| 2410–2990 | 13[full] 14[full] 7b[2710..3507.8 = 797.8 end] |

Jede Reihe endet an der **längsten** Stelle des Bandes (bei v0, weil die Wand nach innen läuft): 3987.8 − 0.2·(v0 − 10). Erwartet: `area 11.1`, `edge 13.46`, `plateCount 14`, `plateFull 8`, `plateCutPieces 9`, 17 Stücke, `plateWaste 0.01733`, `lastRow 580`, keine Warnungen.

### B7 – Drehung, unsymmetrisch, Warnung

`defP.floor()` mit `dielen='x'` (Vorgabe), `symm=false`, `firstRow=183`, `opt=false`, `optStrip=false`; Rechteck 4000 × 3000.
u = Plan-y (10..2990), v = Plan-x (10..3990): 11 Plattenreihen (10–193, 243–609, …, 3571–3937, **3987–3990**), 10 Leistenreihen.

- Reihen 1, 3, 5, 7, 9: `[10..1196 full] [1196..2382 full] [2382..2990 = 608 end]`
- Reihen 2, 4, 6, 8, 10: `[10..800.67 = 790.67 start] [800.67..1986.67 full] [1986.67..2990 = 1003.33 end]` (Kandidat 2L/3; der Rest 575 der Vorreihe scheidet aus, weil dann ein 33-mm-Endstück entstünde)
- letzte Reihe (3 mm) teilt sich die Platten mit der ersten: 1a/1b, 2a/2b, 3a/3b.
- Leisten: abwechselnd `[10..2010 ganz] [2013..2990 = 977]` und `[10..1030 = 1020] [1033..2990 = 1957]` (977 + 1020 aus einer Leiste).

Erwartet: `plateCount 30`, `plateFull 13`, `plateCutPieces 20`, 33 Stücke, `plateWaste 0.20364`, `stripCount 15`, `stripFull 5`, `stripCutPieces 15`, `stripCutFrom 10`, `stripMeters 29.77`, `ruleStrips 16`, `lastRow 3`, `rip {hF:183, hL:3, fits:true, used:true, pooled:false}`, `pool.sep 3`, Warnung: „Letzte Plattenreihe nur 3 mm breit. Breite der 1. Plattenreihe anpassen. Vorschlag: 236 mm.“

### B8 – Wirkung der Optimierung (nur bei exakt nachgebautem Zufallsgenerator reproduzierbar)

Rechtecke, `dielen='y'`, sonst Vorgaben (`opt=true`, `optStrip=true`):

| System | Raum | Platten vorher → nachher (`optInfo`) | Leisten vorher → nachher (`optS`) | `plateCount` | `stripCount` |
|---|---|---|---|---|---|
| floor steico40 | 3650 × 2800 | 25 → 22 | 12 → 12 | 22 | 12 |
| floor steico40 | 3000 × 2500 | 18 → 16 | 9 → 9 | 16 | 9 |
| floor steico40 | 4500 × 3300 | 32 → 31 | 20 → 19 | 31 | 19 |
| floor steico40 | 5200 × 3700 | 41 → 41 | 24 → 22 | 41 | 22 |
| floor steico40 | 4830 × 3610 | 41 → 37 | 20 → 20 | 37 | 20 |
| floor steico40 | 6100 × 4200 | 61 → 58 | 35 → 31 | 58 | 31 |
| base40 | 4830 × 3610 | 24 → 22 | – | 22 | 0 |
| base40 | 6100 × 4200 | 35 → 32 | – | 32 | 0 |
| base40 | 5200 × 3700 | 25 → 25 | – | 25 | 0 |

Alle neun Läufe ohne Warnungen. Die „vorher“-Werte (Greedy/DP ohne Annealing) sind unabhängig vom Zufallsgenerator und eignen sich als harter Test; die „nachher“-Werte nur als Regressionswert bei bitgleichem Nachbau.

### B9 – weitere geprüfte Einzelwerte

- L-Raum (0,0) (4000,0) (4000,1800) (2500,1800) (2500,3000) (0,3000), base40, `opt=false`: Reihen 1–3 wie B1 (Reihe 1210–1810 läuft bis 3990, weil das Band bis v = 1790 frei ist); Reihe 1810–2410: `10a[675 start] 11[1350 full] 10b[2035..2490 = 455 end]`; Reihe 2410–2990: `12[1350 full] 13[1360..2490 = 1130 end]`. `plateCount 13`, `plateFull 7`, `plateCutPieces 8`, 15 Stücke, `plateWaste 0.04175`, `area 10.2`, `edge 14`, `narrow {m:20, what:'Stufe oder Vorsprung in einer Plattenreihe'}`.
- GUTEX gutex40, Rechteck 4000 × 3000, `opt=false`, `optStrip=false`, symm: `firstRow 221`; Platten abwechselnd `[1170][1170][1170][470 end]` / `[697 start][1170][1170][943 end]`; Leisten mit 20 mm Wandabstand: `[20..2020 ganz][2022..3980 = 1958]` / `[20..1020 = 1000][1022..3022 ganz][3024..3980 = 956]`. `plateCount 28`, `plateWaste 0.1219`, `stripCount 14`, `stripMeters 27.7`, `ruleStrips 17`.
- `areaOf` Rechteck 4000 × 3000 mit Hindernis 600 × 400: 11 760 000 mm².
- `layRow([[0,3980]], 1350, 0, 250, 250, null, 3)`: Stücke 1350, 1350, 1280 (ce), Fugen 1350 und 2700, `phase 0`, `score 0`, `left 67`.

---

## 11. Heizplatten (`<script id="heat">`) – Kurzbeschreibung

Eigener Kern `Heat.compute(room)` für WAKA-Modular-Heizplatten (Decke/Wand), nicht Teil des Verlegeplan-Kerns. Nur überflogen, nicht getestet.

- **Vorgaben `Heat.DEF`:** plateL 2000, plateW 600, cut1 667, cut2 1333, zone 600, minBahn 1200, minPiece 200, minOff 200, spacing 75, maxPipe 100 (m), supplyExtra 2 (m), corr 150, gap 5, kerf 3, screws 10 (je m²), latten 300, use300 true, balance true, nHK 0, platesPerHK 0, freeCut true, center false, fieldOff 0, shiftU 0, shiftV 0, shape 'lang', ergFill true, ergL 2000, ergW 600, dir 'x', headSide 'auto', startSide 'auto', surface 'decke', dT 15. Heizleistung `POWER` in W/m²: Decke 47 / 70,5 / 94, Wand 54,5 / 81,75 / 109 bei 10 / 15 / 20 K (im Code als Datenblattwert vermerkt, ungeprüft).
- **Geometrie:** dieselben Bausteine (`offsetPoly`, `xsect`, `sub`, `crit`, `areaOf`). Zusätzlich `bandFull` (Schnittmenge: Bereich, in dem die Bahn über die **volle** Breite frei ist – Heizplatten dürfen wegen der Rohrbahnen nicht ausgeklinkt werden) und `bandAny` (Vereinigung, identisch zu `band` im floor-Block – für Ergänzungsplatten, die ausgeklinkt werden dürfen).
- **Orientierung:** Kopfseite (Anschlüsse) zur Seite des Heizkreisverteilers (HKV), Beginn mit der vom HKV entferntesten Bahn; ohne HKV manuell.
- **Bahnraster:** 600-mm-Bahnen quer, Restbreite optional als 300-mm-Bahn (Platte längs geteilt); Rasterlage über Randabstand, Mittigkeit und Handverschiebung; bei leicht schrägen Wänden beginnt das Raster dort, wo eine Bahn mindestens 90 % der größten Länge frei hat.
- **Heizkreise:** (A) nach Rohrlänge – Bahnen in voller Länge, neuer Kreis, sobald `maxPipe` überschritten würde; Rohr je Bahn = `Länge · Bahnbreite / spacing / 1000` m, dazu Zuleitung `2·(|Δu|+|Δv|)/1000 + supplyExtra`. (B) nach Plattenzahl – je Kreis N Platten, Bahnen eines Kreises auf gemeinsame Länge gekürzt, Form „lang“ oder „eher quadratisch“; Vorgabe „Anzahl Heizkreise“ hat Vorrang; optional gleich lange Kreise (`balance`).
- **Stücke je Bahn:** Kopfstück | Mittelteil aus Längselementen (fortlaufend mit Restverwendung über Bahnen und Kreise hinweg, `fillMiddle`) | Rest des Kopfelements. Trennstelle des Kopfelements bei cut1/cut2 oder frei im geraden Mittelteil (25-mm-Raster), so gewählt, dass Fugen zur Nachbarbahn ≥ `minOff` versetzt sind (Kreuzfugen vermeiden).
- **Ergänzungsplatten:** Restfläche in denselben Reihen belegt (`bandAny`), Fugenversatz und Mindestlänge wie oben, Bedarf per 2D-Guillotine (`packButt`).
- **Ausgabe:** Kopf-/Längselemente (Stück), Zuschnitte, Heizkreise mit Rohrlängen (Feld + Zuleitung), Heizfläche, Heizleistung = Heizfläche · q, Schrauben, Lattung (lfm), Ergänzungsplatten, Warnungen.

---

## 12. Hinweise für die TypeScript-Neuimplementierung

- Kern rein funktional halten: `compute(room, params, cache?)`; `T/Ti` als Hilfsfunktionen für die Darstellung zurückgeben.
- Für Tests zuerst B1–B7 mit `opt=false`/`optStrip=false` nachstellen (deterministisch ohne Zufall), danach B8 „vorher“-Werte, zuletzt – nur bei bitgleichem Generator – die „nachher“-Werte.
- Die Entscheidung „Vereinigung statt Schnittmenge“ (Abschnitt 3.6) ist die wichtigste fachliche Annahme für nicht rechtwinklige Räume; wenn die neue App Schrägschnitte oder Ausklinkungen ausweisen soll, muss das zusätzlich modelliert werden – der Originalcode liefert dafür nur das umschließende Rechteck.
- Herstellerwerte (Maße, Mindestversatz, Randabstände, Leistenregeln) vor Übernahme in die Materialbibliothek gegen die aktuellen Herstellerunterlagen prüfen und fachlich freigeben lassen.
