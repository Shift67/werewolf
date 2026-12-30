// 測試用：讓網頁裡的時間快轉 K 倍（計時器、performance.now、主持人的語音、CSS 動畫）。
// 正式的程式完全不改，只是時間過得快。

function inPage(K) {
  const real = performance.now.bind(performance);
  const t0 = real();
  performance.now = () => t0 + (real() - t0) * K;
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

/** 要在 goto 之前呼叫。回傳 CDP 的連線：同一頁開兩條的話，後開的會把前一條的設定蓋掉，要共用。 */
module.exports = async function speedUp(page, K) {
  await page.addInitScript(inPage, K);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: K });
  return cdp;
};
