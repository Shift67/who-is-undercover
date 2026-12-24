# 誰是臥底

每次上線都把版本號加 0.1，小修正也要。v1.9 的下一版是 v1.10。同時更新畫面上的更新紀錄、CHANGELOG.md 和離線快取版本。commit 用中文，開頭加版本號。署名固定是『by 大鼻子哥布林』。

- 版本號和畫面上的更新紀錄只寫在 js/version.js；CHANGELOG.md 要跟它一致（`npm run check-version` 會檢查）。
- 離線快取版本是 sw.js 的 VERSION，跟公開版本號分開，但每次上線也要加一。
