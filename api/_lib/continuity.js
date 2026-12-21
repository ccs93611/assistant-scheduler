// 連貫性自動調整的伺服器端：計算邏輯在 js/continuity.js（和網頁自動排班共用），這裡負責寫回 Firestore（由 api/cron-daily 呼叫）
export { planContinuity } from "../../js/continuity.js";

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
