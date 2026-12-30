# 狼人殺（語音主持版）

- **加角色、規則、模式前，先讀 `docs/add-role.md`。**
- 純 HTML、CSS、原生 JS，沒有 build 工具。介面、註解、commit 用繁體中文。
- 角色在 `js/roles/`，晚上的結算在 `js/effects.js`，規則在 `js/rules.js`，模式在 `js/modes.js`，流程在 `js/state.js`。其他檔案不寫針對單一角色的判斷。
- 晚上做完按按鈕就換下一個。出局的角色沒有人按，要用 `fakePace`（`js/night.js`）假裝做一段時間，不然會洩漏身分。
- 每次上線：改 `js/version.js`，跑 `npm run sync`、`npm run check`、`npm test`，再推到 main。
- 使用者用 iPad Pro 11 吋玩，直放和橫放都要正常。
