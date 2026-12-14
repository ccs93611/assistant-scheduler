/* ====== 側顱 X 光分析（治療計劃單「LH日式矯正分析」項目旁的「📐 側顱分析」） ======
   分析項目：Polygon（Downs／Northwestern 項目，日本人常模，照 LH 的 Polygon 表；兩個 mm 項目要標比例尺）
   流程：上傳側顱 X 光原圖 → 🤖 AI 先標點（也可以不用，全部自己點）→ 醫師在原圖上拖曳修正 → 自動算角度、畫 Polygon 圖 → 儲存
   儲存只存縮小圖（tpFiles）與每個點的相對位置（0～1），不存原圖；mm 項目用比例尺兩點（R1、R2）與 p.ceph.mm 換算
   p.ceph = {img: 縮小圖檔案編號（本機測試為 dataURL）, w, h: 標點時影像的寬高（算角度用的長寬比）, pts:{S:[x,y],…}, ai: 有沒有用 AI 標點, at, by}
   用到 treatment-plan.html 的 modal、esc、cur、touch、renderEditor、DB、fs、firebase、nowLocal、fmtDT、me、canEdit、isPhotoData */

// 要標的點：[代號, 名稱, 說明]
const CEPH_PTS=[
  ['S','S 蝶鞍點','Sella：蝶鞍輪廓的中心'],
  ['N','N 鼻根點','Nasion：額鼻縫最前點'],
  ['Po','Po 耳點','Porion：外耳道最上點（定 FH 平面）'],
  ['Or','Or 眶點','Orbitale：眼眶下緣最低點（定 FH 平面）'],
  ['A','A 點','上顎前緣最凹處（Subspinale）'],
  ['B','B 點','下顎前緣最凹處（Supramentale）'],
  ['Pog','Pog 頦前點','Pogonion：頦部最前點'],
  ['Gn','Gn 頦頂點','Gnathion：頦部最前下點'],
  ['Me','Me 頦下點','Menton：頦部最下點'],
  ['Go','Go 下顎角點','Gonion：下顎角最外下點'],
  ['Ar','Ar 關節點','Articulare：下顎枝後緣與顱底下緣的交點'],
  ['U1T','上門牙切緣','最前方上顎正中門牙的切端'],
  ['U1A','上門牙根尖','同一顆上門牙的根尖'],
  ['L1T','下門牙切緣','最前方下顎正中門牙的切端'],
  ['L1A','下門牙根尖','同一顆下門牙的根尖'],
  ['Mo','大臼齒咬合點','上下第一大臼齒咬合接觸處（定咬合平面）'],
  ['R1','比例尺 起點','選填：X 光上尺規的一個刻度（算 mm 用）',1],
  ['R2','比例尺 終點','選填：同一把尺的另一個刻度，兩點距離填在下方',1],
];
const CEPH_REQ=CEPH_PTS.filter(x=>!x[3]); // 必標的點（比例尺選填）
// 描線（OP＝上下門牙切緣的中點，與 Mo 連成咬合平面）
const CEPH_LINES=[['S','N'],['Po','Or'],['N','Pog'],['N','A'],['N','B'],['A','Pog'],['Go','Me'],['Ar','Go'],['S','Gn'],['U1A','U1T'],['L1A','L1T'],['Mo','OP'],['R1','R2']];
// 分析項目（平均 ± 標準差；超出 ±1 SD 標 ↑↓）。poly：畫在 Polygon 圖上的組
const CEPH_GROUPS=[
  {poly:true,items:[
    {k:'Facial',label:'Facial angle',zh:'顏面角（FH－N-Pog）',mean:84.83,sd:3.05},
    {k:'Convex',label:'Convexity',zh:'顏面突度（N-A-Pog）',mean:7.58,sd:4.95},
    {k:'ABpl',label:'A-B plane',zh:'AB 平面角（AB－N-Pog）',mean:-4.81,sd:3.50},
    {k:'MP',label:'Mandibular plane',zh:'下顎平面角（FH－Go-Me）',mean:28.81,sd:5.23},
    {k:'Yax',label:'Y-axis',zh:'Y 軸角（FH－S-Gn）',mean:65.38,sd:5.63}]},
  {poly:true,items:[
    {k:'OccFH',label:'Occlusal plane',zh:'咬合平面角（FH－咬合平面）',mean:11.42,sd:3.64},
    {k:'U1L1',label:'Interincisal',zh:'上下門牙夾角',mean:124.09,sd:7.63},
    {k:'L1Occ',label:'L-1 to Occlusal',zh:'下門牙－咬合平面',mean:23.84,sd:5.28},
    {k:'IMPA',label:'L-1 to Mandibular',zh:'下門牙－下顎平面（IMPA）',mean:96.33,sd:5.78},
    {k:'U1AP',label:'U-1 to A-P plane',zh:'上門牙切緣到 A-Pog 線（mm）',mean:8.92,sd:1.88,unit:'mm'},
    {k:'FMIA',label:'FMIA',zh:'FH－下門牙',mean:54.63,sd:6.47}]},
  {poly:true,items:[
    {k:'FHSN',label:'FH to SN plane',zh:'FH－SN 平面',mean:6.19,sd:2.89}]},
  {poly:true,items:[
    {k:'SNA',label:'SNA',zh:'上顎相對顱底的前後位置',mean:82.32,sd:3.45},
    {k:'SNB',label:'SNB',zh:'下顎相對顱底的前後位置',mean:78.90,sd:3.45},
    {k:'ANB',label:'SNA-SNB diff.',zh:'ANB：上下顎前後關係',mean:3.39,sd:1.77},
    {k:'U1NP',label:'U-1 to N-P plane',zh:'上門牙切緣到 N-Pog 線（mm）',mean:11.74,sd:2.73,unit:'mm'}]},
  {poly:true,items:[
    {k:'U1FH',label:'U-1 to FH plane',zh:'上門牙－FH',mean:111.13,sd:5.54},
    {k:'U1SN',label:'U-1 to SN plane',zh:'上門牙－SN',mean:104.54,sd:5.55}]},
  {poly:true,items:[
    {k:'Gonial',label:'Gonial angle',zh:'下顎角（Ar-Go-Me）',mean:122.23,sd:4.61},
    {k:'Ramus',label:'Ramus inclination',zh:'下顎枝傾斜（FH－Ar-Go）',mean:87.07,sd:4.40}]},
];
const CEPH_NORM=CEPH_GROUPS.flatMap(g=>g.items);
// 每個項目用到的線（數值分析點選項目時，在 X 光上用紅線標出）
const CEPH_HL={Facial:'Po-Or N-Pog',Convex:'N-A A-Pog',ABpl:'A-B N-Pog',MP:'Po-Or Go-Me',Yax:'Po-Or S-Gn',OccFH:'Po-Or Mo-OP',
  U1L1:'U1A-U1T L1A-L1T',L1Occ:'L1A-L1T Mo-OP',IMPA:'L1A-L1T Go-Me',FMIA:'Po-Or L1A-L1T',FHSN:'Po-Or S-N',
  SNA:'S-N N-A',SNB:'S-N N-B',ANB:'N-A N-B',U1FH:'U1A-U1T Po-Or',U1SN:'U1A-U1T S-N',U1AP:'A-Pog U1A-U1T',U1NP:'N-Pog U1A-U1T',Gonial:'Ar-Go Go-Me',Ramus:'Ar-Go Po-Or',
  U1NA:'U1A-U1T N-A',L1NB:'L1A-L1T N-B',OccSN:'Mo-OP S-N',GoGnSN:'Go-Gn S-N'};
// 紅線的線段（0～1 相對座標）：兩條線時延長到交點，看得出夾角；其他情況各自前後延長一點
function cephHlSegs(k,P){const ls=(CEPH_HL[k]||'').split(' ').filter(Boolean).map(x=>x.split('-').map(P));if(ls.some(([a,b])=>!a||!b))return {segs:[],x:null};
  const ext=([a,b],t)=>[[a[0]-(b[0]-a[0])*t,a[1]-(b[1]-a[1])*t],[b[0]+(b[0]-a[0])*t,b[1]+(b[1]-a[1])*t]];
  if(ls.length===2){const [[p1,p2],[p3,p4]]=ls,d=(p2[0]-p1[0])*(p4[1]-p3[1])-(p2[1]-p1[1])*(p4[0]-p3[0]);
    if(Math.abs(d)>1e-9){const t=((p3[0]-p1[0])*(p4[1]-p3[1])-(p3[1]-p1[1])*(p4[0]-p3[0]))/d,X=[p1[0]+t*(p2[0]-p1[0]),p1[1]+t*(p2[1]-p1[1])];
      if(X[0]>-0.3&&X[0]<1.3&&X[1]>-0.3&&X[1]<1.3){const far=(a,b)=>Math.hypot(a[0]-X[0],a[1]-X[1])>Math.hypot(b[0]-X[0],b[1]-X[1])?a:b; // 從離交點較遠的那端畫到交點
        return {segs:ls.map(([a,b])=>[far(a,b),X]),x:X}}}}
  return {segs:ls.map(l=>ext(l,0.15)),x:null}}

// 依點的位置算角度（c={w,h,pts}；點是 0～1 相對位置，先換回像素才算得出正確角度；臉朝左或朝右都可以，前方由 Po→Or 決定）
function cephCalc(c){
  const P=k=>{if(k==='OP'){const a=P('U1T'),b=P('L1T');return a&&b?[(a[0]+b[0])/2,(a[1]+b[1])/2]:null}
    const v=c&&c.pts&&c.pts[k];return v?[v[0]*c.w,v[1]*c.h]:null};
  const V=(a,b)=>[b[0]-a[0],b[1]-a[1]];
  const ab=(u,v)=>{const n=Math.hypot(u[0],u[1])*Math.hypot(v[0],v[1]);return n?Math.acos(Math.max(-1,Math.min(1,(u[0]*v[0]+u[1]*v[1])/n)))*180/Math.PI:null}; // 兩向量夾角
  const la=(u,v)=>{const a=ab(u,v);return a==null?null:a>90?180-a:a}; // 兩條線的夾角（銳角）
  const has=(...ks)=>ks.every(k=>P(k));const r={};
  // 前方：有 Po、Or 用 FH 的方向；沒有就用 S→N
  const ant=has('Po','Or')?V(P('Po'),P('Or')):has('S','N')?V(P('S'),P('N')):null;
  // 點 X 在 a-b 線的前方多少（沿著前方、垂直於線的方向；正＝前方）
  const fwd=(X,a,b)=>{if(!ant)return 0;const d=V(a,b),L=Math.hypot(d[0],d[1]);if(!L)return 0;let n=[-d[1]/L,d[0]/L];if(n[0]*ant[0]+n[1]*ant[1]<0)n=[-n[0],-n[1]];const w=V(a,X);return w[0]*n[0]+w[1]*n[1]};
  const FHp=has('Po','Or')?V(P('Or'),P('Po')):null; // FH 往後的方向
  // Polygon
  if(FHp&&has('N','Pog'))r.Facial=ab(FHp,V(P('N'),P('Pog')));
  if(has('N','A','Pog')){const a=ab(V(P('A'),P('N')),V(P('A'),P('Pog')));r.Convex=(180-a)*(fwd(P('A'),P('N'),P('Pog'))>=0?1:-1)}
  if(has('A','B','N','Pog')){const a=la(V(P('A'),P('B')),V(P('N'),P('Pog')));r.ABpl=a*(fwd(P('B'),P('N'),P('Pog'))<fwd(P('A'),P('N'),P('Pog'))?-1:1)}
  if(FHp&&has('Go','Me'))r.MP=la(FHp,V(P('Go'),P('Me')));
  if(FHp&&has('S','Gn'))r.Yax=ab([-FHp[0],-FHp[1]],V(P('S'),P('Gn')));
  if(FHp&&has('Mo','OP'))r.OccFH=la(FHp,V(P('Mo'),P('OP')));
  if(has('U1A','U1T','L1A','L1T'))r.U1L1=ab(V(P('U1T'),P('U1A')),V(P('L1T'),P('L1A')));
  if(has('L1A','L1T','Mo','OP'))r.L1Occ=90-ab(V(P('L1A'),P('L1T')),V(P('Mo'),P('OP')));
  if(has('L1A','L1T','Go','Me'))r.IMPA=ab(V(P('L1A'),P('L1T')),V(P('Me'),P('Go')));
  if(r.MP!=null&&r.IMPA!=null)r.FMIA=180-r.MP-r.IMPA;
  if(FHp&&has('S','N'))r.FHSN=la(FHp,V(P('S'),P('N')));
  if(has('S','N','A'))r.SNA=ab(V(P('N'),P('S')),V(P('N'),P('A')));
  if(has('S','N','B'))r.SNB=ab(V(P('N'),P('S')),V(P('N'),P('B')));
  if(r.SNA!=null&&r.SNB!=null)r.ANB=r.SNA-r.SNB;
  if(FHp&&has('U1A','U1T'))r.U1FH=ab(V(P('U1A'),P('U1T')),FHp);
  if(has('U1A','U1T','S','N'))r.U1SN=ab(V(P('U1A'),P('U1T')),V(P('N'),P('S')));
  if(has('Ar','Go','Me'))r.Gonial=ab(V(P('Go'),P('Ar')),V(P('Go'),P('Me')));
  if(FHp&&has('Ar','Go'))r.Ramus=ab(V(P('Go'),P('Ar')),FHp);
  // mm 項目：需要比例尺（R1、R2 兩點與實際距離 c.mm）；正值＝上門牙切緣在線的前方
  const pxmm=has('R1','R2')&&c.mm>0?Math.hypot(...V(P('R1'),P('R2')))/c.mm:0;
  if(pxmm&&has('U1T','A','Pog'))r.U1AP=fwd(P('U1T'),P('A'),P('Pog'))/pxmm;
  if(pxmm&&has('U1T','N','Pog'))r.U1NP=fwd(P('U1T'),P('N'),P('Pog'))/pxmm;
  // Steiner（目前不顯示）
  if(has('U1A','U1T','N','A'))r.U1NA=la(V(P('U1A'),P('U1T')),V(P('N'),P('A')));
  if(has('L1A','L1T','N','B'))r.L1NB=la(V(P('L1A'),P('L1T')),V(P('N'),P('B')));
  if(has('Mo','OP','S','N'))r.OccSN=la(V(P('Mo'),P('OP')),V(P('S'),P('N')));
  if(has('Go','Gn','S','N'))r.GoGnSN=la(V(P('Go'),P('Gn')),V(P('S'),P('N')));
  return r;
}
const cephFlag=(n,v)=>v==null?'':v>n.mean+n.sd?'hi':v<n.mean-n.sd?'lo':'ok';
const cephFmt=(n,v)=>v==null?(n.unit==='mm'?'需比例尺':'—'):v.toFixed(1)+(n.unit==='mm'?' mm':'°');
function cephTableHtml(c,pr){const r=cephCalc(c),G=pr?CEPH_GROUPS.map(g=>({...g,items:g.items.filter(n=>r[n.k]!=null)})).filter(g=>g.items.length):CEPH_GROUPS; // pr＝列印用
  return `<table class="ceph-tbl"><thead><tr><th>項目</th><th class="num">測量值</th><th class="num">Mean</th><th class="num">S.D.</th><th></th><th class="pg-h">Polygon<span class="pg-t" style="left:${50-10*50/CEPH_PR}%">−10°</span><span class="pg-t" style="left:50%">0</span><span class="pg-t" style="left:${50+10*50/CEPH_PR}%">+10°</span></th></tr></thead>${G.map(g=>`<tbody class="${g.poly?'poly':''}">${g.title?`<tr class="gh"><th colspan="6">${esc(g.title)}</th></tr>`:''}${g.items.map((n,i)=>{const v=r[n.k],f=cephFlag(n,v);
    return `<tr class="${f}" data-hl="${n.k}" title="點一下在 X 光上用紅線標出"><td><b>${esc(n.label)}</b><small>${esc(n.zh)}</small></td><td class="num">${cephFmt(n,v)}</td><td class="num">${n.mean}</td><td class="num">±${n.sd}</td><td class="fl">${f==='hi'?'↑':f==='lo'?'↓':''}</td><td class="pg">${g.poly?cephPolySeg(g.items,i,r):''}</td></tr>`}).join('')}</tbody>`).join('')}</table>`}
// Polygon 圖的一列：中線＝平均值；細線＝±1 SD；粗線＝測量值；每組上下兩端回到中線。橫軸每格 1°，左右各 CEPH_PR 度
const CEPH_PR=20;
function cephPolySeg(items,i,r){const X=d=>Math.max(1.5,Math.min(98.5,50+d*50/CEPH_PR)),n=items.length;
  const xv=j=>{const it=items[j],v=r[it.k];return v==null?50:X(v-it.mean)},xs=(j,sg)=>X(sg*items[j].sd);
  const line=(fx,cls)=>{const a=i===0?50:(fx(i-1)+fx(i))/2,b=i===n-1?50:(fx(i)+fx(i+1))/2;return `<polyline class="${cls}" vector-effect="non-scaling-stroke" points="${a.toFixed(2)},0 ${fx(i).toFixed(2)},50 ${b.toFixed(2)},100"/>`};
  let gd='';for(let d=-CEPH_PR+1;d<CEPH_PR;d++)if(d)gd+=`<line class="${d%10?'g1':'g10'}" vector-effect="non-scaling-stroke" x1="${X(d)}" y1="0" x2="${X(d)}" y2="100"/>`;
  return `<svg class="ceph-pseg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${gd}${line(j=>xs(j,-1),'env')}${line(j=>xs(j,1),'env')}<line class="mid" vector-effect="non-scaling-stroke" x1="50" y1="0" x2="50" y2="100"/>${line(xv,'val')}</svg>`}
// Polygon 圖：中線＝平均值；細線＝±1 SD 範圍；粗線＝測量值（橫軸單位為度，每組上下兩端回到中線）
function cephPolygonSvg(c){const r=cephCalc(c),W=300,CX=W/2,K=4.6,ROW=26,GAP=18;let y=10;const env=[],val=[],rows=[];
  for(const g of CEPH_GROUPS.filter(g=>g.poly)){const y0=y;env.push([[CX,y0]]);val.push([[CX,y0]]);y+=ROW*0.6;
    for(const n of g.items){const v=r[n.k],x=v==null?CX:Math.max(4,Math.min(W-4,CX+(v-n.mean)*K));
      env[env.length-1].unshift([CX-n.sd*K,y]);env[env.length-1].push([CX+n.sd*K,y]);val[val.length-1].push([x,y]);rows.push(y);y+=ROW}
    y+=-ROW+ROW*0.6;env[env.length-1].unshift([CX,y]);env[env.length-1].push([CX,y]);val[val.length-1].push([CX,y]);y+=GAP}
  const H=y;const pl=a=>a.map(p=>p.map(Math.round).join(',')).join(' ');
  const grid=[-30,-20,-10,10,20,30].map(d=>`<line class="gd" x1="${CX+d*K}" y1="0" x2="${CX+d*K}" y2="${H}"/>`).join('');
  return `<svg class="ceph-poly" viewBox="0 0 ${W} ${H}" aria-label="Polygon">${grid}<rect class="fr" x="0" y="0" width="${W}" height="${H}"/>
    ${env.map(e=>`<polygon class="env" points="${pl(e)}"/>`).join('')}<line class="mid" x1="${CX}" y1="0" x2="${CX}" y2="${H}"/>
    ${val.map(v=>`<polyline class="val" points="${pl(v)}"/>`).join('')}</svg>`}
// Polygon 表＋圖（左表右圖，列印與畫面共用）
function cephPolyHtml(c,pr){return `<div class="ceph-pg">${cephTableHtml(c,pr)}</div>`} // Polygon 圖在表格最右欄
// 描線圖（列印用）：SVG 疊在縮小圖上
function cephSvg(c){const W=1000,H=Math.round(1000*c.h/c.w);
  const P=k=>{if(k==='OP'){const a=P('U1T'),b=P('L1T');return a&&b?[(a[0]+b[0])/2,(a[1]+b[1])/2]:null}const v=c.pts[k];return v?[v[0]*W,v[1]*H]:null};
  const ln=CEPH_LINES.map(([a,b])=>{const p=P(a),q=P(b);return p&&q?`<line x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}"/>`:''}).join('');
  const pt=CEPH_PTS.map(([k])=>{const p=P(k);return p?`<circle cx="${p[0]}" cy="${p[1]}" r="6"/><text x="${p[0]+10}" y="${p[1]-8}">${k}</text>`:''}).join('');
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><g class="l">${ln}</g><g class="p">${pt}</g></svg>`}
// 列印頁（一張 A4）：img 傳入縮小圖的 dataURL
// 矯正分析表單（照診所紙本）：存在 p.orthoF；type：text 文字、area 多行、lr 無／左／右（可複選左右）、pick 單選（再點一次取消）、chk 打勾、num 數字
const OF_PAGES={
  cc:[{title:'主訴',fields:[{k:'cc',l:'主訴',t:'area'}]},
    {title:'顳顎關節',fields:[{k:'tmjClick',l:'Click',t:'lr'},{k:'tmjPain',l:'Pain',t:'lr'}]},
    {title:'特記事項',cls:'col2',fields:[
      {k:'endo',l:'已根管治療',t:'teeth'},
      {k:'endoNeed',l:'需根管治療',t:'teeth'},
      {k:'perio',l:'牙周狀況',t:'sel',o:['Normal','Gingivitis','Periodontitis']},
      {k:'gummy',l:'Gummy smile（笑齦）',t:'mm'},
      {k:'asym',l:'左右臉不對稱',t:'text'},
      {k:'occCant',l:'咬合平面歪斜',t:'cant'},
      {k:'occSurg',l:'須配合正顎手術才可改善',t:'chk'}]}],
  plan:[{title:'治療計劃',fields:[{k:'brk',l:'矯正器黏著',t:'sel',o:['同時','上顎→下顎','下顎→上顎'],e:'（未選擇）'},{k:'tempTeeth',l:'需臨時假牙',t:'teeth'},
    {k:'ext',l:'矯正拔牙',t:'teeth',nw:true},{k:'wisdom',l:'智齒',t:'teeth',only:['18','28','38','48']},{k:'tad',l:'骨釘',t:'text'},{k:'space',l:'空間保留（假牙或植牙）',t:'teeth'},
    {k:'u1',l:'術後上門牙代償性傾斜',t:'sel',o:['外傾','內傾']},{k:'l1',l:'術後下門牙代償性傾斜',t:'sel',o:['外傾','內傾']}]}]};
// 咬合平面歪斜：下拉選擇＋圖示（從正面看病人：病人右側在畫面左邊；十字是水平／正中參考線，紅線是咬合平面）
const OF_CANT=['無歪斜','病人右側較高','病人左側較高'];
function cantSvg(v){const y=v==='病人右側較高'?[10,30]:v==='病人左側較高'?[30,10]:v==='無歪斜'?[20,20]:null;
  return `<svg class="of-cant-svg" viewBox="0 0 80 40" width="80" height="40" aria-hidden="true"><line x1="4" y1="20" x2="76" y2="20" stroke="#9aa7ab" stroke-width="2"/><line x1="40" y1="3" x2="40" y2="37" stroke="#9aa7ab" stroke-width="2"/>${y?`<line x1="8" y1="${y[0]}" x2="72" y2="${y[1]}" stroke="#e53935" stroke-width="3.5" stroke-linecap="round"/>`:''}<text x="2" y="38" font-size="8" fill="#888">右</text><text x="71" y="38" font-size="8" fill="#888">左</text></svg>`}
function ofTeethChart(arr,nw,only){const on=new Set(arr||[]),W=new Set(['18','28','38','48']),O=only?new Set(only):null,R=(a)=>a.filter(t=>!(nw&&W.has(t))&&(!O||O.has(t))).map(t=>`<i class="${on.has(t)?'on':''}">${t}</i>`).join('');
  const row=(r,l)=>`<div class="tc-row">${R(r)}<b></b>${R(l)}</div>`,perm=[18,17,16,15,14,13,12,11].map(String),permL=[21,22,23,24,25,26,27,28].map(String),
    lo=[48,47,46,45,44,43,42,41].map(String),loL=[31,32,33,34,35,36,37,38].map(String),pu=['55','54','53','52','51'],puL=['61','62','63','64','65'],pl=['85','84','83','82','81'],plL=['71','72','73','74','75'];
  const prim=!O&&[...pu,...puL,...pl,...plL].some(t=>on.has(t)),other=[...on].filter(t=>![...perm,...permL,...lo,...loL,...pu,...puL,...pl,...plL].includes(t));
  return `<span class="tchart">${row(perm,permL)}<span class="tc-mid"></span>${row(lo,loL)}${prim?`<span class="tc-gap"></span>${row(pu,puL)}<span class="tc-mid"></span>${row(pl,plL)}`:''}${other.length?`<span class="tc-other">${esc(other.join('、'))}</span>`:''}</span>`}
const ofHas=v=>Array.isArray(v)?v.length>0:v!==undefined&&v!==null&&v!==''&&v!==false;
function ofHtml(pg,F,ro){F={...(F||{})};if(F.tempTxt&&!F.tempTeethTxt)F.tempTeethTxt=F.tempTxt; // 舊資料：臨時假牙說明搬到「需臨時假牙」的說明
  const d=ro?'disabled':'';
  const field=x=>{const v=F[x.k];
    if(x.t==='area')return `<label class="of-row of-wide"><span>${x.l}</span><textarea class="of-in" data-of="${x.k}" rows="2" ${d}>${esc(v||'')}</textarea></label>`;
    if(x.t==='lr'||x.t==='pick'){const opts=x.t==='lr'?['無','左','右']:x.o,cur=x.t==='lr'?(v||[]):[v];
      return `<div class="of-row"><span>${x.l}</span><span class="of-chips" data-of="${x.k}" data-type="${x.t}">${opts.map(o=>`<button type="button" class="of-chip ${cur.includes(o)?'on':''}" data-v="${o}" ${d}>${o}</button>`).join('')}</span></div>`}
    if(x.t==='cant'){const opts=OF_CANT.includes(v)||!v?OF_CANT:[...OF_CANT,v];
      return `<div class="of-row"><span>${x.l}</span><select class="of-in of-sel" data-of="${x.k}" ${d}><option value="">（未選擇）</option>${opts.map(o=>`<option ${o===v?'selected':''}>${esc(o)}</option>`).join('')}</select><span class="of-cant-ic">${cantSvg(v)}</span><input class="of-in" data-of="occCantTxt" value="${esc(F.occCantTxt||'')}" placeholder="說明" ${d}></div>`}
    if(x.t==='teeth'){const arr=Array.isArray(v)?v:(v?(String(v).match(/[1-8][1-8]/g)||[String(v)]):[]); // 舊資料是文字（例如「14、24」）就取出牙位 // 牙位：按一下開牙圖點選
      return `<div class="of-row"><span>${x.l}</span><button type="button" class="of-teeth ${arr.length?'':'empty'}" data-of="${x.k}" ${x.nw?'data-nw="1"':''} ${x.only?`data-only="${x.only.join(',')}"`:''} data-v='${esc(JSON.stringify(arr))}' ${d}>${arr.length?ofTeethChart(arr,x.nw,x.only):'點選牙位 🦷'}</button><input class="of-in" data-of="${x.k}Txt" value="${esc(F[x.k+'Txt']||'')}" placeholder="說明" ${d}></div>`}
    if(x.t==='sel'){const opts=!v||x.o.includes(v)?x.o:[...x.o,v];
      return `<div class="of-row"><span>${x.l}</span><select class="of-in of-sel2" data-of="${x.k}" ${d}><option value="">${x.e||'（未選擇）'}</option>${opts.map(o=>`<option ${o===v?'selected':''}>${esc(o)}</option>`).join('')}</select><input class="of-in" data-of="${x.k}Txt" value="${esc(F[x.k+'Txt']||'')}" placeholder="說明" ${d}></div>`}
    if(x.t==='mm'){const n=v==null||v===''?'':(String(v).match(/[0-9]+(\.[0-9]+)?/)||[''])[0];
      return `<label class="of-row"><span>${x.l}</span>約<input class="of-in of-num of-mm" type="number" step="0.5" min="0" inputmode="decimal" data-of="${x.k}" value="${esc(n)}" ${d}>mm<input class="of-in" data-of="${x.k}Txt" value="${esc(F[x.k+'Txt']||'')}" placeholder="說明" ${d}></label>`}
    if(x.t==='chk')return `<label class="of-row of-chk"><input type="checkbox" data-of="${x.k}" ${v?'checked':''} ${d}><span>${x.l}</span></label>`;
    if(x.t==='num')return `<label class="of-row"><span>${x.l}</span><input class="of-in of-num" type="number" step="0.1" inputmode="decimal" data-of="${x.k}" value="${esc(v??'')}" placeholder="未評估" ${d}>${x.u||''}</label>`;
    return `<label class="of-row"><span>${x.l}</span><input class="of-in" data-of="${x.k}" value="${esc(v||'')}" placeholder="${esc(x.ph||'')}" ${d}></label>`};
  return OF_PAGES[pg].map(sec=>`<div class="of-sec"><h4>${sec.title}</h4><div class="of-grid ${sec.two?'two':''} ${sec.cls||''}">${sec.fields.map(field).join('')}</div></div>`).join('')}
function ofRead(box){const F={};
  box.querySelectorAll('[data-of]').forEach(el=>{const k=el.dataset.of;
    if(el.classList.contains('of-teeth')){F[k]=JSON.parse(el.dataset.v||'[]');return}
    if(el.classList.contains('of-chips')){const on=[...el.querySelectorAll('.of-chip.on')].map(b=>b.dataset.v);F[k]=el.dataset.type==='lr'?on:(on[0]||'')}
    else if(el.type==='checkbox')F[k]=el.checked;else F[k]=el.value.trim()});
  for(const k of Object.keys(F))if(!ofHas(F[k]))delete F[k];return F}
// 列印：只印有填的欄位
function ofPrintHtml(pg,F){F=F||{};const val=(x,v)=>x.t==='mm'?'約 '+v+' mm':x.t==='lr'||x.t==='teeth'?(Array.isArray(v)?v.join('、'):v):x.t==='chk'?'✔':x.t==='num'?v+(x.u||''):v;
  return OF_PAGES[pg].map(sec=>{const one=sec.fields.length===1&&sec.fields[0].l===sec.title;const rows=sec.fields.filter(x=>ofHas(F[x.k])||(x.t==='cant'&&ofHas(F.occCantTxt))||((x.t==='teeth'||x.t==='sel'||x.t==='mm')&&ofHas(F[x.k+'Txt']))).map(x=>x.t==='chk'?`<div>☑ ${x.l}</div>`:x.t==='mm'?`<div><b>${x.l}：</b>${esc([ofHas(F[x.k])?'約 '+F[x.k]+' mm':'',F[x.k+'Txt']||''].filter(Boolean).join('，'))}</div>`:x.t==='sel'?`<div><b>${x.l}：</b>${esc([F[x.k],F[x.k+'Txt']].filter(Boolean).join('，'))}</div>`:x.t==='teeth'?`<div class="of-pr-cant"><b>${x.l}：</b>${ofHas(F[x.k])?ofTeethChart(F[x.k],x.nw,x.only):''}${F[x.k+'Txt']?esc(F[x.k+'Txt']):''}</div>`:x.t==='cant'?`<div class="of-pr-cant"><b>${x.l}：</b>${F[x.k]?cantSvg(F[x.k])+esc(F[x.k]):''}${F.occCantTxt?(F[x.k]?'，':'')+esc(F.occCantTxt):''}</div>`:`<div>${one?'':`<b>${x.l}：</b>`}${esc(String(val(x,F[x.k])))}</div>`);
    return rows.length?`<div class="of-pr"><b class="of-pr-h">${sec.title}</b>${rows.join('')}</div>`:''}).join('')}
// 矯正分析的文字：主訴與特記事項（p.orthoCC）、治療計畫（p.orthoPlan；舊資料的 p.orthoNote 當成治療計畫）
const orthoPlanOf=p=>p.orthoPlan??p.orthoNote??'';
function cephPrintHtml(p,img){const c=p.ceph&&img?p.ceph:null,cc=p.orthoCC||'',pl=orthoPlanOf(p);
  const sec=(t,v,form)=>v||form?`<div class="ceph-note-pr">${form||''}${v?`<b>${t}</b><div>${esc(v)}</div>`:''}</div>`:'';
  return `<div class="tip-page tip-ceph"><h3>矯正分析${p.orthoDate?`<span class="ob-pr-date">${esc(p.orthoDate.split('-').join('/'))}</span>`:''}<span class="tip-ai-no">治療計劃單 ${esc(p.no)}・${esc(p.name||'')}</span></h3>
    <div class="ceph-pr">${sec('其他特記事項',cc,ofPrintHtml('cc',p.orthoF))}${c?`<div class="ceph-pr-sec"><b class="of-pr-h">側顱分析</b><div class="ceph-pr-row"><div class="ceph-pr-img"><img src="${img}" alt="側顱 X 光">${cephSvg(c)}</div>${cephPolyHtml(c,true)}</div></div>`:''}${sec('其他治療計畫說明',pl,ofPrintHtml('plan',p.orthoF))}</div>
    <div class="tip-disc">${c?`側顱分析標記點${c.ai?'由 AI 初步標記，':''}經醫師確認（${esc(fmtDT(c.at))}）；常模為日本人 Polygon 標準值。`:''}<b>僅供診斷參考，實際治療方式請以醫師評估與說明為準。</b></div></div>`}

// 讀圖：File 或網址 → Image
const cephLoadImg=src=>new Promise((ok,bad)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>bad(new Error('影像讀取失敗'));i.src=src});
// 縮圖：長邊不超過 max，輸出 JPEG
// 給 AI 看的影像：從原圖裁切 (sx,sy,sw,sh)，縮放成 ow×oh，畫上黃色座標格線與像素刻度（AI 靠格線讀座標比較準）
function cephGridImg(img,sx,sy,sw,sh,ow,oh){const c=document.createElement('canvas');c.width=ow;c.height=oh;const x=c.getContext('2d');
  x.fillStyle='#000';x.fillRect(0,0,ow,oh);x.drawImage(img,sx,sy,sw,sh,0,0,ow,oh);
  const raw=Math.max(ow,oh)/10,step=[20,25,40,50,80,100,200,250].find(v=>v>=raw)||Math.ceil(raw/100)*100;
  x.strokeStyle='rgba(255,220,0,.45)';x.lineWidth=1;x.font='bold 11px sans-serif';x.textBaseline='top';
  for(let v=step;v<ow;v+=step){x.beginPath();x.moveTo(v+.5,0);x.lineTo(v+.5,oh);x.stroke()}
  for(let v=step;v<oh;v+=step){x.beginPath();x.moveTo(0,v+.5);x.lineTo(ow,v+.5);x.stroke()}
  const lab=(t,tx,ty)=>{x.lineWidth=3;x.strokeStyle='rgba(0,0,0,.9)';x.strokeText(t,tx,ty);x.fillStyle='#ffdc00';x.fillText(t,tx,ty)};
  for(let v=step;v<ow;v+=step)lab(String(v),v+2,2);for(let v=step;v<oh;v+=step)lab(String(v),2,v+2);
  return {data:c.toDataURL('image/jpeg',0.9).split(',')[1],w:ow,h:oh}}
function cephShrink(img,max,q){const k=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');
  c.width=Math.round(img.naturalWidth*k);c.height=Math.round(img.naturalHeight*k);const x=c.getContext('2d');x.fillStyle='#000';x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);
  return {url:c.toDataURL('image/jpeg',q),w:c.width,h:c.height}}

const orthoDateOf=q=>q.orthoDate||(q.ceph?.at||'').slice(0,10)||(q.createdAt||'').slice(0,10);
const orthoHas=q=>!!(q.ceph||q.orthoCC||q.orthoPlan||q.orthoNote||(q.orthoF&&Object.keys(q.orthoF).length));
async function orthoHistory(p){const nk=srchNorm(p.name),ck=srchNorm(p.chartNo);
  if(fs&&(nk||ck)){const col=fs.collection('tpPlans'),qs=[];if(ck)qs.push(col.where('chartK','==',ck));if(nk)qs.push(col.where('nameK','==',nk));
    try{(await Promise.all(qs.map(q=>q.limit(50).get()))).forEach(x=>x.docs.forEach(d=>addPlanDoc(d)))}catch(e){}}
  const same=q=>q.id!==p.id&&((ck&&srchNorm(q.chartNo)===ck)||(nk&&srchNorm(q.name)===nk&&(!p.birthday||!q.birthday||q.birthday===p.birthday)));
  return [...plans.values()].filter(q=>same(q)&&orthoHas(q)).sort((a,b)=>orthoDateOf(b).localeCompare(orthoDateOf(a))||(b.no||'').localeCompare(a.no||''))}
// src：繼承的來源單（內容從那張單帶入，儲存時存到 p；影像另存一份，不共用檔案）
async function openCeph(p,src){const S=src||p;
  const edit=canEdit()&&p.status==='open';
  const st={img:null,fresh:false,pts:JSON.parse(JSON.stringify(S.ceph?.pts||{})),ai:!!S.ceph?.ai,mm:S.ceph?.mm||10,sel:null,dirty:!!src,bright:100,contrast:100};
  st.sel=(CEPH_REQ.find(([k])=>!st.pts[k])||CEPH_PTS[0])[0];
  const ro_=edit?'':'readonly';
  await modal(`<div class="ob-tabs"><div class="ob-tabbar"><button data-pg="cc">📋 <span class="tl">主訴與特記事項</span><span class="ts">主訴</span></button><button data-pg="ceph">📐 <span class="tl">側顱分析</span><span class="ts">側顱</span></button><button data-pg="plan">📝 <span class="tl">治療計畫</span><span class="ts">計畫</span></button></div>${edit?'<button type="button" class="btn-sm ob-inh" data-c="inherit" title="帶入這位病人以前做過的矯正分析">⤵ 繼承</button>':''}<label class="ob-date">分析日期<b class="req">*</b><input type="date" required data-od value="${esc(p.orthoDate||today())}" ${edit?'':'disabled'}></label></div>
    <div class="ob-book">
    <div class="ob-page of" data-pg="cc">${ofHtml('cc',S.orthoF,!edit)}<div class="of-sec"><h4>其他特記事項</h4><textarea class="ob-ta" data-t="orthoCC" rows="3" placeholder="病史、過敏、其他特記事項…" ${ro_}>${esc(S.orthoCC||'')}</textarea></div></div>
    <div class="ob-page ceph" data-pg="ceph">
      <div class="ceph-stage"><canvas></canvas><canvas class="ceph-loupe" width="150" height="150" hidden></canvas>
        <div class="ceph-empty">${edit?'按「📁 上傳側顱 X 光」選擇影像（JPEG／PNG）':'尚未上傳影像'}</div>
        <div class="ceph-zoom"><button data-c="zin" title="放大">＋</button><button data-c="zout" title="縮小">－</button><button data-c="fit" title="符合視窗">⤢</button></div></div>
      <div class="ceph-side">
        ${edit?`<div class="ceph-tools"><label class="btn-sm">📁 上傳側顱 X 光<input type="file" accept="image/jpeg,image/png" hidden></label><button class="btn-sm ai-btn" data-c="ai">🤖 AI 標點</button></div>`:''}
        <div class="ceph-msg hint"></div>
        <div class="ceph-tabs"><button data-tab="pts">📍 點位標注 <span class="ceph-cnt"></span></button><button data-tab="res">📊 數值分析</button></div>
        <div class="ceph-pane" data-pane="pts">
          <div class="ceph-adj"><label>亮度<input type="range" min="40" max="200" value="100" data-adj="bright"></label><label>對比<input type="range" min="40" max="300" value="100" data-adj="contrast"></label></div>
          <label class="ceph-rul">📏 比例尺兩點的實際距離 <input type="number" min="1" step="1" inputmode="decimal" data-rul value="${S.ceph?.mm||10}" ${edit?'':'disabled'}> mm<span class="hint">（標了比例尺兩點才會算 mm 項目）</span></label>
          <div class="ceph-list"></div></div>
        <div class="ceph-pane" data-pane="res"><div class="ceph-res"></div></div>
      </div>
    </div>
    <div class="ob-page of" data-pg="plan">${ofHtml('plan',S.orthoF,!edit)}<div class="of-sec"><h4>其他治療計畫說明</h4><textarea class="ob-ta" data-t="orthoPlan" rows="4" placeholder="診斷、預估療程、其他說明…" ${ro_}>${esc(orthoPlanOf(S))}</textarea></div></div>
    </div>
    <div class="acts">${edit&&p.ceph?'<button class="btn-danger" data-c="del">刪除側顱分析</button>':''}<span class="sp"></span><button data-c="print">🖨 列印</button><button data-c="cancel">${edit?'取消':'關閉'}</button>${edit?'<button class="btn-primary" data-c="save">儲存</button>':''}</div>`,
  async (box,close)=>{
    box.classList.add('ceph-modal');
    const PG=['cc','ceph','plan'];let pg=null;
    const setPg=n=>{const old=pg;pg=n;box.querySelectorAll('.ob-tabs [data-pg]').forEach(b=>b.classList.toggle('on',b.dataset.pg===n));
      box.querySelectorAll('.ob-page').forEach(x=>x.hidden=x.dataset.pg!==n);
      if(old&&old!==n){const bk=box.querySelector('.ob-book');bk.classList.remove('flip-next','flip-prev');void bk.offsetWidth;bk.classList.add(PG.indexOf(n)>PG.indexOf(old)?'flip-next':'flip-prev')}};
    setPg('cc');
    box.querySelectorAll('.ob-ta,.of-in,[data-of][type=checkbox],[data-od]').forEach(t=>t.addEventListener('input',()=>{st.dirty=true;t.classList.remove('bad')}));
    box.querySelectorAll('.of-sel').forEach(sel=>sel.addEventListener('change',()=>{st.dirty=true;sel.nextElementSibling.innerHTML=cantSvg(sel.value)}));
    const stage=box.querySelector('.ceph-stage'),cv=stage.querySelector('canvas'),ctx=cv.getContext('2d'),lp=box.querySelector('.ceph-loupe'),lx=lp.getContext('2d');
    const msg=t=>{box.querySelector('.ceph-msg').textContent=t};
    const setMm=v=>{st.mm=+v;const i=box.querySelector('[data-rul]');if(i)i.value=st.mm}; // AI 讀到的比例尺距離
    const view={s:1,x:0,y:0};let dpr=1;
    const IW=()=>st.img.naturalWidth,IH=()=>st.img.naturalHeight;
    const toScr=([nx,ny])=>[view.x+nx*IW()*view.s,view.y+ny*IH()*view.s];
    const toImg=(sx,sy)=>[Math.max(0,Math.min(1,(sx-view.x)/view.s/IW())),Math.max(0,Math.min(1,(sy-view.y)/view.s/IH()))];
    const P=k=>{if(k==='OP'){const a=st.pts.U1T,b=st.pts.L1T;return a&&b?[(a[0]+b[0])/2,(a[1]+b[1])/2]:null}return st.pts[k]||null};
    function fit(){if(!st.img)return;const w=stage.clientWidth,h=stage.clientHeight;view.s=Math.min(w/IW(),h/IH());view.x=(w-IW()*view.s)/2;view.y=(h-IH()*view.s)/2;draw()}
    function resize(){dpr=window.devicePixelRatio||1;cv.width=stage.clientWidth*dpr;cv.height=stage.clientHeight*dpr;draw()}
    function draw(){
      ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#111';ctx.fillRect(0,0,cv.width,cv.height);
      box.querySelector('.ceph-empty').hidden=!!st.img;if(!st.img)return;
      ctx.filter=`brightness(${st.bright}%) contrast(${st.contrast}%)`;ctx.drawImage(st.img,view.x,view.y,IW()*view.s,IH()*view.s);ctx.filter='none';
      ctx.lineWidth=1.5;ctx.strokeStyle='rgba(80,220,210,.9)';
      for(const [a,b] of CEPH_LINES){const p=P(a),q=P(b);if(!p||!q)continue;const [x1,y1]=toScr(p),[x2,y2]=toScr(q);ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke()}
      if(st.hl){const {segs,x}=cephHlSegs(st.hl,P); // 點選的項目：紅線
        ctx.save();ctx.strokeStyle='#ff2d2d';ctx.lineWidth=3;ctx.lineCap='round';ctx.shadowColor='rgba(0,0,0,.7)';ctx.shadowBlur=3;
        for(const [a,b] of segs){const [x1,y1]=toScr(a),[x2,y2]=toScr(b);ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke()}
        ctx.restore()}
      ctx.font='bold 13px sans-serif';
      for(const [k] of CEPH_PTS){const v=st.pts[k];if(!v)continue;const [x,y]=toScr(v),on=k===st.sel;
        ctx.beginPath();ctx.arc(x,y,on?7:5,0,7);ctx.fillStyle=on?'#ffd54a':'#ff4d4f';ctx.fill();ctx.lineWidth=1.5;ctx.strokeStyle='#fff';ctx.stroke();
        ctx.fillStyle=on?'#ffd54a':'#fff';ctx.strokeStyle='rgba(0,0,0,.8)';ctx.lineWidth=3;ctx.strokeText(k,x+9,y-8);ctx.fillText(k,x+9,y-8)}
      if(st.hl){const v=cephCalc({w:IW(),h:IH(),pts:st.pts,mm:st.mm})[st.hl],n=CEPH_NORM.find(n=>n.k===st.hl); // 點選項目的名稱與角度：放在畫面左上角，不擋到點
        if(v!=null){const t=n.label+'  '+cephFmt(n,v);ctx.font='bold 16px sans-serif';const w=ctx.measureText(t).width;
          ctx.fillStyle='rgba(0,0,0,.75)';ctx.fillRect(8,8,w+20,30);ctx.strokeStyle='#ff2d2d';ctx.lineWidth=2;ctx.strokeRect(8,8,w+20,30);ctx.fillStyle='#ff6b6b';ctx.fillText(t,18,29)}}
    }
    function loupe(sx,sy){if(!st.img){lp.hidden=true;return}lp.hidden=false;
      lp.style.left=sx<stage.clientWidth/2?'auto':'8px';lp.style.right=sx<stage.clientWidth/2?'8px':'auto'; // 放在手指的另一邊
      const Z=3,r=75/(view.s*Z),[nx,ny]=toImg(sx,sy),cx=nx*IW(),cy=ny*IH();
      lx.fillStyle='#111';lx.fillRect(0,0,150,150);lx.filter=`brightness(${st.bright}%) contrast(${st.contrast}%)`;
      lx.drawImage(st.img,cx-r,cy-r,r*2,r*2,0,0,150,150);lx.filter='none';
      lx.strokeStyle='#ffd54a';lx.lineWidth=1;lx.beginPath();lx.moveTo(75,60);lx.lineTo(75,90);lx.moveTo(60,75);lx.lineTo(90,75);lx.stroke()}
    function renderSide(){
      const placed=CEPH_REQ.filter(([k])=>st.pts[k]).length;box.querySelector('.ceph-cnt').textContent=`${placed}/${CEPH_REQ.length}`;
      box.querySelector('.ceph-list').innerHTML=`<div class="hint">標記點 ${placed} / ${CEPH_REQ.length}${edit?'　點選清單中的點，再點圖上的位置；也可以直接拖曳圖上的點':''}</div>`+
        CEPH_PTS.map(([k,n,d,o])=>`<button class="cp ${o?'opt':''} ${k===st.sel?'on':''} ${st.pts[k]?'done':''}" data-k="${k}"><span class="dot"></span><b>${esc(n)}</b><small>${esc(d)}</small></button>`).join('');
      box.querySelector('.ceph-res').innerHTML=cephPolyHtml({w:st.img?IW():p.ceph?.w||1,h:st.img?IH():p.ceph?.h||1,pts:st.pts,mm:st.mm});
      if(st.hl)box.querySelector(`tr[data-hl="${st.hl}"]`)?.classList.add('sel');
    }
    // 右邊分成「點位標注」「數值分析」兩頁；點都標完的分析預設打開數值分析
    const setTab=t=>{box.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('on',b.dataset.tab===t));box.querySelectorAll('[data-pane]').forEach(x=>x.hidden=x.dataset.pane!==t)};
    setTab(CEPH_REQ.every(([k])=>st.pts[k])?'res':'pts');
    const nextSel=()=>{const n=CEPH_REQ.find(([k])=>!st.pts[k]);if(n)st.sel=n[0]};
    const setImg=(img,fresh)=>{st.img=img;st.fresh=fresh;fit();renderSide()};
    // 已有分析：載入存檔的縮小圖
    if(src){if(S.ceph?.img){try{setImg(await cephLoadImg(await DB.getFile(S.ceph.img)),true)}catch(e){}}msg(`已帶入 ${orthoDateOf(S).split('-').join('/')} 的矯正分析，請確認或修改後按「儲存」。`)}
    else if(p.ceph?.img){try{setImg(await cephLoadImg(await DB.getFile(p.ceph.img)),false);msg(edit?'目前顯示的是存檔的縮小圖；要在原圖上更精確標點，請重新上傳原圖（已標的點會保留）。':'')}catch(e){msg('存檔的影像讀取失敗')}}
    else msg(edit?'先上傳側顱 X 光，再按「🤖 AI 標點」讓 AI 先標，或直接自己點。':'');
    resize();fit();renderSide();
    const ro=new ResizeObserver(()=>{resize();if(st.img&&stage.clientWidth)fit()});ro.observe(stage); // 頁面切換到「矯正分析」或視窗大小改變時重新排好影像

    // 上傳原圖（標點用原圖，不存檔）
    box.querySelector('input[type=file]')?.addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
      if(!/^image\/(jpeg|png)$/.test(f.type)){alert('請選擇 JPEG 或 PNG 影像（DICOM 請先匯出成 JPEG）');return}
      const url=URL.createObjectURL(f);try{setImg(await cephLoadImg(url),true);st.dirty=true;msg(Object.keys(st.pts).length?'已換成新影像，原本的點保留在相同的相對位置，請確認或重新標點。':'按「🤖 AI 標點」讓 AI 先標，或在「📍 點位標注」選一個點，再點圖上位置。')}catch(err){alert(err.message)}});
    // 亮度、對比（只影響畫面，方便看清楚）
    box.querySelector('[data-rul]').addEventListener('input',e=>{st.mm=+e.target.value||0;st.dirty=true;renderSide()});
    box.querySelector('.ceph-adj').addEventListener('input',e=>{const k=e.target.dataset.adj;if(k){st[k]=+e.target.value;draw()}});

    // 滑鼠／觸控：點空白處＝把選取的點放到那裡；拖曳點＝移動；拖曳空白＝移動畫面；兩指＝縮放；滾輪＝縮放
    const ptrs=new Map();let drag=null,pinch=null;
    const pos=e=>{const r=cv.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]};
    const hit=(sx,sy)=>{let best=null,bd=14;for(const [k] of CEPH_PTS){const v=st.pts[k];if(!v)continue;const [x,y]=toScr(v),d=Math.hypot(x-sx,y-sy);if(d<bd){bd=d;best=k}}return best};
    const zoomAt=(f,sx,sy)=>{const ns=Math.max(0.05,Math.min(20,view.s*f));view.x=sx-(sx-view.x)*ns/view.s;view.y=sy-(sy-view.y)*ns/view.s;view.s=ns;draw()};
    cv.addEventListener('pointerdown',e=>{if(!st.img)return;try{cv.setPointerCapture(e.pointerId)}catch(_){}const [sx,sy]=pos(e);ptrs.set(e.pointerId,[sx,sy]);
      if(ptrs.size===2){const [a,b]=[...ptrs.values()];pinch={d:Math.hypot(a[0]-b[0],a[1]-b[1]),s:view.s,x:view.x,y:view.y,m:[(a[0]+b[0])/2,(a[1]+b[1])/2]};drag=null;lp.hidden=true;return}
      const k=edit?hit(sx,sy):null;
      // 按到已標的點：拖曳才移動那個點；沒拖曳就當成點一下（選取的點還沒標時，就把它標在這裡；上下門牙切緣靠很近時也能標）
      drag=k?{t:'pt',k,sx,sy,moved:false}:{t:'tap',sx,sy,vx:view.x,vy:view.y,moved:false}});
    cv.addEventListener('pointermove',e=>{if(!ptrs.has(e.pointerId))return;const [sx,sy]=pos(e);ptrs.set(e.pointerId,[sx,sy]);
      if(pinch&&ptrs.size===2){const [a,b]=[...ptrs.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1]),ns=Math.max(0.05,Math.min(20,pinch.s*d/pinch.d)),m=[(a[0]+b[0])/2,(a[1]+b[1])/2];
        view.x=m[0]-(pinch.m[0]-pinch.x)*ns/pinch.s;view.y=m[1]-(pinch.m[1]-pinch.y)*ns/pinch.s;view.s=ns;draw();return}
      if(!drag)return;
      if(drag.t==='pt'){if(!drag.moved&&Math.hypot(sx-drag.sx,sy-drag.sy)<=4)return;if(!drag.moved){drag.moved=true;st.sel=drag.k;renderSide()}st.pts[drag.k]=toImg(sx,sy);st.dirty=true;draw();loupe(sx,sy);return}
      if(!drag.moved&&Math.hypot(sx-drag.sx,sy-drag.sy)>6)drag.moved=true;
      if(drag.moved){view.x=drag.vx+sx-drag.sx;view.y=drag.vy+sy-drag.sy;draw()}});
    const up=e=>{if(!ptrs.has(e.pointerId))return;const [sx,sy]=pos(e);ptrs.delete(e.pointerId);
      if(pinch){if(ptrs.size<2)pinch=null;drag=null;return}
      const place=()=>{st.pts[st.sel]=toImg(sx,sy);st.dirty=true;nextSel();renderSide()};
      if(drag&&drag.t==='tap'&&!drag.moved&&edit&&st.sel)place();
      else if(drag&&drag.t==='pt'&&!drag.moved){if(st.sel&&!st.pts[st.sel])place();else{st.sel=drag.k;renderSide()}}
      else if(drag&&drag.t==='pt')renderSide();
      drag=null;lp.hidden=true;draw()};
    cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
    cv.addEventListener('wheel',e=>{if(!st.img)return;e.preventDefault();const [sx,sy]=pos(e);zoomAt(e.deltaY<0?1.15:1/1.15,sx,sy)},{passive:false});

    box.addEventListener('click',async e=>{
      const pb=e.target.closest('.ob-tabs [data-pg]');if(pb){setPg(pb.dataset.pg);return}
      const tb2=e.target.closest('.of-teeth');if(tb2){if(!edit)return;const cur=JSON.parse(tb2.dataset.v||'[]'),nw=tb2.dataset.nw==='1',only=tb2.dataset.only?tb2.dataset.only.split(','):null,r=await openTeeth(cur,[],[],[],only?{only}:nw?{exclude:['18','28','38','48']}:true);
        if(r){tb2.dataset.v=JSON.stringify(r.teeth);tb2.innerHTML=r.teeth.length?ofTeethChart(r.teeth,nw,only):'點選牙位 🦷';tb2.classList.toggle('empty',!r.teeth.length);st.dirty=true}return}
      const ch=e.target.closest('.of-chip');if(ch){if(!edit)return;const g=ch.parentElement,v=ch.dataset.v,on=!ch.classList.contains('on'); // 無／左／右：「無」和左右互斥；單選：同組只留一個
        if(g.dataset.type==='pick'||v==='無'||(on&&g.querySelector('[data-v="無"].on')))g.querySelectorAll('.of-chip').forEach(b=>b.classList.remove('on'));
        ch.classList.toggle('on',on);st.dirty=true;return}
      const tb=e.target.closest('[data-tab]');if(tb){setTab(tb.dataset.tab);return}
      const hr=e.target.closest('tr[data-hl]');if(hr){st.hl=st.hl===hr.dataset.hl?null:hr.dataset.hl;renderSide();draw();return} // 點項目：紅線標出；再點一次取消
      const cp=e.target.closest('.cp');if(cp){st.sel=cp.dataset.k;renderSide();draw();return}
      const c=e.target.closest('[data-c]')?.dataset.c;if(!c)return;
      if(c==='zin'||c==='zout'){zoomAt(c==='zin'?1.3:1/1.3,stage.clientWidth/2,stage.clientHeight/2);return}
      if(c==='fit'){fit();return}
      if(c==='inherit'){const b=e.target.closest('button'),old=b.textContent;b.disabled=true;b.textContent='搜尋中…';let list=[];try{list=await orthoHistory(p)}finally{b.disabled=false;b.textContent=old}
        if(!list.length){alert('找不到這位病人以前做過的矯正分析（依病歷號，或姓名＋生日搜尋）。');return}
        const sum=q=>[q.ceph?'側顱分析':'',(q.orthoF&&Object.keys(q.orthoF).length)||q.orthoCC?'主訴與特記事項':'',q.orthoPlan||q.orthoNote||(q.orthoF&&['brk','tempTeeth','ext','wisdom','tad','space','u1','l1'].some(k=>q.orthoF[k]))?'治療計畫':''].filter(Boolean).join('、');
        const pick=await modal(`<h3>⤵ 繼承以前的矯正分析</h3><p class="hint" style="margin:0 0 8px">選要繼承哪一天的分析，內容會帶入目前畫面，按「儲存」後才會存到這張單。</p>
          <div class="inh-list">${list.map((q,i)=>`<button type="button" class="inh-it" data-i="${i}"><b>${esc(orthoDateOf(q).split('-').join('/'))}</b><span>單號 ${esc(q.no||'')}</span><small>${esc(sum(q))}</small></button>`).join('')}</div>
          <div class="acts"><span class="sp"></span><button data-x="cancel">取消</button></div>`,
          (b2,cl)=>b2.addEventListener('click',ev=>{const it=ev.target.closest('.inh-it');if(it)cl(list[+it.dataset.i]);else if(ev.target.closest('[data-x]'))cl()}));
        if(!pick)return;
        if(!confirm(`要用 ${orthoDateOf(pick).split('-').join('/')} 的內容，取代目前畫面上的主訴與特記事項、側顱分析、治療計畫嗎？`))return;
        ro.disconnect();close();openCeph(p,pick);return}
      if(c==='print'){ // 列印目前畫面上的分析（含還沒儲存的修改）：描線圖＋角度表＋其他分析與治療計畫，一張 A4
        const tx=k=>box.querySelector(`.ob-ta[data-t="${k}"]`).value.trim(),q={...p,orthoDate:box.querySelector('[data-od]').value,orthoCC:tx('orthoCC'),orthoPlan:tx('orthoPlan'),orthoF:ofRead(box)};
        if(st.img){const s=cephShrink(st.img,1000,0.75);q.ceph={img:s.url,w:IW(),h:IH(),pts:st.pts,mm:st.mm,ai:st.ai,at:st.dirty||!p.ceph?nowLocal():p.ceph.at}}else q.ceph={img:''};
        if(!st.img&&!q.orthoCC&&!q.orthoPlan&&!Object.keys(q.orthoF).length){alert('還沒有內容可以列印');return}
        printWithInfo([],[],true,q,false,true);return}
      if(c==='cancel'){if(st.dirty&&!confirm('還沒儲存，確定要關閉嗎？'))return;ro.disconnect();close();return}
      if(c==='del'){if(!confirm('確定刪除這張單的側顱分析（影像與標記點）？主訴與治療計畫的文字會保留。'))return;
        const old=p.ceph?.img;if(old&&fs&&!isPhotoData(old))fs.doc('tpFiles/'+old).delete().catch(()=>{});
        delete p.ceph;touch();ro.disconnect();close();renderEditor();return}
      if(c==='ai'){
        if(!st.img){alert('請先上傳側顱 X 光');return}
        if(!fs||!firebase.auth().currentUser){alert('本機測試模式無法使用 AI 標點，請在正式網站使用。');return}
        if(Object.keys(st.pts).length&&!confirm('AI 標點會取代目前所有的點，確定嗎？'))return;
        const b=e.target.closest('button'),old=b.textContent;b.disabled=true;b.textContent='🤖 AI 標點中…';
        const call=async body=>{const r=await fetch('/api/ceph-landmarks',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await firebase.auth().currentUser.getIdToken()},body:JSON.stringify(body)});
          const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||('HTTP '+r.status));return j};
        try{
          // 第 1 階段：整張片子（長邊 1568 px，加座標格線）→ 大概位置
          msg('AI 標點（1/2）：先找出各點的大概位置，約 20～60 秒…');
          const W0=IW(),H0=IH(),k0=Math.min(1,1568/Math.max(W0,H0)),g0=cephGridImg(st.img,0,0,W0,H0,Math.round(W0*k0),Math.round(H0*k0));
          const j0=await call({mode:'coarse',image:g0.data,mediaType:'image/jpeg',width:g0.w,height:g0.h});
          const pts={...(j0.points||{})};
          if(j0.ruler){pts.R1=j0.ruler.R1;pts.R2=j0.ruler.R2;setMm(j0.ruler.mm)}else ['R1','R2'].forEach(k=>{if(st.pts[k])pts[k]=st.pts[k]}); // AI 找到比例尺就用 AI 的；沒找到保留原本手標的
          st.pts=pts;st.ai=true;st.dirty=true;nextSel();renderSide();draw();
          // 第 2 階段：從原圖把每個點附近放大裁切（加格線），分 4 批同時請 AI 精修
          msg('AI 標點（2/2）：放大每個點附近重新定位，約 20～60 秒…（第 1 階段的位置已先標上）');
          const side=Math.round(Math.max(W0,H0)*0.2),OUT=640,keys=CEPH_REQ.map(([k])=>k).filter(k=>pts[k]),crops=[];
          for(const k of keys){const cx=pts[k][0]*W0,cy=pts[k][1]*H0,sw=Math.min(side,W0),sh=Math.min(side,H0),
            x0=Math.max(0,Math.min(W0-sw,cx-sw/2)),y0=Math.max(0,Math.min(H0-sh,cy-sh/2)),sc=OUT/Math.max(sw,sh),g=cephGridImg(st.img,x0,y0,sw,sh,Math.round(sw*sc),Math.round(sh*sc));
            crops.push({key:k,image:g.data,mediaType:'image/jpeg',width:g.w,height:g.h,x0,y0,sc})}
          const batches=[0,1,2,3].map(n=>crops.filter((_,i)=>i%4===n)).filter(x=>x.length);let fixed=0;
          // 比例尺：把 R1～R2 那一段尺放大（同時送），重新定兩個刻度並數 mm
          let rul=null;
          if(j0.ruler){const a=[pts.R1[0]*W0,pts.R1[1]*H0],b=[pts.R2[0]*W0,pts.R2[1]*H0],d=Math.hypot(a[0]-b[0],a[1]-b[1]),m=Math.max(d*0.2,Math.max(W0,H0)*0.04);
            const x0=Math.max(0,Math.min(a[0],b[0])-m),y0=Math.max(0,Math.min(a[1],b[1])-m),x1=Math.min(W0,Math.max(a[0],b[0])+m),y1=Math.min(H0,Math.max(a[1],b[1])+m),
              sw=x1-x0,sh=y1-y0,sc=Math.min(3,1568/Math.max(sw,sh)),g=cephGridImg(st.img,x0,y0,sw,sh,Math.round(sw*sc),Math.round(sh*sc));
            rul={x0,y0,sc,width:g.w,height:g.h,p:call({mode:'ruler',image:g.data,mediaType:'image/jpeg',width:g.w,height:g.h})}}
          const rs=await Promise.allSettled(batches.map(bt=>call({mode:'refine',crops:bt.map(({key,image,mediaType,width,height})=>({key,image,mediaType,width,height}))})));
          let rulMsg=j0.ruler?`比例尺：AI 讀到兩點相隔 ${st.mm} mm（大概位置），請放大確認兩個刻度與距離。`:'AI 沒找到比例尺，要算 mm 項目請自己標比例尺兩點。';
          if(rul){try{const rr=(await rul.p).ruler;if(rr){const back=v=>[(rul.x0+v[0]*rul.width/rul.sc)/W0,(rul.y0+v[1]*rul.height/rul.sc)/H0];
            pts.R1=back(rr.R1);pts.R2=back(rr.R2);setMm(rr.mm);rulMsg=`比例尺：AI 讀到兩點相隔 ${rr.mm} mm，請放大確認兩個刻度與距離。`}}catch(e){}}
          rs.forEach((r,n)=>{if(r.status!=='fulfilled')return;for(const c of batches[n]){const v=r.value.points?.[c.key];if(!v)continue;
            pts[c.key]=[(c.x0+v[0]*c.width/c.sc)/W0,(c.y0+v[1]*c.height/c.sc)/H0];fixed++}}); // 裁切圖座標換回原圖
          st.pts=pts;nextSel();renderSide();draw();
          const miss=CEPH_REQ.filter(([k])=>!st.pts[k]).map(([,n])=>n),bad=rs.filter(r=>r.status!=='fulfilled').length;
          msg(`AI 已標好（${fixed} 個點經過放大精修${bad?`，${bad} 批精修失敗、保留大概位置`:''}），請逐一檢查每個點並拖曳修正，確認後再儲存。`+rulMsg+(miss.length?`AI 沒標到：${miss.join('、')}，請自己點。`:'')+(j0.note?`（AI 備註：${j0.note}）`:''))}
        catch(err){msg('');alert('AI 標點失敗：'+err.message)}
        finally{b.disabled=false;b.textContent=old}
        return}
      if(c==='save'){
        const tx=k=>box.querySelector(`.ob-ta[data-t="${k}"]`).value.trim();
        const od=box.querySelector('[data-od]');if(!od.value){alert('請先輸入分析日期（西元年月日）再儲存');od.classList.add('bad');od.focus();return}
        if(!p.orthoDate&&!confirm(`分析日期為 ${od.value.split('-').join('/')}，確定存為這一天嗎？`)){od.focus();return} // 第一次儲存：確認日期
        const saveText=()=>{p.orthoDate=od.value;p.orthoCC=tx('orthoCC');p.orthoPlan=tx('orthoPlan');p.orthoF=ofRead(box);delete p.orthoNote};
        if(!st.img){saveText();touch();ro.disconnect();close();renderEditor();return} // 還沒有側顱影像：只存文字
        const miss=CEPH_REQ.filter(([k])=>!st.pts[k]).map(([,n])=>n);
        if(miss.length&&!confirm(`還有 ${miss.length} 個點沒標（${miss.join('、')}），相關角度不會計算。確定儲存？`))return;
        const b=e.target.closest('button');b.disabled=true;b.textContent='儲存中…';
        try{let img=p.ceph?.img;
          if(st.fresh||!img){const s=cephShrink(st.img,1000,0.75); // 存檔：縮小圖（長邊 1000 px）
            const nid=await DB.putFile(s.url,p.id);if(img&&fs&&!isPhotoData(img))fs.doc('tpFiles/'+img).delete().catch(()=>{});img=nid}
          p.ceph={img,w:IW(),h:IH(),pts:st.pts,mm:st.mm,ai:st.ai,at:nowLocal(),by:me};saveText();touch();ro.disconnect();close();renderEditor()}
        catch(err){alert('儲存失敗：'+err.message);b.disabled=false;b.textContent='儲存'}
        return}
    });
  },true); // sticky：不會因為按到外面或 Esc 就關掉，避免標到一半不見
}

document.head.insertAdjacentHTML('beforeend',`<style>
.ceph-btn{border-color:#7a5cc7;color:#5b3fae;background:#f4f0fd}
.modal.ceph-modal{width:98vw;max-width:1500px;height:94vh;max-height:94vh;display:flex;flex-direction:column;padding:12px 14px}
.ceph-modal h3{margin:0 0 8px}
.ob-tabs{display:flex;align-items:flex-end;gap:2px;padding-left:14px;position:relative;z-index:2}
.ob-tabbar button{border-radius:10px 10px 0 0;border:1px solid #c9d3d7;border-bottom:0;padding:7px 18px 6px;background:var(--soft);color:var(--muted);font-weight:700;box-shadow:inset 0 -6px 8px -6px rgba(0,0,0,.12)}
.ob-tabbar button:hover{color:var(--accent)}
.ob-tabbar .ts{display:none}@media (max-width:520px){.ob-tabbar .tl{display:none}.ob-tabbar .ts{display:inline}} /* 手機：頁籤用短名稱 */
@media (max-width:600px){.of-row{flex-wrap:wrap!important;row-gap:2px}.of-row>span:first-child{min-width:100%!important}.of-row.of-chk>span:first-child{min-width:0!important}.of-row>.of-in,.of-row>.of-teeth{min-width:0}.tc-row i{width:14px!important;height:15px!important;line-height:15px!important;font-size:8.5px!important}.tc-row b{margin-left:3px!important;width:4px!important}} /* 手機：欄位名稱獨立一行 */
.ob-tabbar{display:flex;align-items:flex-end;gap:2px;flex-wrap:nowrap;min-width:0}.ob-tabbar button{white-space:nowrap}
@media (max-width:820px){.ob-tabs{flex-wrap:wrap;row-gap:6px}.ob-tabbar{order:1;flex:1 1 100%}.ob-inh{margin-left:0!important}.ob-date{margin-left:auto!important}
  .ob-tabbar button{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;padding:6px 10px 5px;font-size:13px}.ob-tabbar button.on{padding:8px 12px 7px;font-size:14px}} /* 窄螢幕：繼承、分析日期在上一行；三個頁籤固定一行不換行 */ /* 窄螢幕：繼承、分析日期放在頁籤上面一行 */
.ob-inh{margin-left:auto;align-self:center;margin-right:10px;border-color:var(--accent);color:var(--accent);font-weight:700}.ob-inh+.ob-date{margin-left:0}
.inh-list{display:flex;flex-direction:column;gap:6px;max-height:55vh;overflow:auto}.inh-it{display:grid;grid-template-columns:auto 1fr;gap:2px 14px;text-align:left;padding:8px 12px;border-radius:8px}
.inh-it b{font-size:16px;color:var(--accent)}.inh-it small{grid-column:1/-1;color:var(--muted)}.inh-it:hover{border-color:var(--accent);background:var(--accent-soft)}
.ob-date{margin-left:auto;align-self:center;display:flex;align-items:center;gap:6px;font-weight:700;color:#333;font-size:15px;padding-right:12px}.ob-date .req{color:var(--danger)}
.ob-date input{font:inherit;font-size:15px;padding:4px 8px;border:1px solid var(--line);border-radius:6px}.ob-date input.bad,.ob-date input:invalid{border-color:var(--danger);box-shadow:0 0 0 2px #fde2e2}
.ob-pr-date{font-size:14px;font-weight:600;color:#333;margin-left:10px}
.ob-tabbar button.on{background:var(--panel);color:var(--accent);margin-bottom:-1px;padding:10px 22px 8px;font-size:16px;border-top:3px solid var(--accent);box-shadow:0 -3px 8px rgba(0,0,0,.08)}
.ob-book{flex:1;min-height:0;display:flex;border:1px solid #c9d3d7;border-radius:12px 12px 12px 6px;padding:12px 14px 14px 20px;margin:0 10px 12px 0;transform-origin:left center;
  background:linear-gradient(315deg,var(--panel) 0 16px,#cdd7db 16px 17px,#e9eef0 17px 30px,transparent 30px),linear-gradient(90deg,rgba(15,124,128,.22) 0,rgba(15,124,128,.22) 4px,rgba(0,0,0,.09) 4px,rgba(0,0,0,0) 30px),var(--panel);
  box-shadow:6px 6px 0 -1px #fbfcfc,6px 6px 0 0 #c9d3d7,10px 10px 0 -1px #f2f5f6,10px 10px 0 0 #c9d3d7,0 10px 20px rgba(0,0,0,.12)}
.ob-book.flip-next{animation:optFlipNext .45s ease-out}.ob-book.flip-prev{animation:optFlipPrev .45s ease-out}
.ob-page{flex:1;min-width:0;min-height:0;display:flex}.ob-page[hidden]{display:none}
.ob-page.ceph{display:grid}
.ob-page.of{display:block;overflow-y:auto;overflow-x:hidden;padding-right:6px}.ob-page.of .ob-ta{display:block;min-height:5.6em}
.of-sec{margin:0 0 12px}.of-sec h4{margin:0 0 6px;font-size:15px;color:var(--accent);border-bottom:1.5px solid var(--accent);padding-bottom:2px;display:inline-block}
.of-grid{display:grid;grid-template-columns:1fr;gap:6px 24px}.of-grid.two{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
@media (max-width:700px){.of-grid.two{grid-template-columns:1fr}}
@media (min-width:1100px){.of-grid.col2{grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-auto-flow:column;grid-template-rows:repeat(4,auto)}} /* 畫面夠寬：特記事項排成左右兩排，左排由上往下、再接右排 */
.of-row{display:flex;align-items:center;gap:8px;min-height:36px;font-size:15px}.of-row>span:first-child{flex:none;font-weight:700;color:#333;min-width:10.5em}
.of-row.of-wide{align-items:flex-start}.of-row.of-wide textarea{flex:1;resize:vertical;font:inherit;font-size:15px;line-height:1.6;padding:6px 8px;border:1px solid var(--line);border-radius:6px}
.of-in{flex:1;min-width:0;font:inherit;font-size:15px;border:0;border-bottom:1.5px solid #b9c6ca;border-radius:0;padding:4px 2px;background:transparent}.of-in:focus{outline:none;border-bottom-color:var(--accent)}
.of-num{flex:0 0 6em;text-align:right}.of-mm{flex:0 0 4.5em;text-align:center}
.of-teeth{flex:0 0 auto;min-width:0;text-align:left;border:0;border-bottom:1.5px solid #b9c6ca;border-radius:0;background:transparent;padding:4px 2px;font:inherit;font-size:15px;font-weight:700;color:var(--ink,#222);cursor:pointer}
.of-teeth.empty{color:#9aa7ab;font-weight:400}.of-teeth:not(.empty){border-bottom:0}
.tchart{display:inline-flex;flex-direction:column;gap:1px;padding:3px 4px;border:1px solid #d6dee0;border-radius:6px;background:#fff;vertical-align:middle}
.tc-row{display:flex;gap:1px}.tc-row b{width:6px;border-left:1.5px dashed #9aa7ab;margin-left:5px}
.tc-row i{font-style:normal;font-size:10px;font-weight:700;width:19px;height:17px;line-height:17px;text-align:center;border-radius:3px;background:#f1f4f5;color:#a5b0b3}
.tc-row i.on{background:#0f7c80;color:#fff}.tc-mid{height:0;border-top:1.5px solid #9aa7ab;margin:1px 0}.tc-gap{height:4px}.tc-other{font-size:12px;color:#333}.of-teeth:hover{border-bottom-color:var(--accent)}.of-tooth-ic{font-size:18px}
.of-sel2{flex:0 0 auto;width:auto;min-width:7em;cursor:pointer;padding:4px 2px}.of-sel{flex:0 0 auto;width:auto;min-width:7em;cursor:pointer;padding:4px 2px}.of-cant-ic{display:inline-flex;border:1px solid #d6dee0;border-radius:6px;background:#fff;padding:2px}
.of-pr-cant{display:inline-flex!important;align-items:center;gap:4px}.of-pr-cant svg{width:56px;height:28px}
.of-chips{display:flex;gap:6px}.of-chip{min-width:44px;padding:5px 12px;border-radius:999px;border:1.5px solid #b9c6ca;background:#fff;color:#555;font-weight:700}.of-chip.on{background:var(--accent);border-color:var(--accent);color:#fff}
.of-chk{gap:6px}.of-chk input{width:20px;height:20px}.of-chk>span:first-child{min-width:0;font-weight:400}
.of-pr{margin:0 0 6px}.of-pr .of-pr-h{display:block;color:#0f7c80;margin-bottom:2px}.of-pr div{display:inline-block;margin-right:16px}.ob-page.ceph[hidden]{display:none}
.ob-ta{flex:1;width:100%;box-sizing:border-box;font:inherit;font-size:16px;line-height:1.75;padding:12px 14px;border:1px solid var(--line);border-radius:8px;resize:none;background:#fff;
  background-image:repeating-linear-gradient(transparent 0 calc(1.75em - 1px),#e8eef0 calc(1.75em - 1px) 1.75em);background-attachment:local;background-position:0 12px}.ceph-h{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.ceph-note-btn{font-size:13px;font-weight:700;border-color:var(--accent);color:var(--accent)}
.modal.ceph-note-modal{width:min(720px,96vw)}.ceph-note-ta{width:100%;box-sizing:border-box;font:inherit;font-size:15px;line-height:1.6;padding:10px;border:1px solid var(--line);border-radius:8px;resize:vertical}
.ceph-note-pr{text-align:left;border:1px solid #ccc;border-radius:6px;padding:6px 10px;font-size:12px}.ceph-note-pr div{white-space:pre-wrap;margin-top:2px}
.ceph{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,3fr) minmax(340px,2fr);gap:10px} /* X 光約 6 成、右邊約 4 成 */
.ceph-stage{position:relative;background:#111;border-radius:8px;overflow:hidden;min-height:0}
.ceph-stage>canvas:first-child{position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:crosshair}
.ceph-loupe{position:absolute;top:8px;width:150px;height:150px;border:2px solid #ffd54a;border-radius:50%;pointer-events:none;box-shadow:0 2px 10px rgba(0,0,0,.5)}
.ceph-empty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#bbb;padding:20px;text-align:center}
.ceph-zoom{position:absolute;right:8px;bottom:8px;display:flex;gap:4px}.ceph-zoom button{width:36px;height:36px;padding:0;font-size:18px;opacity:.85}
.ceph-side{overflow-y:auto;overflow-x:hidden;min-height:0;display:flex;flex-direction:column;gap:8px} /* 不要左右捲動 */
.ceph-tools{display:flex;gap:6px;flex-wrap:wrap}.ceph-tools label{cursor:pointer;display:inline-flex;align-items:center;border:1px solid var(--accent);border-radius:6px;background:var(--panel);color:var(--accent);font-weight:700;padding:3px 10px}.ceph-tools label:hover{background:var(--accent-soft)} /* 上傳按鈕（label）要有外框，跟其他按鈕一樣 */
.ceph-msg:empty{display:none}.ceph-msg{background:#fff8e1;border-radius:6px;padding:6px 8px;color:#6b5300}
.ceph-rul{display:flex;flex-wrap:wrap;align-items:center;gap:4px;font-size:13px;font-weight:600}.ceph-rul input{width:70px;padding:3px 6px}.ceph-rul .hint{font-weight:400;font-size:11.5px}
.ceph-list .cp.opt{border-style:dashed}.ceph-list .cp.opt .dot{border-color:#2196f3}.ceph-list .cp.opt.done .dot{background:#2196f3}
.ceph-adj{display:flex;gap:10px;font-size:12px;color:var(--muted)}.ceph-adj label{flex:1;display:flex;align-items:center;gap:4px}.ceph-adj input{flex:1;min-width:0;width:0;padding:0;margin:0}
.ceph-tabs{display:flex;border-bottom:2px solid var(--line,#ddd);gap:2px}.ceph-tabs button{flex:1;border:1px solid var(--line,#ddd);border-bottom:0;border-radius:8px 8px 0 0;background:var(--soft,#f3f5f6);color:var(--muted);font-weight:700;padding:7px 6px;margin-bottom:-2px}
.ceph-tabs button.on{background:var(--panel,#fff);color:var(--accent);border-color:var(--accent);border-bottom:2px solid var(--panel,#fff)}.ceph-cnt{font-weight:400;font-size:12px}
.ceph-pane{display:flex;flex-direction:column;gap:8px}.ceph-pane[hidden]{display:none}
.ceph-list{display:grid;grid-template-columns:1fr 1fr;gap:3px}.ceph-list>.hint{grid-column:1/-1} /* 標記點兩欄，一次看得到比較多 */
.ceph-list .cp{display:grid;grid-template-columns:12px minmax(0,1fr);column-gap:5px;text-align:left;padding:3px 6px;min-width:0;border-radius:6px;border:1px solid var(--line);background:var(--panel);font-size:13px}
.ceph-list .cp small{grid-column:2;color:var(--muted);font-size:10.5px;line-height:1.3}.ceph-list .cp b{font-size:12.5px}
.ceph-list .cp .dot{grid-row:1/3;align-self:center;width:10px;height:10px;border-radius:50%;border:2px solid #ff4d4f}
.ceph-list .cp.done .dot{background:#ff4d4f}.ceph-list .cp.on{border-color:#e0a800;background:#fffbe6;box-shadow:inset 0 0 0 1px #e0a800}.ceph-list .cp.on .dot{border-color:#e0a800}.ceph-list .cp.on.done .dot{background:#ffd54a}
.ceph-tbl{width:100%;border-collapse:collapse;font-size:13px}.ceph-side .ceph-tbl tr[data-hl]{cursor:pointer}.ceph-side .ceph-tbl tr[data-hl]:hover td{background:#fff5f5}.ceph-side .ceph-tbl tr.sel td{background:#ffe3e3}.ceph-side .ceph-tbl tr.sel td:first-child{box-shadow:inset 4px 0 0 #ff2d2d}.ceph-side .ceph-tbl{font-size:12px}.ceph-side .ceph-tbl td.num{font-size:16px;vertical-align:middle}.ceph-side .ceph-tbl td.num:nth-child(2){font-size:18px;font-weight:700}.ceph-side .ceph-tbl thead th.num{font-size:13px}.ceph-side .ceph-tbl td.fl{font-size:18px;vertical-align:middle} /* 數字加大，填滿數字欄的空白 */.ceph-side .ceph-tbl th,.ceph-side .ceph-tbl td{padding:3px 4px}
.ceph-tbl th,.ceph-tbl td{border-bottom:1px solid var(--line,#ddd);padding:4px 6px;text-align:left;vertical-align:top}
.ceph-tbl td small{display:block;color:#777;font-size:11px;font-weight:400}
.ceph-tbl .num{text-align:right;white-space:nowrap}.ceph-tbl thead th{white-space:nowrap}.ceph-tbl td.fl,.ceph-tbl thead th:last-child{width:1.4em;padding-left:2px}.ceph-tbl .fl{white-space:nowrap;font-weight:700}
.ceph-tbl tr.hi .fl,.ceph-tbl tr.hi td.num:nth-child(2){color:#c62828}.ceph-tbl tr.lo .fl,.ceph-tbl tr.lo td.num:nth-child(2){color:#1565c0}.ceph-tbl tr.ok .fl{color:#2e7d32}
@media (max-width:900px){.ceph{grid-template-columns:1fr;grid-template-rows:minmax(0,1.4fr) minmax(0,1fr)}}
.tip-ceph .ceph-pr{display:grid;grid-template-columns:1fr;gap:10px;margin-top:8px}
.ceph-pr-img{position:relative;background:#000;border-radius:4px;overflow:hidden}.ceph-pr-img img{display:block;width:100%}
.ceph-pr-img svg{position:absolute;inset:0;width:100%;height:100%}
.ceph-pr-img .l line{stroke:#3fd4c8;stroke-width:3}.ceph-pr-img .p circle{fill:#ff4d4f;stroke:#fff;stroke-width:2}
.ceph-pr-img .p text{fill:#fff;font:bold 26px sans-serif;paint-order:stroke;stroke:#000;stroke-width:5px}
.ceph-tbl tr.gh th{background:var(--soft,#f3f5f6);font-size:12px;padding:3px 6px}
.ceph-tbl tbody+tbody tr:first-child td{border-top:2px solid var(--line,#ccc)}
.ceph-pg{display:grid;grid-template-columns:1fr;gap:8px}
.ceph-tbl th.pg-h{text-align:center;font-weight:600;color:#555;position:relative;padding-bottom:17px!important;vertical-align:top}
.ceph-tbl th.pg-h .pg-t{position:absolute;bottom:2px;transform:translateX(-50%);font-size:10.5px;font-weight:600;color:#666;white-space:nowrap;line-height:1}.ceph-tbl td.pg{position:relative;width:32%;min-width:110px;padding:0!important;border-left:1px solid #999;border-right:1px solid #999;border-bottom-color:transparent}
.ceph-tbl tbody.poly+tbody td.pg,.ceph-tbl tbody:first-of-type td.pg{border-top:1px solid #555}.ceph-tbl tbody:not(.poly) td.pg{border:0}
.ceph-pseg{position:absolute;inset:0;width:100%;height:100%;display:block;overflow:visible}
.ceph-pseg .g1{stroke:#c8c8c8;stroke-width:.6}.ceph-pseg .g10{stroke:#888;stroke-width:.9}.ceph-pseg .mid{stroke:#000;stroke-width:2.4}
.ceph-pseg .env{fill:none;stroke:#333;stroke-width:1.1}.ceph-pseg .val{fill:none;stroke:#000;stroke-width:2.6;stroke-linejoin:round}.ceph-pg-fig .hint{font-size:11px;margin-bottom:2px}
.ceph-poly{width:100%;height:auto;display:block;background:#fff}.ceph-side .ceph-poly{max-width:240px;margin:0 auto}
.ceph-poly .fr{fill:none;stroke:#bbb}.ceph-poly .gd{stroke:#ddd;stroke-dasharray:2 3}.ceph-poly .mid{stroke:#000;stroke-width:2}
.ceph-poly .env{fill:none;stroke:#555;stroke-width:1}.ceph-poly .val{fill:none;stroke:#000;stroke-width:2.6;stroke-linejoin:round}
.tip-ceph .ceph-tbl{font-size:11px}.tip-ceph .ceph-tbl td,.tip-ceph .ceph-tbl th{padding:2px 5px}
.tip-ceph .ceph-pg{grid-template-columns:1fr}
.tip-ceph .ceph-pr{text-align:center}.tip-ceph .ceph-pr>.ceph-pg{text-align:left}
.ceph-pr-sec{text-align:left;border:1px solid #ccc;border-radius:6px;padding:6px 10px 8px}.tip-ceph .ceph-pr-sec>.of-pr-h,.ceph-pr-sec>.of-pr-h{color:#0f7c80;font-size:12px;margin-bottom:6px}
.tip-ceph .ceph-pr-row{display:grid;grid-template-columns:40% minmax(0,1fr);gap:12px;align-items:center;text-align:left} /* X 光上下置中，對齊右邊角度表 */
.tip-ceph .ceph-pr-row .ceph-pr-img img{width:100%!important;height:auto!important;max-width:none!important}
.tip-ceph .ceph-pr-img{display:inline-block;vertical-align:top;justify-self:center}.tip-ceph .ceph-pr-img img{width:auto;height:88mm;max-width:180mm;object-fit:contain}
</style>`);
