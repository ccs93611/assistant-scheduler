// 連貫性自動調整：前一天晚上送「明天的班」之前，檢查明天晚班和午班是否連貫（由 api/cron-daily 呼叫）
// 連貫性優先順序：跟診 > 主櫃 > 副櫃 > 流動；健保不動。早班和午班之間有午休，不調整
// 只在晚班的助理之間互換主櫃、副櫃、跟診、流動，不增減人；請假、教育中、有教育配對的人和缺口留在原位
// 依序比較（前面的越重要）：
//   1. 跟診：午班也在的醫師，晚班盡量由午班跟他的同一位助理跟診
//   2. 主櫃：午班的主櫃晚班繼續主櫃；不然給午班也在的人（晚班才來的人不坐主櫃）
//   3. 副櫃：同上
//   4. 維持原本的位置（越少變動越好），再比坐櫃台的人當天上幾班（例如全天班的人優先坐主櫃）
// 不排進「不參與自動排班」名單裡的崗位（config/main.autoExclude）；比原本的安排更好才調整
const SHIFTS = [["day", "早班"], ["eve", "午班"], ["night", "晚班"]];
const POS = ["主櫃", "副櫃", "跟診", "流動", "健保"];
const FOLLOW = 2, FLO = 3;

export function planContinuity({ cells, dow, staff, onLeave, cfg }) {
  const isAsst = id => staff[id] && staff[id].role === "assistant";
  const code = id => (staff[id] && (staff[id].code || staff[id].name)) || "?";
  const excl = (pi, id) => !!(cfg.autoExclude && (cfg.autoExclude[pi] || []).includes(id));
  const training = id => (cfg.training || []).includes(id);
  const cellOf = sh => cells[`${dow}_${sh}`];
  const pairsOf = sh => (Array.isArray(cells[`L${dow}_${sh}`]) ? cells[`L${dow}_${sh}`] : []).filter(z => Array.isArray(z) && z.length === 2);
  const present = sh => { const c = cellOf(sh); return new Set(Array.isArray(c) ? c.flat().filter(id => isAsst(id) && !onLeave(id, sh)) : []); };
  const pres = Object.fromEntries(SHIFTS.map(([sh]) => [sh, present(sh)]));
  const nShifts = id => SHIFTS.filter(([sh]) => pres[sh].has(id)).length;
  const out = [];
  for (let i = 2; i < SHIFTS.length; i++) { // 只看午班 → 晚班（連續看診）
    const [sh, nm] = SHIFTS[i], prevSh = SHIFTS[i - 1][0], ck = `${dow}_${sh}`, c = cellOf(sh), pc = cellOf(prevSh);
    if (!Array.isArray(c) || !Array.isArray(pc) || !pres[prevSh].size) continue;
    const lk = pairsOf(sh), plk = pairsOf(prevSh);
    const teach = new Set((Array.isArray(cells["T" + ck]) ? cells["T" + ck] : []).flat());
    const mov = id => id !== "_gap" && isAsst(id) && !onLeave(id, sh) && !training(id) && !teach.has(id);
    const prevPos = id => pc.findIndex((p, pi) => pi !== 4 && Array.isArray(p) && p.includes(id));
    const prevDoc = d => (plk.find(z => z[1] === d && (pc[FOLLOW] || []).includes(z[0])) || [])[0] || null;
    const docInPrev = d => (pc[FOLLOW] || []).includes(d);
    // 晚班可以調整的位置：主櫃、副櫃、跟診（依配對的醫師）、流動
    const slots = [], M = [];
    [0, 1, FOLLOW, FLO].forEach(pi => (c[pi] || []).forEach((id, j) => {
      if (!mov(id)) return;
      M.push(id);
      slots.push({ pi, j, doc: pi === FOLLOW ? ((lk.find(z => z[0] === id) || [])[1] || null) : null, cur: id });
    }));
    const fixedSlots = slots.filter(s => s.pi !== FLO);
    if (!fixedSlots.length || M.length < 2) continue;
    const ok = (pi, id) => !excl(pi, id);
    const val = (s, id) => {
      let v = 0;
      if (s.pi === FOLLOW) { if (s.doc && docInPrev(s.doc) && prevDoc(s.doc) === id) v += 1e8; }
      else if (s.pi === 0) v += (prevPos(id) === 0 ? 1e6 : 0) + (prevPos(id) >= 0 ? 1e5 : 0) + nShifts(id) * 2;
      else if (s.pi === 1) v += (prevPos(id) === 1 ? 1e4 : 0) + (prevPos(id) >= 0 ? 1e3 : 0) + nShifts(id);
      else if (s.pi === FLO) v += prevPos(id) === FLO ? 1 : 0;
      return v + (s.cur === id ? 10 : 0); // 維持原位比流動連貫、上幾班重要（避免為了小事大搬風），但比主櫃、副櫃、跟診的連貫性不重要
    };
    const score = asg => slots.reduce((t, s, k) => t + val(s, asg[k]), 0);
    // 列出所有排法（流動之外的位置逐一選人，剩下的人都去流動）
    let best = null;
    const fi = slots.map((s, k) => k).filter(k => slots[k].pi !== FLO), li = slots.map((s, k) => k).filter(k => slots[k].pi === FLO);
    const asg = new Array(slots.length);
    const walk = (n, used) => {
      if (n === fi.length) {
        const rest = M.filter(id => !used.has(id));
        if (rest.some(id => !ok(FLO, id))) return;
        const keep = rest.filter(id => li.some(k => slots[k].cur === id)), add = rest.filter(id => !keep.includes(id));
        li.forEach(k => { asg[k] = keep.includes(slots[k].cur) ? slots[k].cur : add.shift(); });
        const sc = score(asg);
        if (!best || sc > best.sc) best = { sc, asg: asg.slice() };
        return;
      }
      const k = fi[n], s = slots[k];
      const prevSame = n > 0 && slots[fi[n - 1]].pi === s.pi && s.pi !== FOLLOW ? M.indexOf(asg[fi[n - 1]]) : -1; // 同一崗位（主櫃、副櫃）不分順序
      for (let j = prevSame + 1; j < M.length; j++) {
        const id = M[j];
        if (used.has(id) || !ok(s.pi, id)) continue;
        asg[k] = id; used.add(id); walk(n + 1, used); used.delete(id);
      }
    };
    walk(0, new Set());
    if (!best || best.sc <= score(slots.map(s => s.cur))) continue; // 原本就是最好的安排：不動
    const nc = c.map(p => (Array.isArray(p) ? p.slice() : p));
    slots.forEach((s, k) => { nc[s.pi][s.j] = best.asg[k]; });
    const nlk = lk.map(z => { const k = slots.findIndex(s => s.pi === FOLLOW && s.cur === z[0] && s.doc === z[1]); return k >= 0 ? [best.asg[k], z[1]] : z; });
    const label = s => (s.pi === FOLLOW && s.doc ? `跟診 ${code(s.doc)}` : POS[s.pi]);
    const slotOf = id => slots.find(s => s.cur === id), newSlotOf = id => slots[best.asg.indexOf(id)];
    const moves = M.map(id => ({ id, from: label(slotOf(id)), to: label(newSlotOf(id)) })).filter(m => m.from !== m.to);
    if (!moves.length) continue;
    out.push({ sh, nm, ck, cell: nc, pairs: nlk, moves });
    cells[ck] = nc; cells["L" + ck] = nlk;
  }
  return out;
}

export async function applyContinuity(db, wk, changes) {
  if (!changes.length) return;
  const c = {};
  changes.forEach(x => { c[x.ck] = JSON.stringify(x.cell); c["L" + x.ck] = JSON.stringify(x.pairs); });
  const ref = db.doc("weeks/" + wk), snap = await ref.get(), data = snap.exists ? snap.data() : {};
  const meta = { by: "system", name: "系統（連貫性自動調整）", at: Date.now() };
  if (data.cells) { // 舊格式：整份改寫成新格式
    const all = Object.fromEntries(Object.entries(data.cells).map(([k, v]) => [k, JSON.stringify(v)]));
    await ref.set(Object.assign({ c: Object.assign(all, c) }, meta));
  } else await ref.set(Object.assign({ c }, meta), { merge: true });
}
