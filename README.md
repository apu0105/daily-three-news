# 三則 — 每日重大新聞精選 (Daily Three)

每天三分鐘，精選當日三則最重要的台灣與國際重大新聞。採用報刊編輯排版風格，支援繁體中文、夜間閱讀、字體大小調整、閱讀進度追蹤、書籤收藏與**每日自動搜集更新**。

## 專案結構

```text
daily-three-news/
├── index.html                        # 網站主頁面（語意化 HTML5 與 SEO）
├── styles.css                        # 報刊風格 CSS 設計系統（亮／暗雙色主題）
├── app.js                            # 互動邏輯（期數切換、閱讀視窗、書籤、快捷鍵）
├── data/
│   ├── news.json                     # 每日三則新聞資料庫（預載 2026/12/21–23 真實新聞）
│   └── seed_fallback.js              # 離線備援檔（直接雙擊 index.html 也能瀏覽）
├── assets/                           # 編輯室插畫
├── scripts/
│   └── fetch_daily_news.py           # 每日自動搜集腳本（純 Python 標準庫）
└── .github/workflows/
    └── daily-update.yml              # GitHub Actions 每日 08:00 自動更新排程
```

## 快速開始

### 1. 本機預覽

最簡單的方式是直接雙擊 `index.html`，或啟動本機靜態伺服器：

```bash
cd daily-three-news
python3 -m http.server 8000
```

接著在瀏覽器開啟 `http://localhost:8000`。

### 2. 手動執行每日搜集腳本

腳本僅使用 Python 3 標準庫，**無需安裝任何第三方套件**：

```bash
# 試跑並預覽今天抓到的三則新聞（不會覆蓋檔案）
python3 scripts/fetch_daily_news.py --dry-run

# 正式更新 data/news.json 與 data/seed_fallback.js
python3 scripts/fetch_daily_news.py
```

若希望自動產生編輯級「三點速讀」與「為什麼重要」，只需設定環境變數 `GEMINI_API_KEY` 即可：

```bash
export GEMINI_API_KEY="你的_API_KEY"
python3 scripts/fetch_daily_news.py
```

### 3. 免費部署與每日全自動更新（GitHub Pages）

1. 將此資料夾推送至你的 GitHub 儲存庫。
2. 前往 **Settings → Pages**，將 Source 設為 `Deploy from a branch`，分支選擇 `main` / `/ (root)`。
3. （選配）前往 **Settings → Secrets and variables → Actions**，新增 `GEMINI_API_KEY`。
4. 完成後，GitHub Actions 會在每天**台灣時間早上 08:00**（UTC 00:00）自動抓取三則新聞並更新你的網站，也可在 Actions 頁面手動按 **Run workflow** 測試。

## 鍵盤捷徑

- `1` / `2` / `3`：開啟當日對應報導
- `←` / `→`：切換日期（閱讀視窗開啟時則為切換上／下一則）
- `Esc`：關閉閱讀視窗或側邊抽屜
