// 每天晚上提醒「明天的班別與工作」：由 cron-job.org 每 5 分鐘呼叫一次
//   https://shinyhi-dental.vercel.app/api/cron-daily?key=<CRON_SECRET>
// 到了排班系統設定的時間（config/main.pushDailyAt，預設 22:00，台灣時間）才送，一天只送一次；pushDailyOn === false 時不送
// 只提醒已經定案（有原始班表 baselines/{YYYY-MM}）的月份；工作安排只在已發布時列出
// 測試：加上 &force=1 立刻送（不管時間、也不記錄今天已送），&sid=人員id 只送給那個人
import { setupError, init, fs, once, sendTo, cleanup } from "./_lib/push.js";

const SHIFTS = [["day", "早班"], ["eve", "午班"], ["night", "晚班"]];
const POS = ["主櫃", "副櫃", "跟診", "流動", "健保"];
const FOLLOW = 2;
const DAYS = ["日", "一", "二", "三", "四", "五", "六"];
// 工作項目沒有另外存過（config/main.dutyTasks）時的預設名稱（要和 index.html 的 DUTY_DEFAULT 一致）
const DUTY_NAMES = { dt1: "打掃門口", dt2: "整理諮詢室跟模型", dt3: "倒垃圾", dt4: "擦大門玻璃", dt5: "集油棉和吸唾管清潔", dt6: "清石膏沉澱箱",
  dt7: "Call 牙統 P3 回診", dt8: "午晚診坐櫃台（值班）", dt9: "打掃廁所", dt10: "收集垃圾", dt11: "設備關機（燈、空調、空壓機、X光機、吸唾機、RO機）",
  dt12: "診療椅、電腦關機、管線消毒、放氣、拆膠膜", dt13: "掃地", dt15: "拖地", dt16: "擦拭（架子、桌面、玻璃）", dt14: "二樓整理" };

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
  if (!force) {
    if (cfg.pushDailyOn === false) return res.json({ skip: "已關閉每日提醒" });
    if (hm < at) return res.json({ skip: `還沒到 ${at}（現在 ${hm}）` });
    if (!(await once("daily:" + today))) return res.json({ skip: "今天已經送過" });
    await cleanup().catch(e => console.warn("cleanup", e)); // 一天一次：清掉 60 天前的通知紀錄
  }
  const t = new Date(now.getTime() + 86400e3), date = ymd(t), ym = date.slice(0, 7), dd = t.getUTCDate();
  const dow = (t.getUTCDay() + 6) % 7, mon = new Date(t.getTime() - dow * 86400e3), wk = ymd(mon);
  const label = `明天 ${t.getUTCMonth() + 1}/${dd}（${DAYS[t.getUTCDay()]}）`;
  const [base, wkSnap, staffSnap, lvSnap, dutySnap, subSnap] = await Promise.all([
    db.doc("baselines/" + ym).get(), db.doc("weeks/" + wk).get(), db.collection("staff").get(),
    db.collection("leaves").where("date", "==", date).get(), db.doc("duty/" + ym).get(), db.collection("pushSubs").get(),
  ]);
  if (!base.exists) return res.json({ skip: `${ym} 還沒定案` });
  const cells = wkSnap.exists ? decCells(wkSnap.data()) : {};
  const staff = Object.fromEntries(staffSnap.docs.map(d => [d.id, d.data()]));
  const code = id => (staff[id] && (staff[id].code || staff[id].name)) || "?";
  const onLeave = (id, sh) => lvSnap.docs.some(d => { const l = d.data(); return l.staffId === id && l.status !== "pending" && l.status !== "rejected" && (l.shifts || []).includes(sh); });
  const du = dutySnap.exists ? dutySnap.data() : {}, duPub = !!du.a && du.pub !== false;
  const names = Object.assign({}, DUTY_NAMES, Object.fromEntries((Array.isArray(cfg.dutyTasks) ? cfg.dutyTasks : []).map(x => [x.id, x.name])));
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
    sent += await sendTo([id], { title: `${label}的班`, body, url: "/", tag: "daily" }, { by: "cron" });
  }
  res.json({ date, people: sids.length, sent });
}
