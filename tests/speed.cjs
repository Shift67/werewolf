// 測試用：讓網頁裡的時間快轉 K 倍（計時器、performance.now、主持人的語音、CSS 動畫）。
// 正式的程式完全不改，只是時間過得快。

function inPage(K) {
  const real = performance.now.bind(performance);
  const t0 = real();
  const fast = (t) => t0 + (t - t0) * K;
  performance.now = () => fast(real());
  // 事件自己記的時間也要一起快轉
  const stamp = Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp').get;
  Object.defineProperty(Event.prototype, 'timeStamp', { get() { return fast(stamp.call(this)); } });
  const setT = window.setTimeout.bind(window);
  const setI = window.setInterval.bind(window);
  // 很短的等待和 0.8 秒是在等真的聲音裝置，不能快轉
  const scale = (ms) => (ms <= 30 || ms === 800 ? ms : ms / K);
  window.setTimeout = (f, ms = 0, ...a) => setT(f, scale(ms), ...a);
  window.setInterval = (f, ms = 0, ...a) => setI(f, Math.max(4, scale(ms)), ...a);
  const { start } = AudioBufferSourceNode.prototype;
  AudioBufferSourceNode.prototype.start = function play(...a) {
    if (this.buffer?.duration > 0.3 && !this.loop) this.playbackRate.value = K;
    return start.apply(this, a);
  };
}

/** 要在 goto 之前呼叫。 */
module.exports = async function speedUp(page, K) {
  await page.addInitScript(inPage, K);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: K });
};
