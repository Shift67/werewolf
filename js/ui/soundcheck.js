// 天黑前的檢查：晚上全靠主持人的聲音，聽不到就先停下來處理，不要讓大家閉著眼睛乾等。

import { h, choose, phrases } from './dom.js';
import { getContext } from '../audio.js';
import { loadVoice, voiceProgress, voiceReady } from '../voice.js';

/** 要在使用者點擊時呼叫。回傳 true 是可以天黑，false 是先不要（被打斷）。 */
export async function ensureSound(ctx) {
  let state = await ctx.unlock();
  while (!(state.running && state.ready)) {
    const pick = await ask(state);
    if (pick === 'skip' || pick === 'ready') return true;
    if (pick !== 'again') return false;
    state = await ctx.unlock();
  }
  return true;
}

function ask({ running }) {
  const line = h('p', { class: 'sound-line' });
  let timer = 0;
  const paint = () => {
    const { done, total } = voiceProgress();
    const text = !running ? '點「再試一次」。還是不行，就把這一頁關掉重開，這一局不會不見。'
      : total ? `語音 ${done} / ${total} 句，好了會自動開始。` : '還連不上網路，語音沒有載到。';
    if (line.textContent !== text) line.replaceChildren(phrases(text));
  };
  paint();
  return choose({
    title: running ? '主持人的語音還沒載完' : '主持人現在發不出聲音',
    body: line,
    dismissable: false,
    choices: [
      { label: '沒有聲音也要玩', value: 'skip' },
      { label: '再試一次', value: 'again', primary: true },
    ],
    onOpen(close) {
      timer = setInterval(() => {
        if (!voiceReady()) loadVoice(); // 網路回來了就自己補下載，不用一直按
        paint();
        if (running && voiceReady() && getContext()?.state === 'running') close('ready');
      }, 300);
    },
  }).finally(() => clearInterval(timer));
}
