// 醫師（審核者）的通知：由 api/cron-daily 每 5 分鐘呼叫
// watchPending：新的待核准項目（指定給他審核的加班申請、他的耗材登記待確認）→ 約 5 分鐘內通知，同一筆只送一次
// morning：每天早上（config/main.pushDocAt，預設 09:00）提醒還沒處理的加班審核、耗材確認，以及隱適美尚未 submit／approve 的病患數；都沒有就不送
// 早上的提醒每個人各自記錄：送出成功（或這個人沒有登記任何裝置）才算完成；沒送成功的人 5 分鐘後再送，直到中午 12:00
// 每天的送出結果記在 pushLog（morning-result:日期），可用 /api/cron-daily?key=…&status=1 查看
// 通知內容不放病患姓名（手機鎖定畫面看得到）
import { once, sendTo, logRef } from "./push.js";

const DAYS = ["日", "一", "二", "三", "四", "五", "六"];
const md = s => { const [y, m, d] = String(s || "").split("-").map(Number); if (!y) return ""; const t = new Date(Date.UTC(y, m - 1, d)); return `${m}/${d}（${DAYS[t.getUTCDay()]}）`; };

export async function watchPending(db) {
  const since = Date.now() - 86400e3; // 只看一天內新增或修改的（第一次上線時不會把舊的全部送一遍）
  const [ot, cs, staffSnap] = await Promise.all([
    db.collection("punches").where("ot.status", "==", "pending").get(),
    db.collection("csItems").where("status", "==", "pending").get(),
    db.collection("staff").get(),
  ]);
  const staff = Object.fromEntries(staffSnap.docs.map(d => [d.id, d.data()]));
  const code = id => (staff[id] && (staff[id].code || staff[id].name)) || "";
  const per = {};
  const add = (sid, line) => (per[sid] = per[sid] || []).push(line);
  for (const d of ot.docs) {
    const p = d.data(), o = p.ot || {};
    if (!o.reviewer || p.void || (p.ts || 0) < since) continue;
    if (!(await once("otrev:" + d.id))) continue;
    add(o.reviewer, `加班審核：${code(p.staffId)} ${md(p.date)}${o.min ? " " + o.min + " 分鐘" : ""}`);
  }
  for (const d of cs.docs) {
    const x = d.data(), t = x.updatedAt || x.createdAt || 0;
    if (!x.doctorId || t < since) continue;
    if (!(await once("cs:" + d.id + ":" + t))) continue;
    add(x.doctorId, `耗材確認：${md(x.date)} ${x.item || ""}${x.spec ? " " + x.spec : ""}${x.qty ? " ×" + x.qty : ""}`);
  }
  let sent = 0;
  for (const [sid, lines] of Object.entries(per)) {
    const body = (lines.length > 4 ? lines.slice(0, 4).concat(`等 ${lines.length} 筆`) : lines).join("\n");
    sent += await sendTo([sid], { title: "新的待核准項目", body, url: "/", tag: "approve" });
  }
  return { items: Object.values(per).reduce((n, l) => n + l.length, 0), sent };
}

// 隱適美：和 index.html 的 invSt／invRounds／invPending 相同的判斷
const INV_ST = ["open", "closed", "cancel", "trad"];
const invSt = x => INV_ST.includes(x.st) ? x.st : (x.closed ? "closed" : "open");
const invRounds = x => { let m = Math.max(1, Number(x.nr) || 1); for (let n = m + 1; n <= 30; n++) if (["g", "s", "a", "p", "n"].some(p => x[p + n])) m = n; return m; };
const invPending = x => invSt(x) === "open" && [...Array(invRounds(x))].some((_, i) => { const n = i + 1; return x["g" + n] && (!x["s" + n] || !x["a" + n]); });

// today：正式排程時傳入日期（記錄、重送）；測試時不傳
export async function morning(db, onlySid, today) {
  const [ot, cs, inv] = await Promise.all([
    db.collection("punches").where("ot.status", "==", "pending").get(),
    db.collection("csItems").where("status", "==", "pending").get(),
    db.collection("invis").get(),
  ]);
  const c = {};
  const inc = (sid, k) => { if (!sid) return; c[sid] = c[sid] || { ot: 0, cs: 0, inv: 0 }; c[sid][k]++; };
  ot.docs.forEach(d => { const p = d.data(); if (!p.void) inc(p.ot && p.ot.reviewer, "ot"); });
  cs.docs.forEach(d => inc(d.data().doctorId, "cs"));
  inv.docs.forEach(d => { const x = d.data(); if (invPending(x)) inc(x.doc, "inv"); });
  let sent = 0, left = 0;
  const log = {};
  for (const [sid, n] of Object.entries(c)) {
    if (onlySid && sid !== onlySid) continue;
    const parts = [n.ot && `加班審核 ${n.ot} 筆`, n.cs && `耗材確認 ${n.cs} 筆`, n.inv && `隱適美尚未 submit／approve ${n.inv} 位`].filter(Boolean);
    if (!parts.length) continue;
    const done = today && logRef("morning:" + today + ":" + sid);
    if (done && (await done.get()).exists) continue;
    const info = {};
    const k = await sendTo([sid], { title: "今天的待處理提醒", body: "還沒處理：" + parts.join("、"), url: "/", tag: "morning" }, info);
    sent += k;
    log[sid] = { sent: k, subs: info.subs || 0, err: info.err || [], at: Date.now() };
    if (done && (k > 0 || !info.subs)) await done.set({ at: Date.now() }); else if (done) left++;
  }
  if (today && Object.keys(log).length) await logRef("morning-result:" + today).set({ key: "morning-result:" + today, ...log }, { merge: true });
  return { people: Object.keys(c).length, sent, left };
}
