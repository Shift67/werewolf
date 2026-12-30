// 發言倒數。用時間戳算過了多久；暫停、看身分、切到背景的時候不算時間。時間到只提醒，不會自動換人。

const BLOCKERS = '.pause, .peek, .overlay, .sheet';
const PAINT_MS = 50; // 桌邊那一圈多久重畫一次

/** onTick(剩幾秒, 剩下的比例, 是不是換了一秒)；onEnd 在時間到的時候呼叫一次。 */
export function createTalkTimer(onTick, onEnd) {
  let raf = 0;
  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
  }
  return {
    start(sec) {
      stop();
      const all = sec * 1000;
      let left = all;
      let last = performance.now();
      let shown = sec;
      onTick(sec, 1, false);
      const tick = () => {
        raf = requestAnimationFrame(tick);
        const now = performance.now();
        const passed = now - last;
        if (passed < PAINT_MS) return;
        last = now;
        // 一次跳很久代表平板剛醒來，那段也不算
        if (document.visibilityState !== 'visible' || passed > 2000 || document.querySelector(BLOCKERS)) return;
        left -= passed;
        const s = Math.max(0, Math.ceil(left / 1000));
        onTick(s, Math.max(0, left / all), s !== shown);
        shown = s;
        if (left <= 0) { stop(); onEnd(); }
      };
      raf = requestAnimationFrame(tick);
    },
    stop,
  };
}
