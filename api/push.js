// 手機推播：系統頁面發生事件時（換班、請假審核、工作改人、發布班表、加班空缺）呼叫，送通知給指定的人
// {status:"YYYY-MM-DD"}：查那天醫師早上提醒的送出結果（通知設定頁用，限排班管理以上）
// 只有登入排班系統的人才能呼叫；送給「所有人」「所有助理」限排班管理以上，送給「管理人員」誰都可以
import { setupError, init, fs, caller, once, sendTo, managerSids, logRef } from "./_lib/push.js";

const clip = (s, n) => String(s || "").slice(0, n);

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "只接受 POST" });
  const miss = setupError();
  if (miss) return res.status(500).json({ error: miss });
  init();
  const me = await caller(req);
  if (!me || !["view", "self", "manage", "super"].includes(me.perm)) return res.status(401).json({ error: "請先登入" });
  const b = req.body || {};
  if (b.status) {
    if (!["manage", "super"].includes(me.perm)) return res.status(403).json({ error: "沒有權限" });
    const date = String(b.status);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: "日期不正確" });
    const [r, done] = await Promise.all([logRef("morning-result:" + date).get(), logRef("morning:" + date).get()]);
    const result = r.exists ? r.data() : {};
    delete result.key;
    return res.json({ date, done: done.exists, result });
  }
  let to = b.to;
  if (to === "managers") to = (await managerSids()).filter(id => id !== me.sid); // 送給管理人員（例如有新的請假申請待審）：誰都可以送，不送給自己
  if (to === "all" || to === "assistants") {
    if (!["manage", "super"].includes(me.perm)) return res.status(403).json({ error: "沒有權限" });
    const snap = await fs().collection("staff").get();
    to = snap.docs.filter(d => d.data().active !== false && (to === "all" || d.data().role === "assistant")).map(d => d.id);
  }
  if (!Array.isArray(to) || !to.length || to.length > 200) return res.status(400).json({ error: "收件人不正確" });
  if (!(await once(b.dedupe))) return res.json({ sent: 0, dup: true });
  const sent = await sendTo(to.map(String), { title: clip(b.title, 80), body: clip(b.body, 400), url: clip(b.url || "/", 200), tag: clip(b.tag, 60) || undefined });
  res.json({ sent });
}
