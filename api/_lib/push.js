// 手機推播共用：Firebase Admin（讀寫 Firestore、確認登入身分）＋ Web Push 送出
// 需要的 Vercel 環境變數：FIREBASE_SERVICE_ACCOUNT（服務帳戶 JSON 整份）、VAPID_PUBLIC_KEY、VAPID_PRIVATE_KEY
import admin from "firebase-admin";
import webpush from "web-push";
import crypto from "node:crypto";

export const OWNERS = ["ccs93611@gmail.com"]; // 要和 index.html 的 OWNER_EMAILS、firestore.rules 的 isOwner 一致

export function setupError() {
  const miss = ["FIREBASE_SERVICE_ACCOUNT", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"].filter(k => !process.env[k]);
  return miss.length ? `伺服器還沒設定 ${miss.join("、")}` : "";
}

let ready = false;
export function init() {
  if (ready) return;
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
  webpush.setVapidDetails("https://shinyhi-dental.vercel.app", process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  ready = true;
}
export const fs = () => admin.firestore();

// 確認呼叫的人：登入的 Google 帳號，回傳 {email, perm, sid}
export async function caller(req) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  let u;
  try { u = await admin.auth().verifyIdToken(token); } catch (e) { return null; }
  if (!u.email || !u.email_verified) return null;
  const email = u.email.toLowerCase();
  const acc = await fs().doc("access/" + email).get();
  const a = acc.exists ? acc.data() : {};
  const perm = OWNERS.includes(email) ? "super" : (a.perm || "none");
  return { email, perm, sid: a.staffId || "" };
}

// 同一件事只送一次（多個人的畫面同時觸發時避免重複）：pushLog/{雜湊} 已存在就不送
export async function once(key) {
  if (!key) return true;
  const id = crypto.createHash("sha1").update(String(key)).digest("hex");
  try { await fs().doc("pushLog/" + id).create({ key: String(key).slice(0, 300), at: Date.now() }); return true; }
  catch (e) { return false; }
}

// 送給指定人員（staff id）所有登記過的裝置；裝置失效（404／410）就刪掉
// 每位收件人寫一筆通知紀錄 notifs/{自動 id}：{sid, title, body, tag, at, dev（送達幾台裝置）, by（觸發的人員 id，系統排程為 "cron"）}
export async function sendTo(sids, payload, meta = {}) {
  sids = [...new Set((sids || []).filter(Boolean))];
  if (!sids.length) return 0;
  const subs = [];
  for (let i = 0; i < sids.length; i += 30) {
    const snap = await fs().collection("pushSubs").where("sid", "in", sids.slice(i, i + 30)).get();
    snap.docs.forEach(d => subs.push(d));
  }
  const body = JSON.stringify(payload);
  let n = 0;
  const per = {};
  await Promise.all(subs.map(async d => {
    const s = d.data();
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, body, { TTL: 86400 }); n++; per[s.sid] = (per[s.sid] || 0) + 1; }
    catch (e) { if (e.statusCode === 404 || e.statusCode === 410) await d.ref.delete().catch(() => {}); else console.warn("push", e.statusCode, e.body); }
  }));
  try {
    const at = Date.now();
    for (let i = 0; i < sids.length; i += 400) {
      const b = fs().batch();
      sids.slice(i, i + 400).forEach(sid => b.set(fs().collection("notifs").doc(), { sid, title: payload.title || "", body: payload.body || "", tag: payload.tag || "", at, dev: per[sid] || 0, by: meta.by || "" }));
      await b.commit();
    }
  } catch (e) { console.warn("notifs", e); }
  return n;
}

// 清掉舊資料：通知紀錄留 60 天、避免重複的紀錄留 30 天（每天由 cron-daily 呼叫一次）
export async function cleanup() {
  const now = Date.now();
  for (const [col, days] of [["notifs", 60], ["pushLog", 30]]) {
    const snap = await fs().collection(col).where("at", "<", now - days * 86400e3).limit(400).get();
    if (!snap.size) continue;
    const b = fs().batch(); snap.docs.forEach(d => b.delete(d.ref)); await b.commit();
  }
}
