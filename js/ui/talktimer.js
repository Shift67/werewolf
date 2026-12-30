// 發言倒數。用時間戳算過了多久；暫停、看身分、切到背景的時候不算時間。時間到只提醒，不會自動換人。

const BLOCKERS = '.pause, .peek, .overlay';

/** onTick(剩幾秒)；onEnd 在時間到的時候呼叫一次。 */
export function createTalkTimer(onTick, onEnd) {
  let id = 0;
  function stop() {
    clearInterval(id);
    id = 0;
  }
  return {
    start(sec) {
      stop();
      let left = sec * 1000;
      let last = performance.now();
      onTick(sec);
      id = setInterval(() => {
        const now = performance.now();
        const passed = now - last;
        last = now;
        // 一次跳很久代表平板剛醒來，那段也不算
        if (document.visibilityState !== 'visible' || passed > 2000 || document.querySelector(BLOCKERS)) return;
        left -= passed;
        onTick(Math.max(0, Math.ceil(left / 1000)));
        if (left <= 0) { stop(); onEnd(); }
      }, 200);
    },
    stop,
  };
}
