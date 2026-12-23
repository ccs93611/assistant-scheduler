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

// 管理人員（排班管理以上＝access 的 perm 是 manage／super，加上最高管理者）綁定的人員 id
export async function managerSids() {
  const db = fs();
  const [snap, ...own] = await Promise.all([db.collection("access").where("perm", "in", ["manage", "super"]).get(), ...OWNERS.map(e => db.doc("access/" + e).get())]);
  return [...new Set([...snap.docs, ...own.filter(d => d.exists)].map(d => d.data().staffId).filter(Boolean))];
}

// 同一件事只送一次（多個人的畫面同時觸發時避免重複）：pushLog/{雜湊} 已存在就不送
export const logRef = key => fs().doc("pushLog/" + crypto.createHash("sha1").update(String(key)).digest("hex"));
export async function once(key) {
  if (!key) return true;
  const id = crypto.createHash("sha1").update(String(key)).digest("hex");
  try { await fs().doc("pushLog/" + id).create({ key: String(key).slice(0, 300), at: Date.now() }); return true; }
  catch (e) { return false; }
}

// 送給指定人員（staff id）所有登記過的裝置；裝置失效（404／410）就刪掉
// info（可省略）：回填 subs（找到幾台裝置）、err（送失敗的錯誤碼與原因）
// only（可省略）：只送給這個 endpoint 的裝置（測試通知用）
export async function sendTo(sids, payload, info, only) {
  sids = [...new Set((sids || []).filter(Boolean))];
  if (!sids.length) return 0;
  const subs = [];
  for (let i = 0; i < sids.length; i += 30) {
    const snap = await fs().collection("pushSubs").where("sid", "in", sids.slice(i, i + 30)).get();
    snap.docs.forEach(d => { if (!only || d.data().endpoint === only) subs.push(d); });
  }
  if (info) { info.subs = subs.length; info.err = []; }
  // urgency high：沒標的話是一般優先，手機省電（iPhone 低耗電模式、Android 休眠）時可能延後才送達
  const body = JSON.stringify(payload);
  let n = 0;
  await Promise.all(subs.map(async d => {
    const s = d.data();
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, body, { TTL: 86400, urgency: "high" }); n++; }
    catch (e) { if (e.statusCode === 404 || e.statusCode === 410) await d.ref.delete().catch(() => {}); else console.warn("push", e.statusCode, e.body);
      if (info) info.err.push([e.statusCode || e.code || e.message || e, e.body].filter(Boolean).join(" ").replace(/\s+/g, " ").slice(0, 80)); }
  }));
  return n;
}
