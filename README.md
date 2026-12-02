# 第 8 題〈AI 應用研討會〉

一天的學術研討會報名系統，採現場繳費。報名費依身分計算，早鳥期間享 8 折。

- 作者：資通四勤 121271019 吳臥隆
- GitHub Pages：<https://s121271019-ops.github.io/ai-conference/>
- 原始碼儲存庫：<https://github.com/s121271019-ops/ai-conference>
- 試算表檢視：[【試算表檢視連結】](https://docs.google.com/spreadsheets/d/1u1Za2qRzOO2rms8vvp9a8YWCUAnupmcvNGqVekqlGfY/edit?usp=sharing)
- 前端版本：v2

## 系統架構

```mermaid
flowchart LR
  U[參加者瀏覽器]
  P[GitHub Pages<br/>index.html / admin.html]
  A[Google Apps Script<br/>Code.gs 網頁應用程式 API]
  S[(Google 試算表<br/>registrations / settings)]
  U --> P
  P -- 不設定 Content-Type 的 JSON POST --> A
  A -- 驗證、名額與費用判斷 --> S
  S -- 報名資料與設定 --> A
  A -- JSON 回應 --> P
```

### 一筆報名的資料流

1. 報名頁載入後呼叫 `info`，取得名額、開放狀態、截止時間與早鳥狀態。
2. 參加者填表並勾選個資告知同意後，前端將欄位和 `action: "register"` 送到 Apps Script。前端不送金額或折扣計算結果。
3. Apps Script 取得指令碼鎖，驗證欄位、開放時間、重複 Email 與名額，再依伺服器時間計算金額，產生查詢碼並將報名列寫入試算表。
4. 後端回傳正取或候補狀態及金額；頁面展示結果並重新呼叫 `info` 更新名額統計。

## 網頁與部署

- `index.html`、`app.js`：活動介紹、報名、查詢及取消。
- `admin.html`、`admin.js`：管理員登入、名單搜尋、統計、匯出 CSV、開關報名。
- `style.css`：兩頁共用樣式，支援窄螢幕。
- `config.js`：Apps Script 網頁應用程式 URL。
- `api.js`：所有前端 API 呼叫與錯誤訊息轉換。
- `gas/Code.gs`：Google Apps Script API 與 `setup()`。

GitHub Pages 從 `main` 分支根目錄發布。更新前端時增加 `index.html` 與 `admin.html` 頁尾的前端版本號，並提交、推送更新。

## API 說明

前端以 `fetch(API_URL, { method: "POST", body: JSON.stringify(data) })` 呼叫，刻意不設定 `headers` 或 `Content-Type`。所有成功回應有 `ok: true`，錯誤回應有 `ok: false`。`doGet` 不需參數，直接回傳與 `info` 相同的活動資訊。

### `info`

請求：`{"action":"info"}`

成功回應欄位：`apiVersion`、`capacity`、`confirmedCount`、`waitlistCount`、`deadline`、`isOpen`、`earlyBirdDeadline`、`isEarlyBird`。

### `register`

請求欄位：

```json
{
  "action": "register",
  "name": "測試姓名",
  "email": "test@example.com",
  "phone": "0912345678",
  "consent": true,
  "identity": "學生",
  "organization": "測試單位"
}
```

成功回應欄位：`queryCode`、`status`（`正取` 或 `候補`）、`waitlistPosition`、`originalPrice`、`discount`、`amount`。費用由伺服器計算；前端送來的其他計價欄位不會被採用。

### `lookup`

請求：`{"action":"lookup","queryCode":"AB12CD34","email":"test@example.com"}`

成功回應欄位：`queryCode`、`status`、遮蔽後的 `name`、`identity`、`organization`、`amount`、`waitlistPosition`。此回應不包含電話或完整 Email。查詢碼與 Email 必須同時符合。

### `cancel`

請求：`{"action":"cancel","queryCode":"AB12CD34","email":"test@example.com"}`

成功回應欄位：`status: "已取消"`、`promotedQueryCode`（有候補遞補時為其查詢碼，否則為 `null`）。取消不刪除原列；正取取消後，候補第一位遞補。

### `adminList`

請求：`{"action":"adminList","password":"管理密碼"}`

成功回應包含 `registrations`，內有完整欄位的報名清單。密碼只由管理頁存於 `sessionStorage`，每次呼叫都傳給後端驗證。

### `adminSet`

開放或關閉報名：

```json
{"action":"adminSet","password":"管理密碼","key":"open","value":false}
```

更新早鳥截止時間：

```json
{"action":"adminSet","password":"管理密碼","key":"earlyBird","value":"2027-01-31T23:59:00+08:00"}
```

成功回應包含更新後的 `key`、`value`。此動作只接受 `open`（布林值）或 `earlyBird`（有效日期時間）。管理密碼從 Apps Script 指令碼屬性 `ADMIN_PASSWORD` 讀取，不寫在前端或程式碼中。

### 錯誤代碼

| 代碼 | 說明 |
|---|---|
| `INVALID` | 欄位或請求格式不正確；有欄位問題時回傳 `field`。 |
| `CLOSED` | 報名已手動關閉或已過截止時間。 |
| `DUPLICATE` | 此 Email 已有一筆有效報名。 |
| `NOT_FOUND` | 查詢碼與 Email 不符，或該報名已取消。 |
| `UNAUTHORIZED` | 管理密碼錯誤。 |
| `ADMIN_PASSWORD_NOT_SET` | Apps Script 尚未設定 `ADMIN_PASSWORD`。 |
| `SERVER` | 後端發生未預期錯誤。 |
| `NETWORK`（前端） | 網路連線失敗。 |
| `BAD_RESPONSE`（前端） | 無法解析後端回應。 |

## 試算表欄位

### `registrations`

一筆報名一列，欄位依序為：

| 欄位 | 說明 |
|---|---|
| 時間 | 後端收到報名的伺服器時間。 |
| 查詢碼 | 隨機產生的 8 碼英數字。 |
| 狀態 | `正取`、`候補` 或 `已取消`。 |
| 姓名 | 報名姓名。 |
| Email | 報名 Email。 |
| 電話 | 寫入時前置單引號，保留電話開頭的 0。 |
| 身分 | 學生、教師或業界。 |
| 服務單位 | 學校、機構或公司。 |
| 原價 | 依身分為 500、1000 或 2000 元。 |
| 早鳥折扣 | `20%` 或 `無`。 |
| 實收金額 | 後端計算並保存的金額；現場繳費。 |

### `settings`

兩欄為 `key`、`value`。`setup()` 建立的預設設定：

| key | 預設值 | 用途 |
|---|---|---|
| `capacity` | `5` | 正取名額。 |
| `deadline` | `2027-02-28T23:59:00+08:00` | 報名截止時間。 |
| `open` | `true` | 是否手動開放報名。 |
| `earlyBird` | 空白 | 早鳥優惠截止時間，請填入 ISO 日期時間，例如 `2027-01-31T23:59:00+08:00`。 |

## 早鳥計價規則

`earlyBird` 存在 `settings` 工作表。每筆報名由 Apps Script 以伺服器時間比較截止時間：截止前套用原價 8 折，截止時間到達或之後收原價。學生早鳥為 400 元、原價 500 元；教師早鳥為 800 元、原價 1000 元；業界早鳥為 1600 元、原價 2000 元。前端只能顯示 `info` 的早鳥狀態和 `register` 回傳金額，不自行計算或傳送金額。

報名是否開放亦由後端以 `open` 與伺服器時間相對於 `deadline` 判斷。關閉或過截止時間後不可報名，但仍可查詢及取消。

## 測試紀錄

以下項目待使用者測試後回報結果，尚未標記為通過：

| 測試項目 | 預期結果 | 紀錄 |
|---|---|---|
| 額滿後再報名 | 狀態為候補，回傳候補順位。 | 待回報 |
| 正取取消 | 候補第一位遞補為正取。 | 待回報 |
| 同一 Email 重複報名 | 回傳 `DUPLICATE`。 | 待回報 |
| 關閉報名後送出報名 | 回傳 `CLOSED`；查詢和取消仍可用。 | 待回報 |
| 後台登入 | 正確密碼可載入名單；錯誤密碼回傳 `UNAUTHORIZED`。 | 待回報 |
| 早鳥期間學生報名 | 顯示 400 元。 | 待回報 |
| 將 `earlyBird` 改為過去時間再報學生 | 顯示 500 元。 | 待回報 |
| 改變電腦時間再報名 | 金額不受電腦時間影響。 | 待回報 |
