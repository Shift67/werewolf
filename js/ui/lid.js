// 闔眼：唯一的招牌動畫。內容放在一層 clip-path 裡，底下是全黑。
// 打開和闔上的形狀、時間固定，三個角色完全一樣。減少動態效果時由 CSS 改成直接切換。

import { h } from './dom.js';
import { LID_MS } from '../config.js';

export function createLid({ open = false, light = false } = {}) {
  const el = h('div', {
    class: `lid${light ? ' lid-light' : ''}${open ? ' is-open' : ''}`,
    style: { '--lid-ms': `${LID_MS}ms` },
  });
  return {
    el,
    open() { void el.offsetWidth; el.classList.add('is-open'); },
    close() { void el.offsetWidth; el.classList.remove('is-open'); },
  };
}
