// 最小事件記錄共用腳本 v2（2026-12-21 備妥，待部署）：
// window.__ev('start'|'complete'|'replay')；載入時自動送一次 visit 當分母。
// 只送匿名次數與來源（4388 或 other），不放 Cookie、不記個人資料。
// 部署順序：先部署 D1 版 Worker（worker-d1.js，TYPES 含 visit），再部署各站 ev.js。
(function () {
  var EV_ENDPOINT = "https://ev-counter.777771110yoyo.workers.dev";
  var GAME = (function () {
    var h = location.hostname;
    if (h.indexOf("taipei-road-quiz") === 0) return "taipei";
    if (h.indexOf("who-is-undercover") === 0) return "undercover";
    if (h.indexOf("geofighter") === 0) return "geofighter";
    if (h.indexOf("asia5050") === 0) return "asia5050";
    return "";
  })();
  var SRC = (document.referrer || "").indexOf("4388.fun") !== -1 ? "4388" : "other";
  function send(name) {
    try {
      if (!GAME) return;
      var url = EV_ENDPOINT + "/e?g=" + GAME + "&t=" + name + "&s=" + SRC;
      if (navigator.sendBeacon) {
        navigator.sendBeacon(url);
      } else {
        fetch(url, { method: "POST", keepalive: true }).catch(function () {});
      }
    } catch (e) { /* 統計失敗不影響遊戲 */ }
  }
  window.__ev = function (name) {
    if (["start", "complete", "replay"].indexOf(name) === -1) return;
    send(name);
  };
  // visit：每次頁面載入送一次，與 start 同一工具、同一來源判定，才能算開始遊玩比例。
  send("visit");
})();
