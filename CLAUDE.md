# 誰是臥底

每次上線都把版本號加 0.1，小修正也要。v1.9 的下一版是 v1.10。同時更新畫面上的更新紀錄、CHANGELOG.md 和離線快取版本。commit 用中文，開頭加版本號。署名固定是『by 大鼻子哥布林』。

- 版本號和畫面上的更新紀錄只寫在 js/version.js；CHANGELOG.md 要跟它一致（`npm run check-version` 會檢查）。
- 離線快取版本是 sw.js 的 VERSION，跟公開版本號分開，但每次上線也要加一。

更新完推上 main，等自動部署跑完，確認 GitHub Pages 和 pages.dev 顯示同一個版本號才算完成。有一邊失敗就直接告訴我。

- pages.dev 的部署在 .github/workflows/deploy-pages-dev.yml（Cloudflare Pages 專案 who-is-undercover-tw）。每次部署會整個蓋掉線上網站，所以線上要有的檔案（說明頁、ev.js、ads.txt、sitemap 等）都要在 repo 裡。
- ev.js 由外部維護，從線上版複製進來；它只在 pages.dev 網址送出計數，GitHub Pages 不會送。
