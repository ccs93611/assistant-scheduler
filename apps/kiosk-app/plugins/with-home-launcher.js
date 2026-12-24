// 讓「新海打卡」可以在 Android 設定裡被選為「主畫面（桌面）」：
// 選了之後開機會自動進入打卡畫面，按主畫面鍵也會回到打卡（打卡機專用平板）。
// 沒有選的話，跟一般 App 一樣，不影響原本的桌面。
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withHomeLauncher(config) {
  return withAndroidManifest(config, cfg => {
    const app = cfg.modResults.manifest.application?.[0];
    const main = app?.activity?.find(a => a.$['android:name'] === '.MainActivity');
    if (!main) return cfg;
    main['intent-filter'] = main['intent-filter'] || [];
    const has = main['intent-filter'].some(f => (f.category || []).some(c => c.$['android:name'] === 'android.intent.category.HOME'));
    if (!has) {
      main['intent-filter'].push({
        action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
        category: [
          { $: { 'android:name': 'android.intent.category.HOME' } },
          { $: { 'android:name': 'android.intent.category.DEFAULT' } },
        ],
      });
    }
    return cfg;
  });
};
