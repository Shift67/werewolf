// 闔眼：唯一的招牌動畫。內容放在一層 clip-path 裡，底下是全黑。
// 打開和闔上的形狀、時間固定，三個角色完全一樣。減少動態效果時由 CSS 改成直接切換。

import { h } from './dom.js';
import { LID_MS } from '../config.js';

export function createLid({ open = false, light = false } = {}) {
  const el = h('div', {
    class: `lid${light ? ' lid-light' : ''}${open ? ' is-open' : ''}`,
    style: { '--lid-ms': `${LID_MS}ms` },
  });
  let timer = 0;
  return {
    el,
    open() {
      void el.offsetWidth;
      el.classList.add('is-open');
      // 完全打開後就不用裁了。一直裁著的話，按任何按鈕整個畫面都要重算一次遮罩，會掉格
      clearTimeout(timer);
      timer = setTimeout(() => el.classList.add('is-full'), LID_MS + 60);
    },
    close() {
      clearTimeout(timer);
      el.classList.remove('is-full');
      void el.offsetWidth;
      el.classList.remove('is-open');
    },
  };
}
