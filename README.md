# 誰是臥底（單台平板傳遞版）

一台平板在 3 到 12 個人手中傳來傳去的誰是臥底。

- 可以設定多個臥底、可以有白板
- 白板出局可以猜平民的詞，猜對就自己贏
- 內建 422 組台灣用語詞組（12 個分類），也可以新增自訂詞組
- 發詞畫面防偷看：三種身分在卡片翻開前的畫面完全一樣，放開手指立刻蓋回
- 不需要網路：所有檔案（含字型）都在本地，加到主畫面後離線也能玩
- 純 HTML + CSS + 原生 JavaScript（ES modules），沒有任何 build 工具

網址：<https://shift67.github.io/who-is-undercover/>

## 部署到 GitHub Pages

1. 在 GitHub 建一個新的 repo：帳號 `Shift67`、名稱 `who-is-undercover`、設成 Public、不要勾任何初始檔案。
2. 把這個資料夾的內容推上去（在這個資料夾裡執行）：

   ```bash
   git init -b main
   git add .
   git commit -m "誰是臥底 v1"
   git remote add origin https://github.com/Shift67/who-is-undercover.git
   git push -u origin main
   ```

3. 到 repo 的 Settings → Pages，Source 選「Deploy from a branch」，Branch 選 `main`、資料夾選 `/ (root)`，按 Save。
4. 等一到兩分鐘，打開 <https://shift67.github.io/who-is-undercover/>。
5. iPad 用 Safari 打開，按分享 →「加入主畫面」，之後就像 app 一樣全螢幕開啟，沒網路也能玩。

### 之後更新

改完程式或詞庫後，**把 `sw.js` 最上面的 `VERSION` 加一**（例如 `v1` → `v2`）再推上去。
不改的話，已經加到主畫面的平板會一直用舊版快取。

## 在自己電腦上跑

ES modules 不能直接用 `file://` 打開，要開一個本機伺服器：

```bash
python3 -m http.server 8765
```

然後打開 <http://127.0.0.1:8765/>。

## 測試與檢查

需要 Node.js 18 以上。

```bash
node tests/game.test.js      # 遊戲邏輯與狀態機單元測試（整局模擬）
node scripts/check-words.js  # 詞庫自檢
node scripts/check-text.js   # 全文搜尋簡體字、大陸用語、emoji
node scripts/check-style.js  # 沒有 3D 變形、漸層只有摺痕、印章紅只在印章、只有兩種字體
```

端對端驗收測試（需要 Playwright 與 Chromium，先開好上面的本機伺服器）：

```bash
node tests/e2e.cjs http://127.0.0.1:8765/
```

截圖會存到 `tests/screenshots/`。

## 檔案結構

```
index.html
manifest.json          PWA 設定
sw.js                  service worker（離線快取）
css/style.css
js/main.js             進入點、畫面切換、重新整理後接著玩
js/state.js            遊戲狀態與狀態機（每次改變都寫進 localStorage）
js/game.js             發身分、發言順序、勝負判定、猜詞比對（純邏輯，不碰 DOM）
js/words.js            載入詞庫、抽詞、避免重複
js/storage.js          localStorage 讀寫（全部包 try/catch）
js/settings.js         設定的預設值與清理
js/audio.js            Web Audio 短音（不載入音檔）
js/device.js           Wake Lock、震動、防縮放與防長按選單
js/ui/*.js             每個畫面一個檔案
js/ui/seatmap.js       座位圖：每個人坐在平板的哪個方向，可以拖動調整，名字轉向坐的人
data/words.json        詞庫
fonts/                 霞鶩文楷 TC Bold、Noto Sans TC 的子集（SIL OFL 授權）
icons/                 主畫面圖示
img/paper-noise.png    紙紋（固定的一張，不是每次隨機）
img/stamp-mask.png     印章的印泥斑駁遮罩
scripts/               詞庫與全文檢查、字型子集產生程式
tests/                 單元測試與端對端測試
```

## 詞庫格式

`data/words.json`：

```json
{ "id": "food-001", "category": "食物飲料", "a": "滷肉飯", "b": "雞肉飯" }
```

`a`、`b` 的順序沒有意義，每局隨機決定哪個給平民。最近 60 組用過的不會再抽到。

新增詞組後請跑一次 `node scripts/check-words.js`。如果用到了 Big5 常用字以外的字，
再跑 `python3 scripts/build-fonts.py` 重新產生字型子集（需要 `pip install fonttools brotli`）。

## 字型授權

- 霞鶩文楷 TC（LXGW WenKai TC）：SIL Open Font License 1.1，見 `fonts/OFL-LXGW-WenKai-TC.txt`
- Noto Sans TC：SIL Open Font License 1.1，見 `fonts/OFL-Noto-Sans-TC.txt`
