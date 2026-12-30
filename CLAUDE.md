# 狼人殺（語音主持版）

- **加角色、規則、模式前，先讀 `docs/add-role.md`。**
- 純 HTML、CSS、原生 JS，沒有 build 工具。介面、註解、commit 用繁體中文。
- 角色在 `js/roles/`，晚上的結算在 `js/effects.js`，規則在 `js/rules.js`，模式在 `js/modes.js`，流程在 `js/state.js`。其他檔案不寫針對單一角色的判斷。
- 晚上的時間表（`js/night.js`）不能看角色活著沒有、做完沒有，會洩漏身分。
- 每次上線：改 `js/version.js`，跑 `npm run sync`、`npm run check`、`npm test`，再推到 main。
- 使用者用 iPad Pro 11 吋玩，直放和橫放都要正常。
