# 加角色、規則、模式

動手前先看這份。每一種要改的檔案都列在這裡，其他檔案不用動。如果發現非改其他檔案不可，代表架構少了東西：先把那個東西做成所有角色都能用的，不要在別的檔案寫「如果是某某角色」。

## 加一個角色

要改的檔案：

| 檔案 | 做什麼 |
|---|---|
| `js/roles/新角色.js` | 新增。名稱、說明、圖、台詞、晚上做什麼、出局時做什麼，全部寫在這裡 |
| `js/roles/index.js` | 匯入，放進 `ALL`。位置就是牌的順序，平民放最後 |
| `js/modes.js` | 把角色的 `id` 放進 `fixed`（每局都有）或 `optional`（設定頁自己開關） |
| `js/version.js` | 版本號加 0.1，寫更新紀錄 |
| `tests/` | 見下面「測試要補什麼」 |

然後照這個順序跑：

```bash
npm run sync                         # 台詞、離線快取、預載清單、CHANGELOG.md 自動更新
python3 scripts/build-voice.py       # 只補還沒有的語音
python3 scripts/build-fonts.py       # npm run check 說缺字才需要
npm run check && npm test
```

每個欄位的意思寫在 `js/roles/index.js` 最上面。照著最像的抄：

- 每晚選一個人、可以改：`wolf.js`
- 每晚選一個人、按了就算：`seer.js`
- 整局只能用幾次：`witch.js`
- 每晚選一個人、可以改、不能連續選同一個：`guard.js`
- 出局時才行動：`hunter.js`
- 沒有晚上的行動：`villager.js`

### 測試要補什麼

- `roles.test.js`：這個角色的規則，一條規則一個測試
- `sim.test.js`：他會怎麼玩，和新的角色組合
- `game.test.js`：語音句數，和 `ROLE_DESC` 的長度多一個 11
- `robot.cjs`：角色名稱、畫面上可以點誰、結算和結果頁的字。這裡的規則要另外寫，不能用 `js/` 的程式，才抓得到錯
- `scenes.cjs`：新畫面的截圖。`e2e.cjs` 的 `note` 加上新身分，有晚上行動的話 `secret2` 也要加

### 不能違反的規矩

- `desc` 剛好 11 個字。長短不一樣，旁邊的人從餘光就看得出差別。
- `team` 決定顏色，紅色只給狼人那邊。角色檔案裡不要寫顏色。
- `seconds` 是最多等多久。`view` 的每種情況都要放一顆會呼叫 `done` 的按鈕，按了就換下一個。
- 出局的角色會自動假裝做一段時間（`fakePace`），角色檔案不用管，也不要自己提早結束。
- 晚上的台詞永遠是同一句，不能說出發生了什麼事。唯一的例外是 `open_safe`，因為「第一晚不殺人」大家都知道。
- 晚上不出聲、不震動、不在 console 印東西。
- 自己的畫面上，只能寫這個角色本來就該知道的事。

### 晚上的效果

角色不自己結算，只登記效果：`act('kill', 3)` 是「對 id 3 用殺」。`js/effects.js` 的 `resolveNight` 等大家都登記完再一起算。現在有：

| 效果 | 意思 |
|---|---|
| `kill` | 殺。被救或被守就沒事，同時被救又被守還是出局 |
| `save` | 救 |
| `guard` | 守 |
| `poison` | 毒，救和守都擋不住 |
| `check` | 查，只留紀錄 |

`options(g)` 一定要寫清楚現在可以對誰做什麼，不能做的時候給空陣列。存檔那邊用它把關，畫面寫錯也不會出事。

真的需要新的效果，才改 `js/effects.js`：加進最上面的說明、`resolveNight`，會讓人出局的話再加 `OUT_TEXT`。

### 出局時的行動

寫 `onOut`，就會在公布出局後多一個限時的畫面（`js/ui/outact.js`），做完才檢查勝負。`when(out)` 決定這樣出局能不能行動，`out.by` 是：`kill` 被殺、`poison` 被毒、`both` 被殺又被毒、`vote` 投票、`shot` 被帶走。不能行動時直接跳過，畫面不會說原因。

## 加一條規則

| 檔案 | 做什麼 |
|---|---|
| `js/rules.js` | 在 `RULES` 加一條，設定頁自動多一列 |
| `js/modes.js` | 把 `id` 放進要用的模式的 `rules`。預設值跟著人數變的話，寫 `byCount: true`，再加進 `presets` |
| 規則生效的地方 | 晚上的寫在角色檔案或 `js/effects.js`，白天的寫在 `js/state.js`，都讀 `g.rules.你的規則` |

`off` 一定要寫成「沒有這條規則時的玩法」，舊存檔才能接著玩。

## 加一個模式

只改 `js/modes.js`：在 `MODES` 加一份，寫人數、每種人數的預設值、角色配置、規則、勝負條件。有兩個以上，設定頁的「規則」最上面會自動出現選項。

勝負條件照順序檢查，`team` 是 `wolf` 或 `good`，主持人念 `win_wolf` 或 `win_good`。

## 語音怎麼產生

- 角色的台詞寫在角色檔案的 `lines`，其他的寫在 `data/common-lines.json`。
- `data/voice-lines.json` 是 `npm run sync` 自動合起來的，不要直接改。
- 需要 ffmpeg 和 `pip install edge-tts`。
- 新台詞跑 `python3 scripts/build-voice.py`。改了舊台詞，先刪掉那一句的 `audio/代號.mp3` 再跑。
- 聲音是 `zh-TW-YunJheNeural`，不要換。服務常斷線，程式會自己重試；一直失敗就再跑一次。
- 句子短一點、一句一個意思，比較容易成功。

## 字型缺字怎麼補

`npm run check` 會說缺哪些字，跑 `python3 scripts/build-fonts.py`（需要 `pip install fonttools brotli`）就補好。不補的話，第一次打開要多載 1.5 MB，那幾個字也可能晚一點才出現。

## 離線快取怎麼更新

只要改 `js/version.js` 的版本號，再跑 `npm run sync`。`sw.js` 的快取版本和檔案清單、`index.html` 的預載清單都會更新，語音檔照台詞自動算進去。版本號沒加，玩家不會拿到新版。新增圖片或字型的話，要自己加進 `sw.js`。

## 上線前

開著伺服器（`npm start`），分開跑，不要同時：

```bash
node tests/robot.cjs 20
node tests/e2e.cjs all
node tests/shots.cjs ipad,ipadland all
```
