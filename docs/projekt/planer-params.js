// Auszug aus edb77c72-planer.html – Parameter-/System-Definitionen, unverändert kopiert (nur zusammengestellt).
// Quelle je Abschnitt angegeben. Nicht eigenständig lauffähig (verweist auf Floor/Heat aus den anderen Script-Blöcken).

// ---- aus <script id="floor"> (HTML-Zeilen 125-130): Systemwerte SYS ----
// Herstellerwerte. src = Fundstelle, damit jede Vorgabe nachprüfbar bleibt.
const SYS={
 steico40:{name:'STEICOfloor 40 mm',short:'STEICOfloor 40',thick:'40',plateL:1186,plateW:366,stripW:50,stripL:2000,gap:10,stripWall:10,stripGap:3,minStrip:500,offStrip:500,minPlate:250,offPlate:250,minEdgeRow:0,first:.5,gapR:[5,12],sgR:[1,5],rulePcs:1.3,ruleTxt:'1,3 Leisten/m²',src:'STEICO-Anleitung'},
 steico60:{name:'STEICOfloor 60 mm',short:'STEICOfloor 60',thick:'60',plateL:1183,plateW:363,stripW:50,stripL:2000,gap:10,stripWall:10,stripGap:3,minStrip:500,offStrip:500,minPlate:250,offPlate:250,minEdgeRow:0,first:.5,gapR:[5,12],sgR:[1,5],rulePcs:1.3,ruleTxt:'1,3 Leisten/m²',src:'STEICO-Anleitung'},
 // STEICObase: stumpfe Kanten, reine Plattenverlegung ohne Verlegeleisten (Merkblatt 12/2023: 1350 × 600, Verband mit mind. 250 mm Versatz)
 base40:{name:'STEICObase 40 mm (stumpf, ohne Leisten)',short:'STEICObase 40',thick:'40',plateL:1350,plateW:600,stripW:0,stripL:2000,gap:10,stripWall:0,stripGap:0,minStrip:0,offStrip:0,minPlate:250,offPlate:250,minEdgeRow:0,first:1,gapR:null,sgR:null,rulePcs:0,ruleTxt:'',src:'STEICObase-Merkblatt',butt:true,noStrips:true},
 gutex40:{name:'GUTEX Thermosafe-nf 40 mm',short:'Thermosafe-nf 40',thick:'40',plateL:1170,plateW:360,stripW:54,stripL:2000,gap:10,stripWall:20,stripGap:2,minStrip:500,offStrip:1000,minPlate:250,offPlate:250,minEdgeRow:120,first:1,gapR:null,sgR:[1,3],rulePcs:1.35,ruleTxt:'2,7 lfm Leiste/m²',src:'GUTEX-Datenblatt'}};

// ---- aus <script id="app"> (HTML-Zeilen 785-793): TABS, PROD, KIND, SYSK, sysParams, defP ----
const TABS=[['rooms','Räume'],['floor','STEICOfloor'],['base','STEICObase'],['heat','Heizplatten'],['all','Gesamtübersicht']];
const PROD={floor:{name:'STEICOfloor',kind:'boden'},base:{name:'STEICObase',kind:'boden'},heat:{name:'Heizplatten',kind:'decke'}};
const KIND={boden:'Boden',decke:'Decke'};
const SYS=Floor.SYS,SYSK=['thick','plateL','plateW','stripW','stripL','gap','stripWall','stripGap','minStrip','offStrip','minPlate','offPlate','minEdgeRow'];
function sysParams(p,key){const y=SYS[key];p.system=key;for(const k of SYSK)p[k]=y[k];p.firstRow=y.plateW*y.first;if(y.noStrips)p.symm=false;return p}
const defP={
  floor:()=>sysParams({dielen:'x',flip:'0',kerf:3,reuse:true,opt:true,poolEdge:true,halves:true,symm:true,waste:0,optStrip:true,avoidNarrow:false,narrowMin:150},'steico40'),
  base:()=>sysParams({dielen:'x',flip:'0',kerf:3,reuse:true,opt:true,poolEdge:true,halves:true,symm:false,waste:0,optStrip:false,avoidNarrow:false,narrowMin:200},'base40'),
  heat:()=>Object.assign({},Heat.DEF)};

// ---- aus <script id="app">: Materialbezeichnungen für die Gesamtübersicht ----
const MAT={steico40:{plate:'Dämmplatte STEICOfloor 40 mm (1200 × 380)',strip:'Verlegeleiste zu STEICOfloor 40 mm, 2000 mm'},steico60:{plate:'Dämmplatte STEICOfloor 60 mm (1200 × 380)',strip:'Verlegeleiste zu STEICOfloor 60 mm, 2000 mm'},base40:{plate:'STEICObase 40 mm (1350 × 600, stumpf)',strip:null,pal:56}};

// ---- aus <script id="app">: Eingabefelder (Schlüssel, Beschriftung, Typ, Grenzen) ----
const FIELDS={
 floor:[['system','System','sel',[['steico40','STEICOfloor 40 mm'],['steico60','STEICOfloor 60 mm']]],['dielen','Dielenrichtung im Plan','sel',[['x','↔ waagrecht'],['y','↕ senkrecht']]],['flip','Verlegebeginn','sel',[['0','oben / links'],['1','unten / rechts']]],
  ['gap','Randabstand Platten','num','min="0" max="50"'],['symm','Randreihen gleich breit <small>(Leisten an beiden Wänden mit gleichem Abstand)</small>','chk'],['firstRow','Breite 1. Plattenreihe','num','min="20"'],
  ['avoidNarrow','Schmale Streifen vermeiden <small>(1. Reihe wird automatisch gewählt)</small>','chk'],['narrowMin','Mindest-Streifenbreite','num','min="0" step="10"'],
  ['optStrip','Leisten-Zuschnitt optimieren <small>(Stöße so legen, dass weniger Leisten nötig sind)</small>','chk'],
  ['minPlate','Platte: Mindestlänge Stück <small>(Annahme)</small>','num','min="0" step="10"'],['offPlate','Platte: Stoßfugenversatz min.','num','min="0" step="10"'],['minStrip','Leiste: Mindestlänge','num','min="0" step="10"'],['offStrip','Leiste: Stoßversatz min.','num','min="0" step="10"'],
  ['stripGap','Leiste: Stirnfuge','num','min="0" max="20"'],['stripWall','Leiste: Abstand Ende zur Wand','num','min="0" max="100"'],['minEdgeRow','Mindestbreite Anfangs-/Endreihe','num','min="0" step="10"'],['kerf','Sägeschnitt','num','min="0" max="10" step="0.5"'],
  ['reuse','Reststücke weiterverwenden','chk'],['opt','Verschnitt optimieren <small>(Stöße aller Reihen gemeinsam)</small>','chk'],['poolEdge','Randreihen aus Platten/Resten besäumen','chk'],['halves','Längsrest der 1. Reihe in der letzten Reihe nutzen <small>(wenn Breite reicht)</small>','chk'],['waste','Verschnittzuschlag %','num','min="0" max="50"'],
  ['-','Maße (Deckmaß) anpassen'],['plateL','Platte Deckmaß Länge','num','min="100"'],['plateW','Platte Deckmaß Breite','num','min="50"'],['stripW','Leiste Deckbreite','num','min="5"'],['stripL','Leiste Länge','num','min="100"']],
 base:[['dielen','Plattenreihen quer zu','sel',[['x','↔ waagrecht'],['y','↕ senkrecht']]],['flip','Verlegebeginn','sel',[['0','oben / links'],['1','unten / rechts']]],['gap','Randabstand Platten <small>(Annahme)</small>','num','min="0" max="50"'],
  ['symm','Randreihen gleich breit','chk'],['firstRow','Breite 1. Plattenreihe','num','min="20"'],['avoidNarrow','Schmale Streifen vermeiden <small>(1. Reihe wird automatisch gewählt)</small>','chk'],['narrowMin','Mindest-Streifenbreite','num','min="0" step="10"'],
  ['minPlate','Mindestlänge Stück <small>(Annahme)</small>','num','min="0" step="10"'],['offPlate','Stoßfugenversatz min.','num','min="0" step="10"'],['minEdgeRow','Mindestbreite Anfangs-/Endreihe','num','min="0" step="10"'],['kerf','Sägeschnitt','num','min="0" max="10" step="0.5"'],
  ['reuse','Reststücke weiterverwenden','chk'],['opt','Verschnitt optimieren','chk'],['waste','Verschnittzuschlag %','num','min="0" max="50"'],['-','Plattenmaß anpassen'],['plateL','Plattenlänge','num','min="100"'],['plateW','Plattenbreite','num','min="50"']],
 heat:[['dir','Verlegerichtung der Bahnen','sel',[['x','↔ waagrecht'],['y','↕ senkrecht']]],['headSide','Kopfseite (Anschlüsse)','sel',[['auto','automatisch (zum HKV)'],['min','links / oben'],['max','rechts / unten']]],['startSide','Beginn (1. Bahn)','sel',[['auto','automatisch (vom HKV entfernt)'],['min','oben / links'],['max','unten / rechts']]],
  ['nHK','Anzahl Heizkreise <small>(0 = automatisch)</small>','num','min="0" max="30"'],['platesPerHK','Platten je Heizkreis <small>(Kopf + Längs, 0 = nach Rohrlänge)</small>','num','min="0" max="20"'],['shape','Form der Heizkreise <small>(Klick auf Bahn schaltet um)</small>','sel',[['lang','lang'],['quad','eher quadratisch']]],
  ['center','Heizfeld mittig ausrichten','chk'],['shiftU','Verschieben längs <small>(oder Bahn ziehen)</small>','num','step="50"'],['shiftV','Verschieben quer','num','step="50"'],['fieldOff','Abstand 1. Bahn vom Rand','num','min="0" step="10"'],
  ['use300','Restbreite als 30-cm-Bahn <small>(Platte längs geteilt)</small>','chk'],['gap','Randabstand <small>(Annahme)</small>','num','min="0" max="100"'],['cut1','Kopfelement trennen bei','num','min="100"'],['cut2','… und','num','min="100"'],['freeCut','Kopfelement frei trennen <small>(im geraden Mittelteil)</small>','chk'],
  ['maxPipe','Max. Rohrlänge je Heizkreis (m)','num','min="10" max="200"'],['balance','Heizkreise möglichst gleich lang','chk'],['supplyExtra','Zuschlag Zuleitung je Heizkreis (m)','num','min="0" step="0.5"'],['dT','Übertemperatur für Heizleistung','sel',[['10','10 K'],['15','15 K'],['20','20 K']]],
  ['ergFill','Restfläche mit Ergänzungsplatten belegen','chk'],
  ['-','Annahmen und Maße anpassen'],['minOff','Fugenversatz min. <small>(Annahme)</small>','num','min="0" step="10"'],['minPiece','Passstück min. <small>(Annahme)</small>','num','min="0" step="10"'],['minBahn','Bahnlänge min. <small>(Annahme)</small>','num','min="0" step="50"'],['corr','Versatz je Heizkreis für Zuleitungen <small>(Annahme)</small>','num','min="0" step="10"'],
  ['spacing','Rohrabstand <small>(Annahme)</small>','num','min="20"'],['zone','Bogenzone am Kopfelement <small>(Annahme)</small>','num','min="0" step="10"'],['plateL','Plattenlänge','num','min="100"'],['plateW','Plattenbreite','num','min="100"'],['ergL','Ergänzungsplatte Länge <small>(Annahme)</small>','num','min="100"'],['ergW','Ergänzungsplatte Breite','num','min="100"'],
  ['kerf','Sägeschnitt','num','min="0" max="10" step="0.5"'],['screws','Schrauben je m²','num','min="0"'],['latten','Achsmaß Lattung','num','min="0" step="10"']]};

// ---- aus <script id="heat"> (HTML-Zeilen 401-404): Vorgabewerte Heizplatten ----
// Herstellerwerte WAKA Modular. Quelle je Wert in SRC, damit jede Vorgabe nachprüfbar bleibt.
const DEF={plateL:2000,plateW:600,cut1:667,cut2:1333,zone:600,minBahn:1200,minPiece:200,minOff:200,spacing:75,maxPipe:100,supplyExtra:2,corr:150,gap:5,kerf:3,screws:10,latten:300,
  use300:true,balance:true,nHK:0,platesPerHK:0,freeCut:true,center:false,fieldOff:0,shiftU:0,shiftV:0,shape:'lang',variants:[],ergFill:true,ergL:2000,ergW:600,dir:'x',headSide:'auto',startSide:'auto',surface:'decke',dT:15};
const POWER={decke:{10:47,15:70.5,20:94},wand:{10:54.5,15:81.75,20:109}};   // W/m², Datenblatt 2021-09-28 (MFPA Weimar)
