// 所有可以調的數值都在這裡。改完存檔、重新整理就會生效。

// ---------- 人數和角色 ----------
export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 10;
// 名字最長：英文字母 20 個、中文字 12 個。調大的話，手機上 10 個人都用長名字會擠在一起。
export const NAME_MAX = 20;
export const NAME_MAX_WIDE = 12;

// 每種人數的預設值：wolves 是狼人數，safeFirst 是「第一晚不殺人」。
// 狼人調多：好人更難贏。safeFirst 開：人少時不會一開始就有人出局，但多等一晚。
export const PRESETS = {
  4: { wolves: 1, safeFirst: true },
  5: { wolves: 1, safeFirst: true },
  6: { wolves: 1, safeFirst: false },
  7: { wolves: 2, safeFirst: false },
  8: { wolves: 2, safeFirst: false },
  9: { wolves: 2, safeFirst: false },
  10: { wolves: 2, safeFirst: false },
};

// ---------- 晚上的時間 ----------
// 每個角色睜眼的秒數，從「請睜眼」那句播完開始算。
// 調高：想得比較久，但其他人閉眼等更久。調低：節奏快，但可能來不及選。不要低於 8 秒。
export const NIGHT_SECONDS = {
  normal: { wolf: 25, witch: 20, seer: 15 },
  fast: { wolf: 15, witch: 12, seer: 10 },
};

// 剩幾秒時播「還有五秒」。改這個數字要連台詞一起改。
export const WARN_SECONDS = 5;

// 「天黑，請閉眼」播完後等多久才叫狼人（毫秒）。調高：大家有更多時間閉好眼睛。
export const NIGHT_SETTLE_MS = 4000;

// 每個角色閉眼後全黑多久才叫下一個（毫秒）。調低：可能有人還沒閉眼，下一個角色就睜眼了。
export const BLACK_MS = 3000;

// 闔眼動畫多久（毫秒），規格是 600 到 900。調高：更慢更沉。css/style.css 會讀這個值。
export const LID_MS = 800;

// 晚上計時如果突然停住超過這麼久（毫秒），當成被打斷，回到「繼續」。
// 調低：平板偶爾卡一下也會中斷。調高：鎖螢幕回來時可能多走一點時間。
export const STALL_MS = 3000;

// 晚上角落的「暫停」要長按多久（毫秒）。調低：比較好按，但摸黑容易誤觸。
export const HOLD_MS = 1000;

// ---------- 聲音 ----------
// 主持人音量，0 到 1。調低會變小聲；1 是檔案原本的音量。
export const VOICE_VOLUME = 1;

// 晚上環境音的音量，0 到 1。調高：更能蓋住手指點玻璃的聲音，但主持人比較不清楚。
export const AMBIENT_VOLUME = 0.1;

// 環境音的明亮度（Hz）。調高：像雨聲，比較能蓋住清脆的點擊聲。調低：像遠處的風，比較悶。
export const AMBIENT_CUTOFF = 3000;

// 白天連續播兩句時，中間停多久（毫秒）。調高：念得比較從容。
export const LINE_GAP_MS = 250;

// 白天點按鈕的聲音大小，0 到 1，0 是沒有。晚上永遠沒有。調高：回饋明顯，但多人輪流按會吵。
export const TAP_VOLUME = 0.5;

// 白天重新整理後，語音還沒載好的話，一句最多等多久（毫秒）。調高：比較不會漏掉聲音，但開頭可能停頓比較久。
export const LINE_WAIT_MS = 1500;

// 天黑前最多先等聲音準備多久（毫秒），還沒好就跳出提醒。調高：比較少看到提醒，但網路慢時按了要等。
export const SOUND_WAIT_MS = 1500;

// 語音檔下載失敗時一共試幾次，每次多等這麼久再試（毫秒）。調高：網路不穩時比較補得齊，但要等更久。
export const FETCH_TRIES = 4;
export const FETCH_RETRY_MS = 700;

// 語音檔載不到時，用字數估計一句要念多久（毫秒）：每個字 + 固定。調高：等比較久才往下走。
export const FALLBACK_CHAR_MS = 280;
export const FALLBACK_BASE_MS = 900;

// ---------- 白天 ----------
// 傳給下一位之前全黑多久（毫秒）。調低：下一個人可能看到殘影。
export const BLACKOUT_MS = 600;

// 換畫面、換下一位之後，多久內底部按鈕不算（毫秒）。擋掉連點，免得跳過一個人。
// 一直連點不停的話，最多擋兩倍的時間。晚上中間的按鈕剛換過也一樣，免得連點變成用藥。
// 調高：更不會誤按，但動作快的人會覺得按了沒反應。
export const TAP_GUARD_MS = 450;

// 視窗、選單剛跳出來多久內不能點（毫秒）。擋掉連點的第二下，不然點「選單」會變成「暫停」。
// 調高：更不會誤按，但動作快的人要等一下。
export const LAYER_GUARD_MS = 300;

// 結果頁剛出來多久內不能按「再來一局」（毫秒）。誤按的話，大家的身分就看不到了。
export const RESULT_GUARD_MS = 1200;

// 發言秒數的選項，0 是不限時；第一個以外都可以改。TALK_DEFAULT 是預設值。
// 調高：每個人講得比較完整，但一輪會很久。時間到只會提醒，不會自動換人。
export const TALK_OPTIONS = [30, 60, 90, 0];
export const TALK_DEFAULT = 60;

// 發言剩幾秒開始滴答，0 是不要。調高：催得比較早。
export const TICK_SECONDS = 5;

// 遊戲中拖動座位時，兩個人最少要隔幾度。調高：名字比較不會疊在一起，但能拖的範圍變小。
export const SEAT_GAP_DEG = 12;

// 晚上的圓桌，兩個號碼最少隔幾度。太近的會自動推開，摸黑才不會點錯。不要低於 27（手機上會疊到）。
export const NIGHT_GAP_DEG = 27;

// 最後一票投下去後，先停多久才開票（毫秒）。這段時間還可以收回。調高：有更多時間反悔。
export const LAST_VOTE_HOLD_MS = 1500;
