// 主持人的大字幕：和語音同一份台詞。放進哪個畫面，就由那個畫面顯示。

import { h, phrases } from './dom.js';
import { onCaption } from '../voice.js';

export function createCaption(extra = '') {
  const el = h('p', { class: `caption ${extra}`.trim(), 'aria-live': 'polite' });
  const set = (text) => { if (el.textContent !== text) el.replaceChildren(phrases(text)); };
  return { el, set, clear() { el.replaceChildren(); }, destroy: onCaption(set) };
}
