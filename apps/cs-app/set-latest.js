// 耗材App：把 EAS 最新一次完成的 Android 建置下載到網站的 apk/xinhai-cs.apk，並寫進 ../../app-latest.json 的 cs 欄位（下載頁讀這個檔）。
// 用法（在 apps/cs-app 資料夾）：node set-latest.js "這一版的更新說明"
// 之後 commit／push（apk/ 與 app-latest.json 一起），網站上的下載頁就會指向最新版。
require('../save-apk.cjs')({ appDir: __dirname, key: 'cs', file: 'xinhai-cs.apk', label: '耗材App' });
