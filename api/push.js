// 手機推播：系統頁面發生事件時（換班、請假審核、工作改人、發布班表、加班空缺）呼叫，送通知給指定的人
// 只有登入排班系統的人才能呼叫；送給「所有人」限排班管理以上
import { setupError, init, fs, caller, once, sendTo } from "./_lib/push.js";

const clip = (s, n) => String(s || "").slice(0, n);

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "只接受 POST" });
  const miss = setupError();
  if (miss) return res.status(500).json({ error: miss });
  init();
  const me = await caller(req);
  if (!me || !["view", "self", "manage", "super"].includes(me.perm)) return res.status(401).json({ error: "請先登入" });
  const b = req.body || {};
  let to = b.to;
  if (to === "all" || to === "assistants") {
    if (!["manage", "super"].includes(me.perm)) return res.status(403).json({ error: "沒有權限" });
    const snap = await fs().collection("staff").get();
    to = snap.docs.filter(d => d.data().active !== false && (to === "all" || d.data().role === "assistant")).map(d => d.id);
  }
  if (!Array.isArray(to) || !to.length || to.length > 200) return res.status(400).json({ error: "收件人不正確" });
  if (!(await once(b.dedupe))) return res.json({ sent: 0, dup: true });
  const sent = await sendTo(to.map(String), { title: clip(b.title, 80), body: clip(b.body, 400), url: clip(b.url || "/", 200), tag: clip(b.tag, 60) || undefined }, { by: me.sid || "admin" });
  res.json({ sent });
}
