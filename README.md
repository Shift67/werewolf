# 狼人殺（語音主持版）

平板就是主持人。放在桌子中間，天黑時它喊誰睜眼，誰就點它，不用有人犧牲當法官。

網址：<https://shift67.github.io/werewolf/>

- 4 到 10 人，角色有狼人、預言家、女巫、平民
- 主持人是預先錄好的台灣口音語音，玩的時候不需要網路
- 晚上每個角色的時間固定，不管那個人出局沒有、做完沒有，聽起來都一樣
- 晚上切到別的 app、鎖螢幕、重新整理，都只會看到「繼續」

## 怎麼玩

1. 輸入人數和名字，照坐的位置順時針排好。
2. 平板傳一圈，每個人按住紙條看身分，放開就蓋回去。
3. 平板放桌子中間，按「開始天黑」，之後照主持人說的做。
4. 白天輪流發言、投票。狼人全部出局，好人贏；狼人數追上好人，狼人贏。

iPad 用 Safari 打開，按分享、「加入主畫面」，就能像 app 一樣開，沒網路也能玩。

## 在自己電腦上跑

沒有 build 工具，開一個靜態伺服器就好：

```bash
python3 -m http.server 8765
```

打開 <http://127.0.0.1:8765/>。

## 想改東西

| 想改什麼 | 改哪裡 |
|---|---|
| 秒數、音量、人數表 | `js/config.js`，每個數字都有註解 |
| 主持人的台詞 | `data/voice-lines.json`，改完跑 `python3 scripts/build-voice.py --all` |
| 規則和勝負 | `js/game.js` |
| 晚上的流程 | `js/night.js`（時間表不能看角色活著沒有，會洩漏身分） |

語音需要 `pip install edge-tts` 和 ffmpeg。語音服務常常斷線，程式會自己重試。

## 每次上線

1. 版本號加 0.1，改 `js/version.js`、`CHANGELOG.md`、`sw.js` 的快取版本。
2. 跑 `npm test` 和 `npm run check`。
3. 跑瀏覽器測試：`node tests/e2e.cjs play`，另外還有 `shots`、`secret`、`resume`、`day`、`offline`。
4. 推到 `main`，GitHub Pages 會自動更新。

字型是 LXGW WenKai TC 和 Noto Sans TC，授權在 `fonts/`。
