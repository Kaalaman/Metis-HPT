const Floor=(()=>{
const EPS=0.01;
// Herstellerwerte. src = Fundstelle, damit jede Vorgabe nachprüfbar bleibt.
const SYS={
 steico40:{name:'STEICOfloor 40 mm',short:'STEICOfloor 40',thick:'40',plateL:1186,plateW:366,stripW:50,stripL:2000,gap:10,stripWall:10,stripGap:3,minStrip:500,offStrip:500,minPlate:250,offPlate:250,minEdgeRow:0,first:.5,gapR:[5,12],sgR:[1,5],rulePcs:1.3,ruleTxt:'1,3 Leisten/m²',src:'STEICO-Anleitung'},
 steico60:{name:'STEICOfloor 60 mm',short:'STEICOfloor 60',thick:'60',plateL:1183,plateW:363,stripW:50,stripL:2000,gap:10,stripWall:10,stripGap:3,minStrip:500,offStrip:500,minPlate:250,offPlate:250,minEdgeRow:0,first:.5,gapR:[5,12],sgR:[1,5],rulePcs:1.3,ruleTxt:'1,3 Leisten/m²',src:'STEICO-Anleitung'},
 // STEICObase: stumpfe Kanten, reine Plattenverlegung ohne Verlegeleisten (Merkblatt 12/2023: 1350 × 600, Verband mit mind. 250 mm Versatz)
 base40:{name:'STEICObase 40 mm (stumpf, ohne Leisten)',short:'STEICObase 40',thick:'40',plateL:1350,plateW:600,stripW:0,stripL:2000,gap:10,stripWall:0,stripGap:0,minStrip:0,offStrip:0,minPlate:250,offPlate:250,minEdgeRow:0,first:1,gapR:null,sgR:null,rulePcs:0,ruleTxt:'',src:'STEICObase-Merkblatt',butt:true,noStrips:true},
 gutex40:{name:'GUTEX Thermosafe-nf 40 mm',short:'Thermosafe-nf 40',thick:'40',plateL:1170,plateW:360,stripW:54,stripL:2000,gap:10,stripWall:20,stripGap:2,minStrip:500,offStrip:1000,minPlate:250,offPlate:250,minEdgeRow:120,first:1,gapR:null,sgR:[1,3],rulePcs:1.35,ruleTxt:'2,7 lfm Leiste/m²',src:'GUTEX-Datenblatt'}};
const area2=p=>{let s=0;for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];s+=a.x*b.y-b.x*a.y}return s};
function clean(p){const o=[];for(const q of p){const l=o[o.length-1];if(!l||Math.hypot(q.x-l.x,q.y-l.y)>EPS)o.push({x:q.x,y:q.y})}
  if(o.length>1&&Math.hypot(o[0].x-o[o.length-1].x,o[0].y-o[o.length-1].y)<=EPS)o.pop();return o}
// d>0: nach innen verkleinern, d<0: nach außen vergrößern
function offsetPoly(pts,d){let p=clean(pts);if(p.length<3)return[];if(area2(p)<0)p=p.slice().reverse();
  const n=p.length,out=[];
  const un=(a,b)=>{const l=Math.hypot(b.x-a.x,b.y-a.y)||1;return{x:(b.x-a.x)/l,y:(b.y-a.y)/l}};
  for(let i=0;i<n;i++){const a=p[(i+n-1)%n],b=p[i],c=p[(i+1)%n],d1=un(a,b),d2=un(b,c);
    const n1={x:-d1.y,y:d1.x},n2={x:-d2.y,y:d2.x},cr=d1.x*d2.y-d1.y*d2.x;
    const p1={x:b.x+n1.x*d,y:b.y+n1.y*d};
    if(Math.abs(cr)<1e-9){out.push(p1);continue}
    const p2={x:b.x+n2.x*d,y:b.y+n2.y*d},t=((p2.x-p1.x)*d2.y-(p2.y-p1.y)*d2.x)/cr;
    out.push({x:p1.x+t*d1.x,y:p1.y+t*d1.y})}
  return out}
function xsect(poly,v){const xs=[];for(let i=0;i<poly.length;i++){const p=poly[i],q=poly[(i+1)%poly.length];
    if((p.y>v)!==(q.y>v))xs.push(p.x+(v-p.y)/(q.y-p.y)*(q.x-p.x))}
  xs.sort((a,b)=>a-b);const r=[];for(let i=0;i+1<xs.length;i+=2)if(xs[i+1]-xs[i]>EPS)r.push([xs[i],xs[i+1]]);return r}
function merge(iv){iv=iv.slice().sort((a,b)=>a[0]-b[0]);const r=[];for(const s of iv){const l=r[r.length-1];if(l&&s[0]<=l[1]+EPS)l[1]=Math.max(l[1],s[1]);else r.push([s[0],s[1]])}return r}
function sub(A,B){let r=A;for(const b of B){const n=[];for(const a of r){if(b[1]<=a[0]||b[0]>=a[1]){n.push(a);continue}
      if(b[0]-a[0]>EPS)n.push([a[0],b[0]]);if(a[1]-b[1]>EPS)n.push([b[1],a[1]])}r=n}return r}
function free(room,obs,v){let r=xsect(room,v);for(const o of obs)r=sub(r,xsect(o,v));return r}
function crit(room,obs,v0,v1){const c=[v0,v1];for(const poly of[room,...obs])for(const p of poly)if(p.y>v0+EPS&&p.y<v1-EPS)c.push(p.y);
  c.sort((a,b)=>a-b);return c.filter((x,i)=>i===0||x-c[i-1]>2*EPS)}
// Vereinigung aller Querschnitte innerhalb eines Bandes [v0,v1]
function band(room,obs,v0,v1){const c=crit(room,obs,v0,v1),all=[];
  for(let i=0;i+1<c.length;i++){const A=free(room,obs,c[i]+EPS),B=free(room,obs,c[i+1]-EPS);
    if(A.length===B.length)A.forEach((a,k)=>all.push([Math.min(a[0],B[k][0]),Math.max(a[1],B[k][1])]));else all.push(...A,...B)}
  return merge(all).filter(s=>s[1]-s[0]>1)}
function areaOf(room,obs){if(room.length<3)return 0;const ys=room.map(p=>p.y),c=crit(room,obs,Math.min(...ys),Math.max(...ys));let s=0;
  const len=v=>free(room,obs,v).reduce((t,i)=>t+i[1]-i[0],0);
  for(let i=0;i+1<c.length;i++)s+=(len(c[i]+EPS)+len(c[i+1]-EPS))/2*(c[i+1]-c[i]);return s}

// Stücke einer Reihe bei gegebener Phase platzieren
function place(segs,phase,L,P,minPiece){const pieces=[],joints=[];let short=0;
  for(const[a,b]of segs){const sp=[];
    for(let k=Math.floor((a-phase)/P);;k++){const s=phase+k*P;if(s>=b-EPS)break;
      const x0=Math.max(a,s),x1=Math.min(b,s+L);if(x1-x0<=EPS)continue;
      sp.push({a:x0,b:x1,len:x1-x0,cs:x0>s+EPS,ce:x1<s+L-EPS})}
    for(let i=1;i<sp.length;i++)joints.push((sp[i].a+sp[i-1].b)/2);
    if(sp.length>1)for(const q of sp)if(q.len<minPiece-EPS)short++;
    pieces.push(...sp)}
  return{pieces,joints,short}}
// Beste Phase für eine Reihe suchen (Versatz zur Vorreihe + Mindestlängen); Reststück der Vorreihe wird bevorzugt
function layRow(segs,L,g,minPiece,minOff,prev,kerf){const P=L+g;
  if(!segs.length)return{pieces:[],joints:[],short:0,offV:0,score:0,left:null,phase:0};
  const main=segs.reduce((m,s)=>s[1]-s[0]>m[1]-m[0]?s:m);
  const c=[];if(prev&&prev.left!=null&&prev.left>=minPiece&&prev.left<L-EPS)c.push(prev.left);
  c.push(L,L/2,2*L/3,L/3);
  if(prev)for(const q of prev.joints)for(const d of[minOff,-minOff,minOff+g,-minOff-g]){const f=(((q+d-main[0])%P)+P)%P;if(f>EPS&&f<=L)c.push(f)}
  for(let f=L-10;f>=Math.max(minPiece,10);f-=10)c.push(f);
  let best=null;
  for(const f of c){const r=place(segs,main[0]+f-L,L,P,minPiece);r.phase=main[0]+f-L;r.offV=offCount(r,prev,minOff);
    r.score=r.offV*1000+r.short*100;if(!best||r.score<best.score){best=r;if(r.score===0)break}}
  const inMain=best.pieces.filter(q=>q.a>=main[0]-EPS&&q.b<=main[1]+EPS),last=inMain[inMain.length-1];
  best.left=last&&last.ce&&inMain.length>1?L-last.len-(kerf||0):null;return best}
function offCount(r,prev,minOff){let n=0;if(prev&&prev.joints.length)for(const j of r.joints)if(prev.joints.some(q=>Math.abs(q-j)<minOff-EPS))n++;return n}
// Alle Reihen einer Art. Erst Reihe für Reihe (Reststück-Verlegung); geht das nicht regelkonform auf,
// wird über alle Reihen gemeinsam optimiert (kürzester Weg durch die Phasen-Kandidaten).
function layRows(rows,L,g,minPiece,minOff,kerf){const P=L+g,n=rows.length,greedy=[];let prev=null;
  for(const segs of rows){prev=layRow(segs,L,g,minPiece,minOff,prev,kerf);greedy.push(prev)}
  if(!n||greedy.every(r=>r.score===0))return greedy;
  const mod=x=>((x%P)+P)%P,key=x=>Math.round(mod(x)*100),base=rows[0][0][0],set=new Map();
  const add=x=>{const k=key(x);if(!set.has(k))set.set(k,mod(x))};
  for(let k=0;k*10<P;k++)add(base+k*10);
  rows.forEach((segs,i)=>{const m=segs.reduce((a,s)=>s[1]-s[0]>a[1]-a[0]?s:a);add(greedy[i].phase);
    for(const f of[L,L/2,2*L/3,L/3])for(const d of[0,minOff,-minOff,minOff+g,-minOff-g])add(m[0]+f-L+d)});
  const ph=[...set.values()],C=ph.length;let cost=null;const back=[],st=[];
  for(let i=0;i<n;i++){const gk=key(greedy[i].phase);
    st.push(ph.map(x=>{const r=place(rows[i],x,L,P,minPiece);r.phase=x;r.node=r.short*100+(key(x)===gk?0:.3);return r}));
    const nc=new Float64Array(C),bk=new Int32Array(C);
    for(let j=0;j<C;j++){const r=st[i][j];if(!cost){nc[j]=r.node;continue}
      let b=Infinity,bi=0;for(let k=0;k<C;k++){const c=cost[k]+(r.joints.length?1000*offCount(r,st[i-1][k],minOff):0);if(c<b){b=c;bi=k;if(c===0)break}}
      nc[j]=b+r.node;bk[j]=bi}
    cost=nc;back.push(bk)}
  let j=0;for(let k=1;k<C;k++)if(cost[k]<cost[j])j=k;
  const out=new Array(n);for(let i=n-1;i>=0;i--){out[i]=st[i][j];j=back[i][j]}
  out.forEach((r,i)=>{r.offV=offCount(r,out[i-1],minOff);r.score=r.offV*1000+r.short*100});
  const sum=a=>a.reduce((t,r)=>t+r.score,0);return sum(out)<sum(greedy)?out:greedy}

// Verschnitt-Optimierung: Stoßlage aller Reihen gemeinsam so wählen, dass möglichst wenig Stückgut gebraucht wird.
// Start ist die regelkonforme Reihe-für-Reihe-Lösung; übernommen wird nur, was weniger Material braucht und keine Regel mehr verletzt.
// Fester Zufallsstartwert → gleiches Ergebnis bei gleicher Eingabe. Ergebnisse werden gemerkt (memo), "fast" rechnet nicht neu (beim Ziehen).
const memo=new Map();
function optimize(rows,init,L,g,minPiece,minOff,kerf,cost,key,fast){const n=rows.length,P=L+g;if(n<2)return init;
  const build=ph=>{const st=ph.map((x,i)=>{const r=place(rows[i],x,L,P,minPiece);r.phase=x;return r});
    st.forEach((r,i)=>{r.offV=offCount(r,st[i-1],minOff);r.score=r.offV*1000+r.short*100});return st};
  if(memo.has(key))return build(memo.get(key));
  if(fast)return init;
  const mains=rows.map(segs=>segs.reduce((m,q)=>q[1]-q[0]>m[1]-m[0]?q:m));
  const score=st=>{let v=0;for(let i=0;i<n;i++)v+=offCount(st[i],st[i-1],minOff)*1000+st[i].short*100;return v+cost(st.map(r=>r.pieces))};
  let seed=987654321;const rnd=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  const cur=build(init.map(r=>r.phase)),s0=score(cur),IT=Math.min(12000,1500*n);let cs=s0,bs=s0,best=cur.map(r=>r.phase);
  for(let it=0;it<IT;it++){const i=Math.floor(rnd()*n),old=cur[i],m=mains[i],u=rnd();let ph;
    if(u<.45){const pj=cur[(i+1+Math.floor(rnd()*(n-1)))%n].pieces,e=pj.filter(q=>q.ce&&!q.cs).pop(),st=pj.find(q=>q.cs&&!q.ce);
      // Reihe i so legen, dass ihr Anfangs- bzw. Endstück genau zum Reststück einer anderen Reihe passt
      if(rnd()<.5&&e)ph=m[0]-e.len-kerf;else if(st){const f=((((m[1]-m[0])-(L-st.len-kerf))%P)+P)%P;ph=m[0]+f-L}else continue}
    else if(u<.75)ph=m[0]-Math.floor(rnd()*P);
    else ph=old.phase+Math.round((rnd()-.5)*120);
    const r=place(rows[i],ph,L,P,minPiece);r.phase=ph;cur[i]=r;const c2=score(cur),T=.8*(1-it/IT);
    if(c2<=cs||rnd()<Math.exp((cs-c2)/Math.max(T,.02))){cs=c2;if(c2<bs){bs=c2;best=cur.map(q=>q.phase)}}else cur[i]=old}
  const ph=bs<s0?best:init.map(r=>r.phase);if(memo.size>80)memo.delete(memo.keys().next().value);memo.set(key,ph);return build(ph)}

// Plattenbedarf: Endstück (Schnitt rechts) + Anfangsstück (Schnitt links) können aus einer Platte kommen – aus beliebigen Reihen.
function groupPlates(ps,L,kerf,reuse){const G=[];
  if(!reuse){ps.forEach(p=>G.push({ps:[p],rem:0}));return G}
  const ends=ps.filter(p=>p.type==='end').sort((x,y)=>y.len-x.len),used=new Set(),pair=new Map();
  for(const s of ps.filter(p=>p.type==='start').sort((x,y)=>y.len-x.len)){   // größtes Anfangsstück zuerst, dazu das größte noch passende Endstück
    const b=ends.find(e=>!used.has(e)&&e.len+s.len+kerf<=L+EPS);if(b){used.add(b);pair.set(s,b)}}
  for(const p of ps){if(p.type==='full')G.push({ps:[p],rem:0});
    else if(p.type==='start'){const e=pair.get(p);G.push(e?{ps:[e,p],rem:L-p.len-e.len-2*kerf}:{ps:[p],rem:L-p.len-kerf})}
    else if(p.type==='end'&&!used.has(p))G.push({ps:[p],rem:L-p.len-kerf})}
  for(const b of ps.filter(p=>p.type==='both').sort((x,y)=>y.len-x.len)){const g=G.find(g=>g.rem>=b.len-EPS);
    if(g){g.ps.push(b);g.rem-=b.len+kerf}else G.push({ps:[b],rem:L-b.len-kerf})}
  return G}
// Stumpfe Platten (ohne Nut+Feder): jedes Reststück ist überall verwendbar. Stücke (Länge × Reihenbreite) werden per
// Sägeschnitt-Aufteilung in Platten gelegt: bestpassender freier Rest, danach bleibt ein Rest in der Länge (volle Breite) und einer daneben.
function packButt(ps,L,W,kerf,reuse){const G=[],free=[];
  for(const q of ps.slice().sort((a,b)=>b.h-a.h||b.len-a.len)){
    if(!reuse||(q.len>=L-EPS&&q.h>=W-EPS)){G.push({ps:[q]});continue}
    let bi=-1,bw=Infinity;for(let i=0;i<free.length;i++){const f=free[i];if(f.len>=q.len-EPS&&f.wid>=q.h-EPS){const w=(f.wid-q.h)*1e4+(f.len-q.len);if(w<bw){bw=w;bi=i}}}
    let f;if(bi<0){f={len:L,wid:W,g:{ps:[]}};G.push(f.g)}else f=free.splice(bi,1)[0];
    f.g.ps.push(q);const a={len:f.len-q.len-kerf,wid:f.wid,g:f.g},b={len:q.len,wid:f.wid-q.h-kerf,g:f.g};
    if(a.len>=50&&a.wid>=20)free.push(a);if(b.len>=50&&b.wid>=20)free.push(b)}
  return G}
function groupStrips(ps,L,kerf,reuse){const G=[];
  for(const p of ps)if(p.full||!reuse)G.push({ps:[p],rem:0});
  if(reuse)for(const c of ps.filter(p=>!p.full).sort((x,y)=>y.len-x.len)){const g=G.find(g=>g.rem>=c.len-EPS);
    if(g){g.ps.push(c);g.rem-=c.len+kerf}else G.push({ps:[c],rem:L-c.len-kerf})}
  return G}
const firstSeq=g=>Math.min(...g.ps.map(p=>p.seq));
// Stückgut aufsteigend in Verlegereihenfolge nummerieren; mehrere genutzte Teile eines Stücks: 7a, 7b ...
function number(G,pre){G.sort((a,b)=>firstSeq(a)-firstSeq(b));
  G.forEach((g,i)=>{g.ps.sort((a,b)=>a.seq-b.seq);g.ps.forEach((p,k)=>{p.nr=pre+(i+1)+(g.ps.length>1?String.fromCharCode(97+k):'')})});return G}

function compute(room,opt){
  const fast=!!(opt&&opt.fast);
  const p=room.params,warn=[],sys=SYS[p.system]||SYS.steico40;
  if(!room.pts||room.pts.length<3)return{ok:false,warn:['Noch kein Raum gezeichnet.']};
  const swap=p.dielen==='x',sg=+p.flip?-1:1;
  const T=q=>({x:swap?q.y:q.x,y:(swap?q.x:q.y)*sg});               // Plan → Verlegekoordinaten (u,v)
  const Ti=q=>swap?{x:q.y*sg,y:q.x}:{x:q.x,y:q.y*sg};             // zurück
  const rect=o=>[{x:o.x,y:o.y},{x:o.x+o.w,y:o.y},{x:o.x+o.w,y:o.y+o.h},{x:o.x,y:o.y+o.h}];
  const rawRoom=room.pts.map(T),rawObs=(room.obstacles||[]).map(o=>(o.pts||rect(o)).map(T));
  const R=offsetPoly(rawRoom,p.gap),O=rawObs.map(o=>offsetPoly(o,-p.gap));
  if(R.length<3)return{ok:false,warn:['Raumgeometrie ungültig.']};
  const vs=R.map(q=>q.y),vmin=Math.min(...vs),vmax=Math.max(...vs);
  const L=+p.plateL,W=+p.plateW,SW=+p.stripW,SL=+p.stripL;
  const butt=!!sys.butt,noStrips=!!sys.noStrips||!(SW>0);
  if(!(L>0&&W>0&&(SW>0||sys.noStrips)&&SL>0&&(p.symm||p.firstRow>0)))return{ok:false,warn:['Materialmaße unvollständig.']};
  // Symmetrisch: erste und letzte Plattenreihe gleich breit, damit die Leisten an beiden Wänden denselben Abstand haben.
  // Raumtiefe = 2·f + k·Plattenbreite + (k+1)·Leistenbreite  →  kleinstes k, bei dem f ≤ Plattenbreite ist (breitest mögliche Randreihe)
  let fr=Math.min(+p.firstRow,W);
  if(p.symm){const H0=vmax-vmin,k=Math.max(0,Math.ceil((H0-SW-2*W)/(W+SW)-1e-9)),f=(H0-(k+1)*SW-k*W)/2;if(f>=20)fr=Math.min(f,W)}
  // Bänder: Platte(1. Reihe) | Leiste | Platte | Leiste | ...
  const bands=[];let v=vmin,first=true;
  while(v<vmax-EPS){const h=first?fr:W;first=false;
    bands.push({kind:'plate',v0:v,v1:Math.min(v+h,vmax)});v+=h;if(v>=vmax-EPS)break;
    if(SW>0){bands.push({kind:'strip',v0:v,v1:Math.min(v+SW,vmax)});v+=SW}}
  const sd=Math.max(0,(+p.stripWall||0)-p.gap);   // zusätzlicher Wandabstand der Leistenenden
  const plates=[],strips=[];let rowsP=0,rowsS=0,badP=0,badS=0,shortP=0,shortS=0;
  for(const b of bands){b.segs=band(R,O,b.v0,b.v1);if(b.kind==='strip')b.segs=b.segs.map(([x,y])=>[x+sd,y-sd]).filter(q=>q[1]-q[0]>1)}
  // Welche Plattenreihen teilen sich die Reste?
  //  - Normalfall: ein gemeinsamer Restepool für alle Reihen. Randreihen mit Teilbreite werden aus Platten/Resten besäumt (Option poolEdge).
  //  - Längsrest-Paarung: passen 1. und letzte Reihe zusammen in eine Plattenbreite, teilen sich diese beiden Reihen ihre Platten (Option halves).
  const kerf=+p.kerf,pbs=bands.filter(b=>b.kind==='plate'&&b.segs.length),fB=pbs[0],lB=pbs[pbs.length-1];
  pbs.forEach(b=>{b.part=b.v1-b.v0<W-EPS});let rip=null;
  if(!butt&&fB&&fB!==lB&&fB.part&&lB.part){const hF=fB.v1-fB.v0,hL=lB.v1-lB.v0,fits=hF+hL+kerf<=W+EPS;rip={hF,hL,fits,used:fits&&!!p.halves,pooled:!!p.poolEdge&&!(fits&&!!p.halves)}}
  const paired=b=>!!(rip&&rip.used&&(b===fB||b===lB));
  pbs.forEach(b=>{b.sep=!butt&&b.part&&(!p.poolEdge||paired(b))});
  // Stückzahl einer Menge von Stücken (wie groupPlates, nur gezählt) – Zielgröße der Optimierung
  const cnt=ps=>{if(!p.reuse)return ps.length;let n=0;const st=[],en=[];for(const q of ps){if(q.cs===q.ce)n++;else if(q.cs)st.push(q.len);else en.push(q.len)}
    st.sort((x,y)=>y-x);en.sort((x,y)=>y-x);for(const x of st){const i=en.findIndex(e=>e+x+kerf<=L+EPS);if(i>=0)en.splice(i,1);n++}return n+en.length};
  const cost=rp=>{if(butt){const all=[];rp.forEach((ps,i)=>{const h=pbs[i].v1-pbs[i].v0;for(const q of ps)all.push({len:q.len,h})});return packButt(all,L,W,kerf,p.reuse).length}
    const main=[];let c=0,cf=0,cl=0;rp.forEach((ps,i)=>{const b=pbs[i];if(!b.sep)main.push(...ps);else if(paired(b)){if(b===fB)cf=cnt(ps);else cl=cnt(ps)}else c+=cnt(ps)});return c+cnt(main)+Math.max(cf,cl)};
  let optInfo=null,optS=null;
  for(const kind of['plate','strip']){const rows=bands.filter(b=>b.kind===kind&&b.segs.length),pl=kind==='plate';
    let res=pl?layRows(rows.map(b=>b.segs),L,0,+p.minPlate,+p.offPlate,kerf):layRows(rows.map(b=>b.segs),SL,+p.stripGap,+p.minStrip,+p.offStrip,kerf);
    if(!pl&&rows.length&&p.optStrip&&p.reuse){   // Zielgröße: Anzahl Leisten (ganze + Zuschnitte dicht gepackt, Leisten haben keine Profilenden)
      const costS=rp=>{let n=0;const cut=[];for(const ps of rp)for(const q of ps){if(!q.cs&&!q.ce)n++;else cut.push(q.len)}cut.sort((x,y)=>y-x);const bins=[];
        for(const c of cut){const i=bins.findIndex(r=>r>=c-EPS);if(i>=0)bins[i]-=c+kerf;else bins.push(SL-c-kerf)}return n+bins.length};
      const before=costS(res.map(r=>r.pieces)),key='S'+JSON.stringify([rows.map(b=>b.segs.map(q=>[Math.round(q[0]*10),Math.round(q[1]*10)])),SL,+p.stripGap,+p.minStrip,+p.offStrip,kerf]);
      res=optimize(rows.map(b=>b.segs),res,SL,+p.stripGap,+p.minStrip,+p.offStrip,kerf,costS,key,fast);optS={before,after:costS(res.map(r=>r.pieces))}}
    if(pl&&rows.length){const before=cost(res.map(r=>r.pieces));
      if(p.opt&&p.reuse){const key=JSON.stringify([rows.map(b=>b.segs.map(q=>[Math.round(q[0]*10),Math.round(q[1]*10)])),rows.map(b=>b.sep?(paired(b)?2:1):0),butt?rows.map(b=>Math.round((b.v1-b.v0)*10)):0,L,W,+p.minPlate,+p.offPlate,kerf]);
        res=optimize(rows.map(b=>b.segs),res,L,0,+p.minPlate,+p.offPlate,kerf,cost,key,fast)}
      optInfo={before,after:cost(res.map(r=>r.pieces)),on:!!(p.opt&&p.reuse)}}
    rows.forEach((b,i)=>{const h=b.v1-b.v0,r=res[i];
      if(pl){rowsP++;badP+=r.offV;shortP+=r.short;
        for(const q of r.pieces)plates.push({u0:q.a,u1:q.b,v0:b.v0,v1:b.v1,len:q.len,h,bd:b,part:b.part,
          type:!q.cs&&!q.ce?'full':q.cs&&q.ce?'both':q.cs?'start':'end'})}
      else{rowsS++;badS+=r.offV;shortS+=r.short;
        for(const q of r.pieces)strips.push({u0:q.a,u1:q.b,v0:b.v0,v1:b.v1,len:q.len,h,full:!q.cs&&!q.ce})}})}
  // Mengen + Nummerierung
  plates.forEach((x,i)=>x.seq=i);strips.forEach((x,i)=>x.seq=i);
  const wideG=butt?packButt(plates,L,W,kerf,p.reuse):groupPlates(plates.filter(x=>!x.bd.sep),L,kerf,p.reuse);
  const sepBands=pbs.filter(b=>b.sep),lanes=sepBands.map(bd=>groupPlates(plates.filter(x=>x.bd===bd),L,kerf,p.reuse).sort((x,y)=>firstSeq(x)-firstSeq(y)));
  let narG=[];
  if(rip&&rip.used){const iF=sepBands.indexOf(fB),iL=sepBands.indexOf(lB),A=lanes[iF],B=lanes[iL];
    for(let i=0;i<Math.max(A.length,B.length);i++)narG.push({ps:[...(A[i]?A[i].ps:[]),...(B[i]?B[i].ps:[])]});lanes[iF]=[];lanes[iL]=[]}
  for(const l of lanes)narG.push(...l);
  const plateG=number([...wideG,...narG],''),stripG=number(groupStrips(strips,SL,+p.kerf,p.reuse),'L');
  const plateCount=plateG.length,stripCount=stripG.length,f=1+(+p.waste||0)/100;
  const area=areaOf(rawRoom,rawObs)/1e6;
  const per=q=>q.reduce((s,c,i)=>s+Math.hypot(q[(i+1)%q.length].x-c.x,q[(i+1)%q.length].y-c.y),0);
  const edge=(per(rawRoom)+rawObs.reduce((s,o)=>s+per(o),0))/1000;
  // Hinweise
  if(sys.gapR&&(p.gap<sys.gapR[0]||p.gap>sys.gapR[1]))warn.push('Randabstand außerhalb '+sys.gapR.join('–')+' mm ('+sys.src+').');
  if(sys.sgR&&(p.stripGap<sys.sgR[0]||p.stripGap>sys.sgR[1]))warn.push('Stirnfuge der Leisten außerhalb '+sys.sgR.join('–')+' mm ('+sys.src+').');
  if((+p.stripWall||0)<sys.stripWall)warn.push('Leisten-Wandabstand kleiner als '+sys.stripWall+' mm ('+sys.src+').');
  if(+p.offPlate<sys.offPlate)warn.push('Platten-Stoßversatz kleiner als '+sys.offPlate+' mm ('+sys.src+(sys.src.startsWith('GUTEX')?', dort Annahme':'')+').');
  if(+p.offStrip<sys.offStrip)warn.push('Leisten-Stoßversatz kleiner als '+sys.offStrip+' mm ('+sys.src+').');
  const mer=+p.minEdgeRow||0;
  if(mer&&Math.min(fr,vmax-vmin)<mer-EPS)warn.push('Erste Plattenreihe schmaler als '+mer+' mm ('+sys.src+').');
  if(badP)warn.push(badP+' Plattenstoß/-stöße mit weniger als '+p.offPlate+' mm Versatz zur Vorreihe – Geometrie lässt es nicht anders zu, bitte prüfen.');
  if(shortP)warn.push(shortP+' Plattenstück(e) kürzer als '+p.minPlate+' mm.');
  if(badS)warn.push(badS+' Leistenstoß/-stöße mit weniger als '+p.offStrip+' mm Versatz zur vorhergehenden Leistenreihe.');
  if(shortS)warn.push(shortS+' Leistenstück(e) kürzer als '+p.minStrip+' mm.');
  const nicheS=strips.filter(s=>s.len<p.minStrip-EPS).length-shortS;
  if(nicheS>0)warn.push(nicheS+' Leistenstück(e) in Nischen kürzer als '+p.minStrip+' mm, weil der Bereich selbst kürzer ist.');
  const narrow=(()=>{let m=Infinity,what='';const lv=new Set();for(const poly of[R,...O])for(const q of poly)lv.add(Math.round(q.y*10)/10);
    const bs=bands.filter(b=>b.segs&&b.segs.length),len=(a,b)=>band(R,O,a,b).reduce((t,q)=>t+q[1]-q[0],0),pb=bs.filter(b=>b.kind==='plate');
    for(const b of[pb[0],pb[pb.length-1]])if(b){const h=b.v1-b.v0;if(h<m){m=h;what='Randreihe'}}
    for(const b of bs)for(const v of lv){const d1=v-b.v0,d2=b.v1-v;if(d1>1&&d2>1&&Math.abs(len(v-.07,v-.03)-len(v+.03,v+.07))>30){const d=b.kind==='strip'?0:Math.min(d1,d2);
        if(d<m){m=d;what=b.kind==='strip'?'eine Leiste läuft in eine Stufe oder einen Vorsprung':'Stufe oder Vorsprung in einer Plattenreihe'}}}
    return{m:isFinite(m)?m:0,what}})();
  const lastB=bands[bands.length-1],lh=lastB.v1-lastB.v0,H=vmax-vmin,pitch=W+SW;
  const endOk=f=>{if(f>=H)return true;const r=(H-f)%pitch;return r<EPS||r-SW>=Math.max(80,mer)};let sug='';
  for(let d=1;d<W;d++){const c=[W/2-d,W/2+d].find(f=>f>=Math.max(80,mer)&&f<=W&&endOk(f));if(c){sug=' Vorschlag: '+c+' mm.';break}}
  if(lastB.kind==='strip')warn.push('Die Verlegung endet mit einer Leiste direkt am Rand'+(lh<SW-EPS?' (nur '+Math.round(lh)+' mm Platz)':'')+'. Breite der 1. Plattenreihe anpassen.'+sug);
  else if(lh<Math.max(50,mer)-EPS)warn.push('Letzte Plattenreihe nur '+Math.round(lh)+' mm breit'+(mer?' (mind. '+mer+' mm, '+sys.src+')':'')+'. Breite der 1. Plattenreihe anpassen.'+sug);
  const isCutP=x=>x.type!=='full'||x.h<W-EPS;
  // Stücke für die raumübergreifende Restnutzung
  const pool=butt?{butt:true,pieces:plates.map(x=>({len:x.len,h:x.h})),sep:0}:{wide:plates.filter(x=>!x.bd.sep).map(x=>({type:x.type,len:x.len})),sep:narG.length};
  pool.strips=strips.map(x=>({len:x.len,full:x.full}));
  return{ok:true,warn,sys,rip,optInfo,optS,narrow,pool,plateWaste:1-plates.reduce((t,x)=>t+x.len*x.h,0)/(plateCount*L*W),firstRow:fr,T,Ti,R,O,plates,strips,bands,rowsP,rowsS,area,edge,lastRow:lh,lastKind:lastB.kind,
    plateCount,stripCount,plateOrder:Math.ceil(plateCount*f-1e-9),stripOrder:Math.ceil(stripCount*f-1e-9),
    plateFull:plateG.filter(g=>g.ps.length===1&&!isCutP(g.ps[0])).length,plateCutPieces:plates.filter(isCutP).length,
    stripFull:strips.filter(x=>x.full).length,stripCutPieces:strips.filter(x=>!x.full).length,stripCutFrom:stripG.filter(g=>!g.ps[0].full||g.ps.length>1).length,
    stripMeters:strips.reduce((s,x)=>s+x.len,0)/1000,ruleStrips:sys.rulePcs?Math.ceil(area*sys.rulePcs-1e-9):null,noStrips,butt,
    plateCuts:plates.filter(isCutP).map(x=>({k:x.nr,c:Math.round(x.len)+' × '+Math.round(x.h)})),
    stripCuts:strips.filter(x=>!x.full).map(x=>({k:x.nr,c:String(Math.round(x.len))}))}}
// Mindest-Streifenbreite (Option): Breite der 1. Reihe so wählen, dass weder Randreihen noch Streifen an Stufen/Vorsprüngen schmaler sind;
// unter den zulässigen Breiten die mit den wenigsten Platten. Ergebnis je Geometrie/Einstellung gemerkt.
const memoN=new Map();
function plan(room,opt){const p=room.params,lim=+p.narrowMin;
  if(!(p.avoidNarrow&&lim>0)||!room.pts||room.pts.length<3)return compute(room,opt);
  const key=JSON.stringify([room.pts.map(q=>[Math.round(q.x),Math.round(q.y)]),(room.obstacles||[]).map(o=>o.pts?o.pts.map(q=>[Math.round(q.x),Math.round(q.y)]):o),p]),W=+p.plateW,at=f=>({...room,params:{...p,symm:false,firstRow:f}});
  let f=memoN.get(key);
  if(f==null){if(opt&&opt.fast)return compute(room,opt);
    const cand=[];for(let x=Math.min(W,Math.max(lim,60));x<=W+EPS;x+=2){const r=compute(at(x),{fast:true});if(!r.ok)break;cand.push({x,m:r.lastKind==='plate'?r.narrow.m:0,n:r.plateCount})}
    if(!cand.length)return compute(room,opt);
    const ok=cand.filter(c=>c.m>=lim-EPS);
    if(ok.length){ok.sort((a,b)=>a.n-b.n||b.m-a.m);let best=null;for(const c of ok.slice(0,3)){const r=compute(at(c.x));if(!best||r.plateCount<best.n||(r.plateCount===best.n&&c.m>best.m))best={x:c.x,n:r.plateCount,m:c.m}}f=best.x}
    else{cand.sort((a,b)=>b.m-a.m);f=cand[0].x}
    if(memoN.size>60)memoN.delete(memoN.keys().next().value);memoN.set(key,f)}
  const r=compute(at(f),opt);if(r.ok){r.autoRow=f;if(r.narrow.m<lim-EPS)r.warn.push('Mindest-Streifenbreite '+lim+' mm nicht erreichbar: schmalster Streifen '+Math.round(r.narrow.m)+' mm ('+r.narrow.what+').')}
  return r}
// Raumübergreifende Restnutzung: alle Stücke gleicher Platten/Leisten gemeinsam packen (Ergebnisse von compute/plan, gleiche Materialmaße)
function pooled(list){let plates=0;const wide=[],bt=[],sp=[];let P0=null;
  for(const{r,p}of list){P0=P0||p;if(r.pool.butt)bt.push(...r.pool.pieces);else{wide.push(...r.pool.wide);plates+=r.pool.sep}sp.push(...r.pool.strips)}
  if(!P0)return{plates:0,strips:0};const L=+P0.plateL,W=+P0.plateW,k=+P0.kerf;wide.forEach((x,i)=>x.seq=i);sp.forEach((x,i)=>x.seq=i);
  if(bt.length)plates+=packButt(bt,L,W,k,true).length;if(wide.length)plates+=groupPlates(wide,L,k,true).length;
  return{plates,strips:sp.length?groupStrips(sp,+P0.stripL,k,true).length:0}}
return{compute,plan,pooled,SYS,offsetPoly,band,areaOf,layRow,layRows,optimize,groupPlates,groupStrips};
})();

