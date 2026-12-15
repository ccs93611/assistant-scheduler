// 治療計劃單 ↔ 耗材登記 聯動（目前只有植體：Hiossen、Straumann BLC、Straumann BLX）
// 填完其中一邊（治療紀錄按「儲存」／耗材登記送出）後，對照另一邊同病歷號、同日期、同牙位、同品牌的植體有沒有填；
// 沒有的話詢問是否帶入，選「帶入」就開啟另一邊的頁面並預填好，讓填寫的人確認後再存。
// 預填的內容放在 localStorage（同網域兩個頁面都讀得到），網址只帶 link=1，不把病患資料放在網址上。
window.CsLink=(()=>{
  const BRANDS={'美國Hiossen植體':'植體(Hiossen)','瑞士Straumann BLC植體':'植體(Straumann BLC)','瑞士Straumann BLX植體':'植體(Straumann BLX)'};
  const tpBase=n=>String(n||'').replace(/-(前牙|後牙)$/,'');
  const tpToCs=n=>BRANDS[tpBase(n)]||'';                               // 治療計劃單項目名稱 → 耗材種類
  const csToTp=it=>Object.keys(BRANDS).find(k=>BRANDS[k]===it)||'';     // 耗材種類 → 治療計劃單項目（不含前牙／後牙）
  const CS_ITEMS=Object.values(BRANDS);
  // 牙位：FDI 兩碼；同一排可以寫範圍（例如 34-36）
  const ARCH=[['18','17','16','15','14','13','12','11','21','22','23','24','25','26','27','28'],['48','47','46','45','44','43','42','41','31','32','33','34','35','36','37','38'],
    ['55','54','53','52','51','61','62','63','64','65'],['85','84','83','82','81','71','72','73','74','75']];
  const isTooth=t=>ARCH.some(r=>r.includes(t));
  function teeth(v){
    if(Array.isArray(v))return v.filter(isTooth);
    const s=String(v||'').replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248)),out=[];
    const add=t=>{if(isTooth(t)&&!out.includes(t))out.push(t)};
    const rest=s.replace(/(\d{2})\s*[-~～－–]\s*(\d{2})/g,(m,a,b)=>{const r=ARCH.find(r=>r.includes(a)&&r.includes(b));
      if(r){const i=r.indexOf(a),j=r.indexOf(b);r.slice(Math.min(i,j),Math.max(i,j)+1).forEach(add)}else{add(a);add(b)}return ' '});
    (rest.match(/\d{2}/g)||[]).forEach(add);
    return out;
  }
  const isFront=t=>/^[1-8][1-3]$/.test(t);
  const spec=(d,l)=>`∅${d} × ${l} mm`;                                 // 與耗材登記的規格文字相同
  const parseSpec=s=>{const m=/^∅(\S+) × (\S+) mm$/.exec(s||'');return m?{dia:m[1],len:m[2]}:null};
  const fmtD=d=>(d||'').replace(/-/g,'/');
  // 病歷號比對：忽略大小寫、空白與符號（全形、半形都算），例如「A-001」「a 001」「Ａ００１」都算同一個
  const key=v=>String(v??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const keys=v=>[...new Set([key(v),String(v??'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')])].filter(Boolean); // 查詢用：也涵蓋治療計劃單舊的 chartK 算法（沒有 NFKC）
  // 交接資料
  const KEY='xinhai_link_prefill';
  function put(to,data){try{localStorage.setItem(KEY,JSON.stringify({to,at:Date.now(),data}))}catch(e){}}
  function take(to){
    if(!/[?&]link=1(&|$)/.test(location.search))return null;
    try{history.replaceState(null,'',location.pathname+location.search.replace(/([?&])link=1(&|$)/,(m,a,b)=>b?a:'').replace(/\?$/,'')+location.hash)}catch(e){}
    let v=null;try{v=JSON.parse(localStorage.getItem(KEY)||'null')}catch(e){}
    if(!v||v.to!==to||Date.now()-v.at>15*60e3)return null;
    try{localStorage.removeItem(KEY)}catch(e){}
    return v.data;
  }
  // 開啟另一邊的頁面：一般瀏覽器開新分頁；App 裡（或新分頁被擋）就在同一個畫面切過去
  function open(page){
    const q=location.search.replace(/([?&])link=1(&|$)/,(m,a,b)=>b?a:'').replace(/[?&]personal=1/,'').replace(/^\?&/,'?');
    const u=page+(q&&q!=='?'?q+'&':'?')+'link=1';
    if(window.ReactNativeWebView){location.href=u;return}
    const w=window.open(u,'_blank');if(!w)location.href=u;
  }
  // 自帶樣式的小視窗（兩個頁面共用，外觀一致）
  function css(){
    if(document.getElementById('csl-css'))return;
    const s=document.createElement('style');s.id='csl-css';
    s.textContent=`.csl-bg{position:fixed;inset:0;background:rgba(20,30,40,.45);z-index:9000;display:flex;align-items:center;justify-content:center;padding:16px}
.csl-box{background:#fff;color:#1d2a30;border-radius:12px;max-width:460px;width:100%;padding:20px 22px;box-shadow:0 12px 40px rgba(0,0,0,.25);font-size:15px;line-height:1.6}
.csl-box h3{margin:0 0 10px;font-size:18px}.csl-box ul{margin:8px 0;padding-left:20px}.csl-box li{margin:3px 0}.csl-box .csl-sub{color:#5b6b73;font-size:13px}
.csl-acts{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
.csl-acts button{font:inherit;padding:8px 16px;border-radius:8px;border:1px solid #c5d0d6;background:#fff;cursor:pointer}
.csl-acts .csl-yes{background:#1f7a8c;border-color:#1f7a8c;color:#fff;font-weight:700}
.csl-bar{position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:8000;background:#fff7e0;border:2px solid #e0a800;color:#5a4300;border-radius:10px;padding:10px 14px;max-width:min(640px,calc(100% - 24px));box-shadow:0 6px 18px rgba(0,0,0,.15);display:flex;gap:12px;align-items:center;font-size:15px;font-weight:600}
.csl-bar button{font:inherit;font-weight:400;border:1px solid #d9b34a;background:#fff;border-radius:6px;padding:3px 10px;cursor:pointer;flex:none}`;
    document.head.appendChild(s);
  }
  // ask：yes 為 null 時只顯示「知道了」；onYes 在按下按鈕時同步執行（開新分頁需要使用者點擊）
  function ask({title,html,yes='帶入',no='不用',onYes}){
    css();const bg=document.createElement('div');bg.className='csl-bg';
    bg.innerHTML=`<div class="csl-box" role="dialog" aria-modal="true"><h3></h3><div class="csl-msg">${html}</div><div class="csl-acts">${yes?`<button type="button" class="csl-no">${no}</button><button type="button" class="csl-yes">${yes}</button>`:'<button type="button" class="csl-no csl-yes">知道了</button>'}</div></div>`;
    bg.querySelector('h3').textContent=title;
    document.body.appendChild(bg);
    bg.addEventListener('click',e=>{
      if(e.target.closest('.csl-yes')&&yes){bg.remove();onYes&&onYes();return}
      if(e.target===bg||e.target.closest('.csl-no'))bg.remove();
    });
    setTimeout(()=>bg.querySelector('.csl-yes')?.focus(),0);
  }
  function banner(text){
    css();document.querySelector('.csl-bar')?.remove();
    const b=document.createElement('div');b.className='csl-bar';b.innerHTML='<span></span><button type="button">知道了</button>';
    b.querySelector('span').textContent=text;b.querySelector('button').onclick=()=>b.remove();document.body.appendChild(b);
  }
  return {key,keys,BRANDS,CS_ITEMS,tpBase,tpToCs,csToTp,teeth,isFront,spec,parseSpec,fmtD,put,take,open,ask,banner};
})();
