// 排版檢查：在瀏覽器頁面裡跑，回傳有問題的地方（空陣列就是沒問題）。
// 檢查：字跑出畫面、被切掉、疊在一起、太小；按鈕太小、被別的東西擋住；應該剛好一頁的畫面卻能捲動。
// safe：瀏海、圓角、底部橫條佔掉的邊 { top, right, bottom, left }，字和按鈕不能放在那裡。

module.exports = function layoutProblems({ minFont = 10.5, safe = null } = {}) {
  const bad = [];
  const W = window.innerWidth;
  const H = window.innerHeight;
  const layer = document.querySelector('.pause, .overlay, .sheet, .peek') || document.getElementById('app');
  // 可以上下捲的地方，上下超出是正常的
  const SCROLLS = '.home, .result, .sheet-body, .changelog-list';
  const BARS = '.start-bar, .result-actions, .sheet-actions, .dialog-actions';
  // 故意蓋在別的東西上面的小標籤
  const ON_TOP = '.vote-stamp, .vote-self, .seat-stamp, .out-card, .out-stamp, .stamp, .mute-tag, .caption-night, .night-pause';
  const name = (el) => `${el.className?.baseVal ?? el.className ?? el.tagName}「${(el.textContent || '').trim().slice(0, 14)}」`;
  const cs = new Map();
  const style = (el) => { if (!cs.has(el)) cs.set(el, getComputedStyle(el)); return cs.get(el); };
  const visible = (el) => {
    if (style(el).visibility === 'hidden' || !el.checkVisibility()) return false; // 收起來的摺疊區不算
    for (let e = el; e && e !== document.body; e = e.parentElement) if (style(e).display === 'none' || Number(style(e).opacity) < 0.05) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  };
  /** 從自己一路乘到最外層的縮放和旋轉。 */
  const matrix = (el) => {
    let m = new DOMMatrix();
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const s = style(e);
      if (s.transform !== 'none') m = new DOMMatrix(s.transform).multiply(m);
      if (s.rotate && s.rotate !== 'none') m = new DOMMatrix(`rotate(${s.rotate})`).multiply(m);
    }
    return { scale: Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)), angle: Math.atan2(m.b, m.a) };
  };
  const own = (el) => [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
  /** 字真正佔的方塊：中心、半寬、半高、角度。 */
  const boxOf = (el) => {
    const { scale, angle } = matrix(el);
    const turned = Math.abs(Math.sin(2 * angle)) > 0.01 || Math.abs(Math.sin(angle)) > 0.01;
    let r = el.getBoundingClientRect();
    if (turned || !own(el).length) return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: (el.offsetWidth * scale) / 2, h: (el.offsetHeight * scale) / 2, a: angle, scale };
    // 字型本身上下留白很多，只算字真正的高度
    const range = document.createRange();
    range.selectNodeContents(el);
    r = range.getBoundingClientRect();
    const tops = [...range.getClientRects()].map((x) => x.top);
    const h = Math.max(...tops) - Math.min(...tops) + parseFloat(style(el).fontSize) * scale * 0.9;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width / 2, h: h / 2, a: angle, scale };
  };
  /** 兩個（可能轉過的）方塊有沒有疊到，slack 是容許疊多少 px。 */
  const hit = (p, q, slack = 2) => {
    for (const a of [p.a, p.a + Math.PI / 2, q.a, q.a + Math.PI / 2]) {
      const [ux, uy] = [Math.cos(a), Math.sin(a)];
      const reach = (b) => Math.abs(b.w * (Math.cos(b.a) * ux + Math.sin(b.a) * uy)) + Math.abs(b.h * (-Math.sin(b.a) * ux + Math.cos(b.a) * uy));
      if (Math.abs((p.x - q.x) * ux + (p.y - q.y) * uy) > reach(p) + reach(q) - slack) return false;
    }
    return true;
  };

  const all = [...layer.querySelectorAll('*')];
  const texts = all.filter((el) => own(el).length && !el.closest('.sr-only, noscript') && !(el instanceof SVGElement) && visible(el));
  const blocks = [];
  for (const el of texts) {
    const r = el.getBoundingClientRect();
    const scrolls = el.closest(SCROLLS);
    const b = boxOf(el);
    if (r.left < -1 || r.right > W + 1 || (!scrolls && (r.top < -1 || r.bottom > H + 1))) bad.push(`跑出畫面：${name(el)}（${[r.left, r.top, r.right, r.bottom].map(Math.round).join(',')}）`);
    for (let e = el; e && e !== layer; e = e.parentElement) {
      const s = style(e);
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const c = e.getBoundingClientRect();
      const upDown = !e.matches(SCROLLS) && s.overflowY !== 'visible';
      if (r.left < c.left - 1 || r.right > c.right + 1 || (upDown && (r.top < c.top - 1 || r.bottom > c.bottom + 1))) { bad.push(`被切掉：${name(el)} 在 ${name(e).split('「')[0]}`); break; }
      if (e.matches(SCROLLS)) break;
    }
    const px = parseFloat(style(el).fontSize) * b.scale;
    if (px < minFont) bad.push(`字太小：${name(el)} ${px.toFixed(1)}px`);
    if (!el.closest(ON_TOP)) blocks.push([el, b]);
  }
  for (let i = 0; i < blocks.length; i++) {
    for (let j = i + 1; j < blocks.length; j++) {
      const [e1, b1] = blocks[i];
      const [e2, b2] = blocks[j];
      if (e1.contains(e2) || e2.contains(e1)) continue;
      // 可以捲的內容本來就會經過底下那一條
      if (!!e1.closest(BARS) !== !!e2.closest(BARS)) continue;
      if (hit(b1, b2)) bad.push(`疊在一起：${name(e1)} 和 ${name(e2)}`);
    }
  }
  // 座位的名條整塊都不能疊到隔壁
  const tags = [...layer.querySelectorAll('.seat-tag')].filter(visible).map((el) => [el, boxOf(el)]);
  tags.forEach(([e1, b1], i) => tags.slice(i + 1).forEach(([e2, b2]) => { if (hit({ ...b1, w: e1.offsetWidth / 2, h: e1.offsetHeight / 2 }, { ...b2, w: e2.offsetWidth / 2, h: e2.offsetHeight / 2 })) bad.push(`座位疊在一起：${name(e1)} 和 ${name(e2)}`); }));
  const rounds = [...layer.querySelectorAll('.night-seat')].filter(visible).map((el) => [el, boxOf(el)]);
  rounds.forEach(([e1, b1], i) => rounds.slice(i + 1).forEach(([e2, b2]) => { if (Math.hypot(b1.x - b2.x, b1.y - b2.y) < (e1.offsetWidth + e2.offsetWidth) / 2 - 1) bad.push(`晚上的號碼疊在一起：${name(e1)} 和 ${name(e2)}`); }));

  for (const el of all.filter((x) => x.matches('button, summary, [role="button"], textarea') && visible(x))) {
    const { scale } = matrix(el);
    const [w, h] = [el.offsetWidth * scale, el.offsetHeight * scale];
    const min = el.matches('.night-seat') ? 64 : 44;
    if (!el.matches('.name-input, .seat-tag') && (w < min - 0.5 || h < min - 0.5)) bad.push(`按鈕太小：${name(el)} ${Math.round(w)}x${Math.round(h)}`);
    const r = el.getBoundingClientRect();
    const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
    if (el.disabled || x < 0 || y < 0 || x > W || y > H) continue;
    const at = document.elementFromPoint(x, y);
    // 捲到「開始」那一條底下的不算
    if (at && !el.contains(at) && !at.closest(BARS) && !(el.matches('.note, .seat-tag') && at.closest('.note, .seat'))) bad.push(`按鈕被擋住：${name(el)} 上面是 ${name(at)}`);
  }

  if (safe) {
    const { top = 0, right = 0, bottom = 0, left = 0 } = safe;
    const got = getComputedStyle(document.documentElement);
    if (parseFloat(got.getPropertyValue('--safe-b')) !== bottom) bad.push(`沒有套到瀏海的設定（${got.getPropertyValue('--safe-b')}）`);
    for (const el of new Set([...texts, ...all.filter((x) => x.matches('button, summary, [role="button"], textarea') && visible(x))])) {
      const r = el.getBoundingClientRect();
      const scrolls = el.closest(SCROLLS) && !el.closest(BARS);
      const sides = [['左', left - r.left], ['右', r.right - (W - right)], ...(scrolls ? [] : [['上', top - r.top], ['下', r.bottom - (H - bottom)]])];
      for (const [side, over] of sides) if (over > 1) bad.push(`碰到${side}邊的瀏海或橫條：${name(el)} ${Math.round(over)}px`);
    }
  }

  if (document.documentElement.scrollWidth > W + 1) {
    const wide = all.filter((el) => el.getBoundingClientRect().right > W + 1).map(name);
    bad.push(`畫面可以左右捲 ${document.documentElement.scrollWidth - W}px：${wide.slice(0, 3).join('、')}`);
  }
  if (!document.querySelector('.home, .result') && document.documentElement.scrollHeight > H + 1) bad.push(`應該剛好一頁，卻可以上下捲 ${document.documentElement.scrollHeight - H}px`);
  for (const el of layer.querySelectorAll('.frame, .stage, .night')) {
    if (el.querySelector('.has-flame')) continue; // 火焰本來就會畫到外面
    if (visible(el) && (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2)) bad.push(`內容放不下：${name(el).split('「')[0]} 多了 ${el.scrollWidth - el.clientWidth}x${el.scrollHeight - el.clientHeight}`);
  }
  return [...new Set(bad)];
};
