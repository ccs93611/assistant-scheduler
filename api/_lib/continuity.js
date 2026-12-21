// 連貫性自動調整：前一天晚上送「明天的班」之前，檢查明天早班、午班、晚班是否連貫（由 api/cron-daily 呼叫）
// 連貫性優先順序：跟診 > 主櫃 > 副櫃 > 流動；健保不動
// 早、午、晚三班一起看：列出每一班所有可能的排法，找出「整天」最連貫的組合（例如全天班的人整天跟同一位醫師、另一位全天班的人整天坐主櫃）
// 只在同一班的助理之間互換主櫃、副櫃、跟診、流動，不增減人；請假、教育中、有教育配對的人和缺口留在原位
// 請假空出來的主櫃、副櫃，或跟診助理都請假的醫師，可以由同一班的人移過去補（同一崗位已開缺口的不補）
// 依序比較（前面的越重要）：
//   1. 跟診：相鄰兩班同一位醫師由同一位助理跟診
//   2. 主櫃：相鄰兩班同一人坐主櫃；不然給前後班也在的人（只上這一班的人不坐主櫃）
//   3. 副櫃：同上
//   4. 請假空出來的位置有人補：跟診 > 主櫃 > 副櫃（比連貫性次要，例如主櫃連貫比補副櫃重要）
//   5. 流動：相鄰兩班同一人流動
//   6. 維持原本的位置（越少變動越好），再比坐櫃台的人當天上幾班（例如全天班的人優先坐主櫃）
// 不排進「不參與自動排班」名單裡的崗位（config/main.autoExclude）；比原本的安排更好才調整
const SHIFTS = [["day", "早班"], ["eve", "午班"], ["night", "晚班"]];
const POS = ["主櫃", "副櫃", "跟診", "流動", "健保"];
const FOLLOW = 2, FLO = 3;
const W_SAME = [1e6, 1e4, 1e8, 1]; // 相鄰兩班同一個位置（跟診要同一位醫師）的分數：主櫃、副櫃、跟診、流動
const W_NEAR = [1e5, 1e3, 0, 0]; // 坐主櫃、副櫃的人相鄰那班也在
const W_FILL = [5e5, 5e3, 1e7, 0]; // 位置有人（請假空出來的位置有人補）：主櫃、副櫃、跟診（有醫師）、流動
const MAX_PAIRS = 2e7; // 相鄰兩班排法組合的上限，超過就只留每班分數較高的排法（避免計算太久）

export function planContinuity({ cells, dow, staff, onLeave, cfg }) {
  const isAsst = id => staff[id] && staff[id].role === "assistant";
  const code = id => (staff[id] && (staff[id].code || staff[id].name)) || "?";
  const excl = (pi, id) => !!(cfg.autoExclude && (cfg.autoExclude[pi] || []).includes(id));
  const training = id => (cfg.training || []).includes(id);
  const cellOf = sh => cells[`${dow}_${sh}`];
  const pairsOf = sh => (Array.isArray(cells[`L${dow}_${sh}`]) ? cells[`L${dow}_${sh}`] : []).filter(z => Array.isArray(z) && z.length === 2);
  // 在這一班（主櫃、副櫃、跟診、流動）且沒請假的助理
  const present = sh => { const c = cellOf(sh); return new Set(Array.isArray(c) ? c.slice(0, 4).flat().filter(id => isAsst(id) && !onLeave(id, sh)) : []); };
  const pres = Object.fromEntries(SHIFTS.map(([sh]) => [sh, present(sh)]));
  const nShifts = id => SHIFTS.filter(([sh]) => pres[sh].has(id)).length;

  // 當天所有人、醫師的編號，用來把每種排法編成「每個人的位置代碼」，方便比較相鄰兩班
  const people = [...new Set(SHIFTS.flatMap(([sh]) => (Array.isArray(cellOf(sh)) ? cellOf(sh).slice(0, 4).flat() : []).filter(isAsst)))];
  const pIdx = new Map(people.map((id, i) => [id, i]));
  const docs = [...new Set(SHIFTS.flatMap(([sh]) => (Array.isArray(cellOf(sh)) ? cellOf(sh)[FOLLOW] || [] : []).filter(id => !isAsst(id))))];
  const dIdx = new Map(docs.map((id, i) => [id, i]));
  const kindOf = v => (v >= 10 ? FOLLOW : v); // 代碼：0 主櫃、1 副櫃、3 流動、10+醫師編號 跟診、-1 不在

  const S = SHIFTS.map(([sh, nm], si) => {
    const ck = `${dow}_${sh}`, c = cellOf(sh);
    if (!Array.isArray(c) || !pres[sh].size) return null;
    const lk = pairsOf(sh);
    const teach = new Set((Array.isArray(cells["T" + ck]) ? cells["T" + ck] : []).flat());
    const mov = id => id !== "_gap" && isAsst(id) && !onLeave(id, sh) && !training(id) && !teach.has(id);
    const docOfA = id => { const z = lk.find(z => z[0] === id && (c[FOLLOW] || []).includes(z[1])); return z ? z[1] : null; };
    const slotCode = s => (s.pi === FOLLOW ? (s.doc ? 10 + dIdx.get(s.doc) : FOLLOW) : s.pi);
    // 可以調整的位置：主櫃、副櫃、跟診（依配對的醫師）；流動不分位置，沒排到其他位置的人都去流動
    const slots = [], M = [], orig = new Map(); // orig：每個人原本的位置代碼
    [0, 1, FOLLOW, FLO].forEach(pi => (c[pi] || []).forEach((id, j) => {
      if (!mov(id)) return;
      M.push(id);
      if (pi === FLO) { orig.set(id, FLO); return; }
      const s = { pi, j, doc: pi === FOLLOW ? docOfA(id) : null, cur: id };
      slots.push(s); orig.set(id, slotCode(s));
    }));
    // 請假空出來的位置（扣掉同一崗位已開的缺口）：主櫃、副櫃，以及跟診助理都請假的醫師
    const gapsIn = pi => (c[pi] || []).filter(id => id === "_gap").length;
    [0, 1].forEach(pi => {
      const n = (c[pi] || []).filter(id => isAsst(id) && onLeave(id, sh)).length - gapsIn(pi);
      for (let k = 0; k < n; k++) slots.push({ pi, vac: true, doc: null, cur: null });
    });
    {
      const fc = c[FOLLOW] || [];
      const vd = fc.filter(d => d !== "_gap" && !isAsst(d) && !onLeave(d, sh)).filter(d => {
        const as = lk.filter(z => z[1] === d && fc.includes(z[0])).map(z => z[0]);
        return as.length && as.every(a => onLeave(a, sh));
      }).slice(gapsIn(FOLLOW));
      vd.forEach(d => slots.push({ pi: FOLLOW, vac: true, doc: d, cur: null }));
    }
    slots.sort((a, b) => a.pi - b.pi); // 同一崗位的位置排在一起（列舉時不分順序）
    // 不能動的人（教育中、教育配對；請假的除外）也算進連貫性：他們的位置固定
    const base = new Array(people.length).fill(-1);
    [0, 1, FOLLOW, FLO].forEach(pi => (c[pi] || []).forEach(id => {
      if (!pIdx.has(id) || M.includes(id) || onLeave(id, sh)) return;
      base[pIdx.get(id)] = pi === FOLLOW ? (docOfA(id) ? 10 + dIdx.get(docOfA(id)) : FOLLOW) : pi;
    }));
    const ok = (pi, id) => !excl(pi, id);
    // 一種排法：asg[k] = 第 k 個位置的人（null＝空著），其他人去流動
    const make = asg => {
      const enc = base.slice();
      let own = 0;
      const put = (id, cd, pi) => {
        enc[pIdx.get(id)] = cd;
        if (orig.get(id) === cd) own += 10; // 維持原位
        if (pi === 0) own += nShifts(id) * 2; else if (pi === 1) own += nShifts(id);
        // 坐主櫃、副櫃的人相鄰的班（前或後）也在；只算一次，不會為了讓上更多班的人坐櫃台而多換人
        if ([SHIFTS[si - 1], SHIFTS[si + 1]].some(n => n && pres[n[0]].has(id))) own += W_NEAR[pi] || 0;
      };
      slots.forEach((s, k) => {
        const id = asg[k];
        if (id === null) return;
        own += s.pi === FOLLOW ? (s.doc ? W_FILL[FOLLOW] : 0) : W_FILL[s.pi]; // 位置有人
        put(id, slotCode(s), s.pi);
      });
      M.forEach(id => { if (!asg.includes(id)) put(id, FLO, FLO); });
      return { asg: asg.slice(), enc, own };
    };
    const curAsg = slots.map(s => s.cur);
    const opts = [make(curAsg)];
    if (slots.length && M.length) {
      // 列出所有排法（主櫃、副櫃、跟診逐一選人或空著，剩下的人都去流動）
      const asg = new Array(slots.length), NONE = M.length;
      const walk = (k, used) => {
        if (k === slots.length) {
          if (M.some(id => !used.has(id) && !ok(FLO, id))) return;
          if (asg.every((id, i) => id === curAsg[i])) return; // 原本的排法已經列進去了
          opts.push(make(asg));
          return;
        }
        const s = slots[k];
        // 同一崗位（主櫃、副櫃）的位置不分順序：依人員順序選，空著的排最後
        const ps = k > 0 && slots[k - 1].pi === s.pi && s.pi !== FOLLOW ? (asg[k - 1] === null ? NONE : M.indexOf(asg[k - 1])) : -1;
        for (let j = ps === NONE ? NONE : ps + 1; j <= NONE; j++) {
          if (j === NONE) { asg[k] = null; walk(k + 1, used); continue; }
          const id = M[j];
          if (used.has(id) || !ok(s.pi, id)) continue;
          asg[k] = id; used.add(id); walk(k + 1, used); used.delete(id);
        }
      };
      walk(0, new Set());
    }
    return { sh, nm, ck, c, lk, slots, M, orig, mov, opts };
  });

  // 相鄰兩班的連貫分數：同一個人在同一個位置（跟診要同一位醫師）
  const pair = (a, b) => {
    let v = 0;
    for (let p = 0; p < a.length; p++) { const x = a[p]; if (x >= 0 && x === b[p]) v += W_SAME[kindOf(x)]; }
    return v;
  };
  // 相鄰兩班排法太多時，每班只留自己分數和「對相鄰班原本排法」連貫分數較高的排法
  for (let i = 0; i < 2; i++) {
    const A = S[i], B = S[i + 1];
    if (!A || !B || A.opts.length * B.opts.length <= MAX_PAIRS) continue;
    const cap = Math.floor(Math.sqrt(MAX_PAIRS));
    [[A, B], [B, A]].forEach(([X, Y]) => {
      if (X.opts.length <= cap) return;
      const y0 = Y.opts[0].enc;
      X.opts = [X.opts[0], ...X.opts.slice(1).sort((p, q) => (q.own + pair(q.enc, y0)) - (p.own + pair(p.enc, y0))).slice(0, cap - 1)];
    });
  }
  // 早 → 午 → 晚 依序找最高分的組合（動態規劃；早班和晚班不相鄰）
  let prev = null; // 前一班每種排法的最佳累計分數
  S.forEach((X, i) => {
    if (!X) { prev = null; return; }
    const P = S[i - 1];
    X.best = X.opts.map(o => {
      if (!prev) return { sc: o.own, from: -1 };
      let sc = -Infinity, from = -1;
      P.opts.forEach((po, j) => { const v = prev[j].sc + pair(po.enc, o.enc); if (v > sc) { sc = v; from = j; } });
      return { sc: sc + o.own, from };
    });
    prev = X.best;
  });
  // 從最後一班往回找出每班選中的排法；原本的排法（每班第 0 種）同分時優先
  const pick = new Array(S.length).fill(0);
  let total = 0, curTotal = 0;
  for (let i = S.length - 1; i >= 0; i--) {
    const X = S[i];
    if (!X) continue;
    if (i === S.length - 1 || !S[i + 1] || pick[i + 1] === null) {
      let bi = 0; X.best.forEach((b, k) => { if (b.sc > X.best[bi].sc) bi = k; });
      pick[i] = bi; total += X.best[bi].sc;
    } else pick[i] = S[i + 1].best[pick[i + 1]].from;
  }
  S.forEach((X, i) => { if (X) curTotal += X.opts[0].own + (S[i - 1] ? pair(S[i - 1].opts[0].enc, X.opts[0].enc) : 0); });
  if (total <= curTotal) return []; // 原本就是最好的安排：不動

  const out = [];
  S.forEach((X, i) => {
    if (!X || !pick[i]) return;
    const { slots, M, c, lk, orig, mov } = X, asg = X.opts[pick[i]].asg;
    const flo = M.filter(id => !asg.includes(id));
    // 新的格子：不能動的人留在原處，可以動的人換成新排的人；請假空出來的位置加在後面
    const nc = c.map((p, pi) => {
      if (!Array.isArray(p) || pi > FLO) return Array.isArray(p) ? p.slice() : p;
      if (pi === FLO) return [...p.filter(id => !mov(id) || flo.includes(id)), ...flo.filter(id => !p.includes(id))];
      const res = [];
      p.forEach((id, j) => {
        if (!mov(id)) { res.push(id); return; }
        const k = slots.findIndex(s => !s.vac && s.pi === pi && s.j === j);
        if (asg[k] !== null) res.push(asg[k]);
      });
      slots.forEach((s, k) => { if (s.vac && s.pi === pi && asg[k] !== null) res.push(asg[k]); });
      return res;
    });
    const nlk = [...lk.filter(z => !M.includes(z[0])), ...slots.map((s, k) => (s.pi === FOLLOW && s.doc && asg[k] !== null ? [asg[k], s.doc] : null)).filter(Boolean)];
    const label = cd => (cd >= 10 ? `跟診 ${code(docs[cd - 10])}` : POS[cd]);
    const now = id => { const k = asg.indexOf(id); return k < 0 ? FLO : slots[k].pi === FOLLOW ? (slots[k].doc ? 10 + dIdx.get(slots[k].doc) : FOLLOW) : slots[k].pi; };
    const moves = M.map(id => ({ id, from: label(orig.get(id)), to: label(now(id)) })).filter(m => m.from !== m.to);
    if (!moves.length) return;
    out.push({ sh: X.sh, nm: X.nm, ck: X.ck, cell: nc, pairs: nlk, moves });
    cells[X.ck] = nc; cells["L" + X.ck] = nlk;
  });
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
