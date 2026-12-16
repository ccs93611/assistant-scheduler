// 三個 App 的 set-latest.js 共用（根目錄 package.json 是 type:module，所以用 .cjs）：把 EAS 最新一次完成的 Android 建置下載到網站的 apk/ 資料夾，並寫進 app-latest.json。
// Expo 免費帳號的建置檔只保留約 30 天，所以 APK 放在網站本身（apk/），連結不會失效。
// 檔名固定（換版本直接覆蓋），網址加 ?v=第幾版，避免瀏覽器或 CDN 拿到舊檔。
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

module.exports = async function saveApk({ appDir, key, file, label }) {
  const notes = process.argv.slice(2).join(' ').trim();
  const out = execSync('npx eas-cli build:list --platform android --status finished --limit 1 --json --non-interactive', { cwd: appDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const b = JSON.parse(out)[0];
  if (!b || !b.artifacts || !b.artifacts.buildUrl) { console.error('找不到已完成的 Android 建置'); process.exit(1); }

  const root = path.join(__dirname, '..');
  const dir = path.join(root, 'apk');
  fs.mkdirSync(dir, { recursive: true });
  const res = await fetch(b.artifacts.buildUrl);
  if (!res.ok) { console.error(`下載 APK 失敗（HTTP ${res.status}）：建置檔可能已超過 30 天被 Expo 刪除，請重新建置`); process.exit(1); }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 95 * 1024 * 1024) { console.error(`APK 有 ${(buf.length / 1048576).toFixed(1)} MB，超過 GitHub 單檔上限，無法放進網站`); process.exit(1); }
  fs.writeFileSync(path.join(dir, file), buf);

  const build = Number(b.appBuildVersion) || b.appBuildVersion;
  const jsonFile = path.join(root, 'app-latest.json');
  const cur = fs.existsSync(jsonFile) ? JSON.parse(fs.readFileSync(jsonFile, 'utf8')) : {};
  const prev = cur[key];
  cur[key] = {
    version: b.appVersion,
    build,
    builtAt: b.completedAt,
    url: `apk/${file}?v=${build}`,
    notes: notes || (prev && prev.build === build ? prev.notes : ''),
  };
  if (!('ios' in cur)) cur.ios = null;
  fs.writeFileSync(jsonFile, JSON.stringify(cur, null, 2) + '\n');
  console.log(`已更新 app-latest.json（${label}）：${cur[key].version}（第 ${build} 版），APK ${(buf.length / 1048576).toFixed(1)} MB → apk/${file}`);
};
