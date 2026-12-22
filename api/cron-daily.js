// 每天晚上提醒「明天的班別與工作」：由 cron-job.org 每 5 分鐘呼叫一次
//   https://shinyhi-dental.vercel.app/api/cron-daily?key=<CRON_SECRET>
// 到了排班系統設定的時間（config/main.pushDailyAt，預設 22:00，台灣時間）才送，一天只送一次；pushDailyOn === false 時不送
// 只提醒已經定案（有原始班表 baselines/{YYYY-MM}）的月份；工作安排只在已發布時列出
// 同時送「明天摘要」給管理人員：明天誰請假（後請、預請、醫師休假分開列）、哪幾診有缺口、還有幾件請假申請待審（明天有人請假才送；不管有沒有定案）
// 每次呼叫也檢查新的待核准項目（加班審核、耗材確認）並通知審核的醫師；每天早上（config/main.pushDocAt，預設 09:00）送待處理提醒（見 _lib/doctor.js）
// 送「明天的班」之前先依連貫性調整明天的崗位（見 _lib/continuity.js），有調整就通知被調整的人和管理人員
// 測試：&force=1&doc=1 立刻送早上的待處理提醒；&force=1 立刻送（不管時間、也不記錄今天已送），&sid=人員id 只送給那個人
import { setupError, init, fs, once, sendTo, managerSids, logRef } from "./_lib/push.js";
import { watchPending, morning } from "./_lib/doctor.js";
import { planContinuity, applyContinuity } from "./_lib/continuity.js";

const SHIFTS = [["day", "早班"], ["eve", "午班"], ["night", "晚班"]];
const POS = ["主櫃", "副櫃", "跟診", "流動", "健保"];
const FOLLOW = 2;
const DAYS = ["日", "一", "二", "三", "四", "五", "六"];
// 工作項目沒有另外存過（config/main.dutyTasks）時的預設名稱（要和 index.html 的 DUTY_DEFAULT 一致）
const DUTY_NAMES = { dt1: "打掃門口", dt2: "整理諮詢室跟模型", dt3: "倒垃圾", dt4: "擦大門玻璃", dt5: "集油棉和吸唾管清潔", dt6: "清石膏沉澱箱",
  dt7: "Call 牙統 P3 回診", dt8: "午晚診坐櫃台（值班）", dt9: "打掃廁所", dt10: "收集垃圾", dt11: "設備關機（燈、空調、空壓機、X光機、吸唾機、RO機）",
  dt12: "診療椅、電腦關機、管線消毒、放氣、拆膠膜", dt13: "掃地", dt15: "拖地", dt16: "擦拭（架子、桌面、玻璃）", dt14: "二樓整理（桌面、垃圾、微波爐）" };

const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
function decCells(data) { if (data.cells) return data.cells; const o = {}; Object.entries(data.c || {}).forEach(([k, v]) => { try { o[k] = JSON.parse(v); } catch (e) {} }); return o; }

export default async function handler(req, res) {
  const key = req.query.key || (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!process.env.CRON_SECRET || key !== process.env.CRON_SECRET) return res.status(401).json({ error: "金鑰不正確" });
  const miss = setupError();
  if (miss) return res.status(500).json({ error: miss });
  init();
  const db = fs();
  const force = req.query.force === "1";
  // 台灣時間（UTC+8）
  const now = new Date(Date.now() + 8 * 3600e3), today = ymd(now), hm = `${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}`;
  const cfgSnap = await db.doc("config/main").get(), cfg = cfgSnap.exists ? cfgSnap.data() : {};
  const at = /^\d{2}:\d{2}$/.test(cfg.pushDailyAt || "") ? cfg.pushDailyAt : "22:00";
  const docAt = /^\d{2}:\d{2}$/.test(cfg.pushDocAt || "") ? cfg.pushDocAt : "09:00";
  const ex = {};
  // 醫師：新的待核准項目（每次都檢查）、早上的待處理提醒（一天一次）
  if (!force) { try { ex.watch = await watchPending(db); } catch (e) { console.warn("watch", e); ex.watch = String(e.message || e); } }
  if (force && req.query.doc === "1") return res.json({ morning: await morning(db, req.query.sid) });
  if (req.query.status === "1") { const s = await logRef("morning-result:" + (req.query.date || today)).get(); return res.json({ morning: s.exists ? s.data() : null }); }
  // 早上的提醒：到時間後每次都檢查，沒送成功的人下一次再送，直到中午 12:00；全部完成就不再檢查
  if (!force && cfg.pushDocOn !== false && hm >= docAt && hm < "12:00" && !(await logRef("morning:" + today).get()).exists) {
    try { ex.morning = await morning(db, null, today); if (!ex.morning.left) await logRef("morning:" + today).set({ key: "morning:" + today, at: Date.now() }); }
    catch (e) { console.warn("morning", e); ex.morning = String(e.message || e); }
  }
  if (!force) {
    if (cfg.pushDailyOn === false) return res.json({ skip: "已關閉每日提醒", ...ex });
    if (hm < at) return res.json({ skip: `還沒到 ${at}（現在 ${hm}）`, ...ex });
    if (!(await once("daily:" + today))) return res.json({ skip: "今天已經送過", ...ex });
  }
  const t = new Date(now.getTime() + 86400e3), date = ymd(t), ym = date.slice(0, 7), dd = t.getUTCDate();
  const dow = (t.getUTCDay() + 6) % 7, mon = new Date(t.getTime() - dow * 86400e3), wk = ymd(mon);
  const label = `明天 ${t.getUTCMonth() + 1}/${dd}（${DAYS[t.getUTCDay()]}）`;
  const [base, wkSnap, staffSnap, lvSnap, dutySnap, subSnap, pendLv, pendFc, mgrs] = await Promise.all([
    db.doc("baselines/" + ym).get(), db.doc("weeks/" + wk).get(), db.collection("staff").get(),
    db.collection("leaves").where("date", "==", date).get(), db.doc("duty/" + ym).get(), db.collection("pushSubs").get(),
    db.collection("leaves").where("status", "==", "pending").get(), db.collection("familyCare").where("status", "==", "pending").get(), managerSids(),
  ]);
  const cells = wkSnap.exists ? decCells(wkSnap.data()) : {};
  const staff = Object.fromEntries(staffSnap.docs.map(d => [d.id, d.data()]));
  const code = id => (staff[id] && (staff[id].code || staff[id].name)) || "?";
  // 管理人員的明天摘要
  // 請假是否算數：定案後，助理預請（排休等）的假不算——預請只是定案前不排這個人，定案後仍排在班表上就是決定來上班；後請、醫師的假照算
  const inCells = (id, sh) => { const c = cells[`${dow}_${sh}`]; return Array.isArray(c) && c.some(p => Array.isArray(p) && p.includes(id)); };
  const lvCounts = (l, sh) => l.status !== "pending" && l.status !== "rejected" && (l.shifts || []).includes(sh)
    && !(base.exists && l.when !== "after" && staff[l.staffId] && staff[l.staffId].role === "assistant" && inCells(l.staffId, sh));
  let digest = 0;
  {
    // 請假分成三組列出：助理預請、助理後請、醫師休假（同一人同一組的多筆合併）
    const lv = { before: {}, after: {}, doc: {} };
    lvSnap.docs.forEach(d => {
      const l = d.data(); if (l.status === "pending" || l.status === "rejected" || !l.staffId) return;
      const g = staff[l.staffId] && staff[l.staffId].role === "doctor" ? lv.doc : l.when === "after" ? lv.after : lv.before;
      const x = g[l.staffId] || (g[l.staffId] = { sh: new Set(), type: l.type || "" }); (l.shifts || []).forEach(s => x.sh.add(s));
    });
    const lvTxt = g => Object.entries(g).map(([id, x]) => `${code(id)} ${x.sh.size >= 3 ? "全天" : SHIFTS.filter(([s]) => x.sh.has(s)).map(([, n]) => n[0]).join("")}${x.type ? "（" + x.type + "）" : ""}`).join("、");
    const lvLines = [["後請", lv.after], ["預請", lv.before], ["醫師休假", lv.doc]].filter(([, g]) => Object.keys(g).length).map(([t, g]) => `${t}：${lvTxt(g)}`);
    const gaps = [];
    SHIFTS.forEach(([sh, nm]) => { const c = cells[`${dow}_${sh}`]; if (Array.isArray(c)) c.forEach((p, pi) => { const n = Array.isArray(p) ? p.filter(x => x === "_gap").length : 0; if (n) gaps.push(`${nm} ${POS[pi] || ""}${n > 1 ? " ×" + n : ""}`); }); });
    const pend = pendLv.size + pendFc.size;
    const body = [pend ? `待審核的請假申請：${pend} 件` : "", ...lvLines, gaps.length ? "缺口：" + gaps.join("、") : ""].filter(Boolean).join("\n");
    const to = req.query.sid ? mgrs.filter(s => s === req.query.sid) : mgrs;
    if (to.length && lvLines.length) digest = await sendTo(to, { title: `${label}摘要`, body, url: "/", tag: "digest" });
  }
  if (!base.exists) return res.json({ skip: `${ym} 還沒定案`, digest, ...ex });
  const onLeave = (id, sh) => lvSnap.docs.some(d => { const l = d.data(); return l.staffId === id && lvCounts(l, sh); });
  // 連貫性自動調整（見 _lib/continuity.js）：先調整明天的崗位，再用調整後的班表送提醒；測試（force=1）時要加 &cont=1 才會真的改
  if (!force || req.query.cont === "1") {
    try {
      const ch = planContinuity({ cells, dow, staff, onLeave, cfg });
      if (ch.length) {
        await applyContinuity(db, wk, ch);
        const moved = {};
        ch.forEach(x => x.moves.forEach(m => (moved[m.id] = moved[m.id] || []).push(`${x.nm}改為${m.to}（原本${m.from}）`)));
        for (const [id, L] of Object.entries(moved)) await sendTo([id], { title: `${label}崗位調整`, body: L.join("、") + "（依連貫性自動調整）", url: "/", tag: "adjust" });
        const sum = ch.map(x => `${x.nm}：` + x.moves.map(m => `${code(m.id)} ${m.from}→${m.to}`).join("、")).join("\n");
        await sendTo(mgrs, { title: `${label}班表已依連貫性調整`, body: sum, url: "/", tag: "adjust" });
        ex.continuity = ch.map(x => ({ sh: x.sh, moves: x.moves }));
      }
    } catch (e) { console.warn("continuity", e); ex.continuity = String(e.message || e); }
  }
  const du =dutySnap.exists ? dutySnap.data() : {}, duPub = !!du.a && du.pub !== false;
  const names = Object.assign({}, DUTY_NAMES, Object.fromEntries((Array.isArray(cfg.dutyTasks) ? cfg.dutyTasks : []).map(x => [x.id, x.name])));
  if ((cfg.dutyOrderV || 0) < 4 && names.dt14 === "二樓整理") names.dt14 = DUTY_NAMES.dt14; // 改名前存下的項目（和 index.html 的 dutyTasks 相同）
  const order = (Array.isArray(cfg.dutyTasks) ? cfg.dutyTasks.map(x => x.id) : Object.keys(DUTY_NAMES));
  const dutyOf = id => {
    if (!duPub) return [];
    const a = Object.assign({}, du.a || {});
    Object.entries(du.s || {}).forEach(([k, x]) => { if (x && Array.isArray(x.v)) a[k] = x.v; });
    return order.filter(tid => (a[tid + "|" + dd] || []).includes(id)).map(tid => names[tid] || tid);
  };
  let sids = [...new Set(subSnap.docs.map(d => d.data().sid).filter(Boolean))];
  if (req.query.sid) sids = sids.filter(s => s === req.query.sid);
  let sent = 0;
  for (const id of sids) {
    const st = staff[id];
    if (!st || st.active === false) continue;
    const parts = [];
    SHIFTS.forEach(([sh, nm]) => {
      const c = cells[`${dow}_${sh}`];
      if (!Array.isArray(c)) return;
      const pi = c.findIndex(p => Array.isArray(p) && p.includes(id));
      if (pi < 0) return;
      if (onLeave(id, sh)) { parts.push(`${nm}（請假）`); return; }
      let pos = POS[pi] || "";
      if (pi === FOLLOW) {
        if (st.role === "doctor") pos = "看診";
        else { const lk = (cells["L" + `${dow}_${sh}`] || []).find(z => z[0] === id); pos = lk ? `跟診 ${code(lk[1])}` : "跟診"; }
      }
      parts.push(`${nm} ${pos}`);
    });
    const duty = dutyOf(id);
    if (!parts.length && !duty.length) continue;
    const body = [parts.length ? parts.join("、") : "沒有排班", duty.length ? "工作：" + duty.join("、") : ""].filter(Boolean).join("\n");
    sent += await sendTo([id], { title: `${label}的班`, body, url: "/", tag: "daily" });
  }
  res.json({ date, people: sids.length, sent, digest, ...ex });
}
