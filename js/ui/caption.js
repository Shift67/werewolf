// 主持人的大字幕：和語音同一份台詞。放進哪個畫面，就由那個畫面顯示。

import { h } from './dom.js';
import { onCaption } from '../voice.js';

export function createCaption(extra = '') {
  const el = h('p', { class: `caption ${extra}`.trim(), 'aria-live': 'polite' });
  const off = onCaption((text) => { el.textContent = text; });
  return { el, clear() { el.textContent = ''; }, destroy: off };
}
