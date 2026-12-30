// 五版背景的圖。每版畫兩次：晚上一張、白天一張，形狀相同，換場時疊著淡入。
// 畫布 1200×1200，地平線在 620 左右，下面留一整塊素色放按鈕。直放時左右約 180 以外會被切掉。

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
// 固定的亂數：每次打開都長一樣
const rnd = (i, a = 1) => { const x = Math.sin(i * 127.1 + a * 311.7) * 43758.5453; return x - Math.floor(x); };
const at = (x, y, body, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">${body}</g>`;
const rect = (x, y, w, h, fill, more = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${more}/>`;
const circle = (x, y, r, fill, more = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${more}/>`;
const path = (d, fill, more = '') => `<path d="${d}" fill="${fill}" ${more}/>`;
const CLAW = 'M0 0C36 80 40 220 -26 380C-46 250 -40 110 0 0Z';
const claws = (x, y, s, cls) => at(x, y, range(3, (i) => `<g transform="translate(${i * 120} ${[30, 0, 40][i]}) rotate(12)"><path class="slash ${cls}" style="--i:${i}" d="${CLAW}"/></g>`), s);

// ---------- A 山村 ----------
function village(day) {
  const c = day
    ? { sky: '#CFE3F2', far: '#A9C7DC', mid: '#7FA889', near: '#5C8C6B', ground: '#2F5A45', wall: '#FFF6E3', wall2: '#F3DDB4', roof: '#33475B', win: '#7C93A6', pine: '#274B3A' }
    : { sky: '#101B2D', far: '#1B2B45', mid: '#16243A', near: '#111D30', ground: '#0A1220', wall: '#2B3C58', wall2: '#243350', roof: '#0D1728', win: '#F7C548', pine: '#0A1424' };
  const house = (x, y, w, hh, i) => at(x, y, `${rect(0, -hh, w, hh + 40, i % 2 ? c.wall : c.wall2)}
    ${path(`M-14 ${-hh}L${w / 2} ${-hh - w * 0.55}L${w + 14} ${-hh}Z`, c.roof)}
    ${rect(w * 0.72, -hh - w * 0.52, 16, 40, c.roof)}
    ${day && i % 3 === 0 ? range(3, (k) => circle(w * 0.72 + 8, -hh - w * 0.52, 11, '#FFFFFF', `class="smoke" style="--i:${k + i}"`)) : ''}
    ${range(w > 90 ? 2 : 1, (k) => rect(w * (w > 90 ? 0.2 + k * 0.4 : 0.36), -hh * 0.7, 22, 28, c.win, `class="win" style="--i:${(i * 5 + k * 3) % 11}"`))}
    ${rect(w * 0.42, -24, 20, 64, c.roof)}`);
  const pine = (x, y, s, i) => at(x, y, `<g class="sway" style="--i:${i}">${path('M0 -210L46 -120H22L64 -50H32L78 30H-78L-32 -50H-64L-22 -120H-46Z', c.pine)}${rect(-9, 28, 18, 40, c.pine)}</g>`, s);
  return `${rect(0, 0, 1200, 1200, c.sky)}
    ${day ? '' : range(46, (i) => circle(rnd(i) * 1200, 20 + rnd(i, 2) * 380, 1.5 + rnd(i, 3) * 2.2, '#DCE6F5', `class="twinkle" style="--i:${i % 9}"`))}
    ${day ? `<g class="rise">${circle(820, 300, 88, '#FFC94D')}</g>` : ''}
    ${range(4, (i) => at(120 + i * 320, 150 + (i % 2) * 90, `<g class="drift" style="--i:${i}">${path('M-90 20A34 34 0 0 1 -48 -22A50 50 0 0 1 44 -24A36 36 0 0 1 92 20Z', day ? '#FFFFFF' : '#18263D')}</g>`))}
    ${path('M0 470L150 330L270 430L430 250L590 430L720 320L880 450L1040 290L1200 440V800H0Z', c.far)}
    ${path('M430 250L480 306L446 318L420 300L392 296Z M1040 290L1084 330L1050 344L1008 322Z', day ? '#FFFFFF' : '#2C4163')}
    ${path('M0 540Q180 420 400 520T800 500T1200 530V800H0Z', c.mid)}
    ${house(210, 585, 84, 70, 0)}${house(320, 570, 104, 96, 1)}${house(452, 588, 78, 66, 2)}${house(556, 566, 116, 112, 3)}${house(700, 586, 84, 72, 4)}${house(808, 570, 102, 92, 5)}${house(934, 588, 76, 62, 6)}
    ${path('M0 620Q300 560 620 604T1200 590V1200H0Z', c.near)}
    ${pine(150, 640, 1, 0)}${pine(252, 664, 0.66, 1)}${pine(1030, 640, 1.05, 2)}${pine(930, 668, 0.62, 3)}${pine(60, 668, 1.3, 4)}${pine(1140, 672, 1.3, 5)}
    ${path('M0 690Q340 640 640 672T1200 668V1200H0Z', c.ground)}
    ${day ? '' : claws(500, 265, 0.9, 'wolf-red')}`;
}

// ---------- B 森林裡的眼睛 ----------
function forest(day) {
  const c = day
    ? { sky: '#E4EFD9', back: '#C4D8B4', mid: '#8FB28A', front: '#3E6B52', ground: '#244A39', leaf: '#F2B632' }
    : { sky: '#0B1A15', back: '#12281F', mid: '#0E2019', front: '#050E0A', ground: '#040B08', leaf: '#12281F' };
  const trunk = (x, w, fill, i) => at(x, 0, `${path(`M${-w / 2} 0L${-w * 0.62} 640Q${-w} 690 ${-w * 1.5} 712H${w * 1.5}Q${w} 690 ${w * 0.62} 640L${w / 2} 0Z`, fill)}
    ${path(`M${w * 0.3} ${180 + rnd(i) * 160}q${w * 1.6} -20 ${w * 2.3} -110q-10 90 ${-w * 2.3} 160Z`, fill, i % 2 ? 'transform="scale(-1 1)"' : '')}`);
  const eyes = (x, y, s, i, cls = '') => at(x, y, `<g class="peek${cls ? ' stay' : ''}" style="--i:${i}"><g class="blink ${cls}" style="--i:${i}">
    ${[-30, 30].map((d) => `<g transform="translate(${d} 0) rotate(${d > 0 ? -10 : 10})"><path class="eye-white" d="M-24 0Q0 -24 24 0Q0 24 -24 0Z"/><circle class="pupil" r="8"/></g>`).join('')}</g></g>`, s);
  const canopy = (y, fill, n, r, a) => range(n, (i) => `<g class="sway-s" style="--i:${i + a}">${circle((i + 0.5) * (1200 / n), y - rnd(i, a) * 40, r + rnd(i, a + 1) * 30, fill)}</g>`);
  return `${rect(0, 0, 1200, 1200, c.sky)}
    ${range(9, (i) => trunk(60 + i * 138, 30, c.back, i))}
    ${canopy(10, c.back, 9, 100, 1)}
    ${range(6, (i) => trunk(130 + i * 200, 52, c.mid, i + 3))}
    ${canopy(-20, c.mid, 7, 110, 5)}
    ${day ? range(3, (i) => at(-80, 250 + i * 70, `<g class="fly" style="--i:${i}"><path class="flap" style="--i:${i}" d="M-34 -12Q-14 -20 0 0Q14 -20 34 -12Q14 -10 0 12Q-14 -10 -34 -12Z" fill="#244A39"/></g>`)) : `${eyes(332, 440, 0.8, 1)}${eyes(560, 420, 0.7, 3)}${eyes(832, 425, 0.8, 5)}${eyes(440, 520, 1.15, 0)}${eyes(735, 500, 1.25, 2, 'is-wolf')}${eyes(620, 610, 0.8, 4)}${eyes(240, 580, 1, 6)}${eyes(985, 575, 1, 7)}`}
    ${trunk(80, 110, c.front, 8)}${trunk(1120, 120, c.front, 11)}
    ${canopy(-60, c.front, 6, 130, 9)}
    ${range(day ? 14 : 0, (i) => at(180 + rnd(i) * 840, 60, `<g class="fall" style="--i:${i}"><path d="M0 -13Q15 0 0 13Q-15 0 0 -13Z" fill="${i % 3 ? c.leaf : '#5C8C6B'}"/></g>`))}
    ${range(26, (i) => at(i * 48, 690, `<g class="sway" style="--i:${i % 7}">${path('M-26 20Q-18 -30 -30 -58Q-4 -34 0 20Q4 -44 24 -70Q18 -20 28 20Z', c.ground)}</g>`))}
    ${rect(0, 700, 1200, 500, c.ground)}`;
}

// ---------- C 營火 ----------
function campfire(day) {
  const c = day
    ? { sky: '#F8E9CC', ring: ['#F4DDB2', '#F0D19B', '#ECC584'], ground: '#5A4636', log: '#3B2C22', shade: '#D9B988' }
    : { sky: '#17110E', ring: ['#241812', '#372215', '#54321A'], ground: '#0D0907', log: '#6B4226', shade: '#0D0907' };
  const coats = day ? ['#2F6F73', '#C98A2B', '#41557A', '#6D8C54', '#8A5A3C', '#33475B', '#B9A36B'] : ['#1D4447', '#6E4A17', '#26334B', '#3B4D2E', '#553622', '#1E2B39', '#655838'];
  const skin = day ? '#F6D3AE' : '#C9905C';
  const hats = ['M-34 -8Q-30 -56 0 -58Q30 -56 34 -8Z', 'M-52 -14H52L26 -22Q20 -62 0 -62Q-20 -62 -26 -22Z', '', 'M-36 -4Q-40 -50 0 -52Q40 -50 36 -4Q20 -26 0 -26Q-20 -26 -36 -4Z', 'M-30 -14L6 -86L32 -14Z'];
  const person = (x, y, s, i) => at(x, y, `<g class="breathe" style="--i:${i}">${path('M-78 120Q-74 26 0 22Q74 26 78 120Z', coats[i % coats.length])}
    ${circle(0, -4, 34, skin)}${hats[i % 5] ? path(hats[i % 5], coats[(i + 3) % coats.length]) : path('M-35 -2Q-36 -42 0 -42Q36 -42 35 -2Q0 -26 -35 -2Z', c.log)}
    <g class="blink" style="--i:${i}">${circle(-12, 0, 4, '#17110E')}${circle(12, 0, 4, '#17110E')}</g>
    ${day ? '' : `<g class="wolf-eyes">${[-12, 12].map((d) => `<circle class="wolf-red-on" cx="${d}" cy="0" r="7"/>`).join('')}</g>`}</g>`, s);
  const flame = (d, fill, i) => `<g class="flame" style="--i:${i}">${path(d, fill)}</g>`;
  return `${rect(0, 0, 1200, 1200, c.sky)}
    ${[430, 320, 210].map((r, i) => `<g class="glow" style="--i:${i}">${circle(600, 480, r, c.ring[i])}</g>`).join('')}
    ${day ? range(3, (i) => circle(600, 470, 20, '#FFFFFF', `class="smoke big" style="--i:${i}"`)) : range(20, (i) => circle(600 + (rnd(i) - 0.5) * 150, 450, 3 + rnd(i, 2) * 4, '#FFC24A', `class="spark" style="--i:${i};--x:${Math.round((rnd(i, 5) - 0.5) * 260)}px"`))}
    ${person(250, 470, 0.98, 0)}${person(384, 420, 0.86, 1)}${person(816, 420, 0.86, 3)}${person(950, 470, 0.98, 4)}
    ${path('M0 600Q600 520 1200 600V1200H0Z', c.ground)}
    <g transform="translate(600 616) scale(0.86)">
      ${path('M-120 -6L110 -46L118 -18L-112 22Z M120 -6L-110 -46L-118 -18L112 22Z', c.log)}
      ${day ? '' : flame('M0 10C-90 10 -104 -70 -62 -128C-56 -96 -40 -90 -34 -100C-46 -170 -8 -214 22 -248C16 -190 50 -178 58 -128C66 -140 68 -150 66 -164C104 -104 100 10 0 10Z', '#F07F1E', 0)
    + flame('M0 8C-60 8 -66 -50 -36 -92C-30 -70 -18 -70 -14 -80C-18 -120 2 -146 16 -164C14 -124 38 -112 40 -76C46 -82 48 -88 48 -96C70 -52 62 8 0 8Z', '#FFC24A', 1)
    + flame('M0 6C-32 6 -34 -30 -14 -58C-8 -44 2 -48 4 -84C28 -50 36 6 0 6Z', '#FFF3CF', 2)}
    </g>
    ${person(172, 572, 1.12, 5)}${person(1028, 572, 1.12, 6)}
    ${rect(0, 750, 1200, 450, c.ground)}`;
}

// ---------- D 皮影戲台 ----------
function theatre(day) {
  const c = day
    ? { wall: '#E9DFC9', screen: '#FFF7E0', ink: '#2A2420', cloth: '#17666B', cloth2: '#125359', trim: '#F0B93A', floor: '#6B4A32', floor2: '#5C3E29', pop: '#2F4BFF' }
    : { wall: '#0C1214', screen: '#E0A34A', ink: '#160F0A', cloth: '#0F4A4F', cloth2: '#0B3A3F', trim: '#C08A24', floor: '#22160E', floor2: '#1A100A', pop: '#FFE2A0' };
  const body = `${path('M-34 6L-58 150H58L34 6Z', c.ink)}${circle(0, -28, 32, c.ink)}`;
  const arm = (d, i) => `<g class="arm" style="--i:${i}">${path(d, c.ink)}</g>`;
  const cut = (d) => path(d, c.pop);
  const stick = rect(-3, 140, 6, 260, c.ink);
  const puppets = [
    `${stick}${body}${path('M-46 -44L0 -112L46 -44Z', c.ink)}${cut('M-20 70Q0 46 20 70Q0 94 -20 70Z')}${arm('M28 24L104 -18L110 -4L36 50Z', 0)}`,
    `${stick}${body}${path('M-62 -48H62L30 -58L12 -128L-26 -58Z', c.ink)}${cut('M-6 48H6V60L18 92H-18L-6 60Z')}${arm('M-28 24L-98 -30L-106 -16L-36 50Z', 1)}`,
    `${stick}${body}${path('M-34 -34Q-32 -72 0 -74Q32 -72 34 -34Z', c.ink)}${path('M38 20L94 34V86Q90 122 56 138Q28 118 24 84Z', c.ink)}${cut('M56 48L78 54V84Q76 104 58 114Q42 100 40 82Z')}`,
    `${stick}${body}${path('M-50 -40H50L28 -50L22 -74H-22L-28 -50Z', c.ink)}${arm('M-20 34L108 -30L114 -18L-10 56Z', 2)}${cut('M-14 74H14V84H-14Z')}`,
  ];
  const curtain = (flip) => `<g transform="${flip ? 'translate(1200 0) scale(-1 1)' : ''}"><g class="drape">${range(7, (i) => path(`M${i * 92 - 20} 0H${i * 92 + 74}Q${i * 92 + 84} 350 ${i * 92 + 74} 640Q${i * 92 + 27} 668 ${i * 92 - 20} 640Z`, i % 2 ? c.cloth : c.cloth2))}</g></g>`;
  return `${rect(0, 0, 1200, 1200, c.wall)}
    ${rect(190, 100, 820, 540, c.ink)}${rect(204, 114, 792, 512, c.screen)}
    <g class="lamp">${circle(600, 370, 210, day ? '#FFFFFF' : '#F0BC66')}</g>
    ${puppets.map((p, i) => at([330, 510, 690, 870][i], 410 + (i % 2) * 26, `<g class="puppet" style="--i:${i}">${p}</g>`, 1.1)).join('')}
    ${day ? '' : claws(500, 265, 0.88, 'wolf-red')}
    ${curtain(false)}${curtain(true)}
    ${range(13, (i) => path(`M${i * 96 - 24} 0H${i * 96 + 72}V84A48 40 0 0 1 ${i * 96 - 24} 84Z`, i % 2 ? c.cloth2 : c.cloth))}
    ${range(13, (i) => circle(i * 96 + 24, 128, 9, c.trim))}
    ${rect(0, 636, 1200, 26, c.trim)}${rect(0, 660, 1200, 540, c.floor)}
    ${range(6, (i) => rect(0, 742 + i * 84, 1200, 4, c.floor2))}`;
}

// ---------- E 幾何拼磚 ----------
function tiles(day) {
  const c = day
    ? { bg: '#FFFFFF', a: '#2F4BFF', b: '#111111', c: '#FFC61A', d: '#EDEDE8', ground: '#111111' }
    : { bg: '#000000', a: '#2F4BFF', b: '#FAFAF7', c: '#FFC61A', d: '#1D1D1D', ground: '#000000' };
  const S = 150;
  const kinds = [
    (x, y) => rect(0, 0, S, S, y) + path(`M0 0H${S}A${S} ${S} 0 0 1 0 ${S}Z`, x),
    (x, y) => rect(0, 0, S, S, y) + `<g class="blink" style="--i:${x.length + y.charCodeAt(2)}">${path('M8 75Q75 5 142 75Q75 145 8 75Z', x)}${circle(75, 75, 22, y)}</g>`,
    (x, y) => rect(0, 0, S, S, y) + range(3, (i) => rect(14 + i * 46, 0, 24, S, x)),
    (x, y) => rect(0, 0, S, S, y) + path(`M0 0H${S}L0 ${S}Z`, x),
    (x, y) => rect(0, 0, S, S, y) + path(`M0 0A75 75 0 0 0 ${S} 0Z M0 75A75 75 0 0 0 ${S} 75Z`, x),
    (x, y) => rect(0, 0, S, S, y) + circle(75, 75, 54, x) + circle(75, 75, 24, y),
    (x, y) => rect(0, 0, S, S, y) + range(9, (i) => circle(30 + (i % 3) * 45, 30 + Math.floor(i / 3) * 45, 10, x)),
  ];
  const pairs = [[c.b, c.d], [c.a, c.b], [c.d, c.a], [c.c, c.d], [c.b, c.a], [c.d, c.b], [c.b, c.c], [c.a, c.d]];
  // 橫的 8 格、直的 4 格半，底邊剛好在 675
  return `${rect(0, 0, 1200, 1200, c.bg)}
    ${range(40, (i) => { const col = i % 8; const row = Math.floor(i / 8); const k = Math.floor(rnd(i, 7) * 7); const [x, y] = pairs[Math.floor(rnd(i, 4) * 8)];
    return `<g transform="translate(${col * S} ${row * S - 75})"><g class="tile" style="--i:${col + row};--t:${i % 13};--q:${Math.floor(rnd(i, 9) * 4)}">${kinds[k](x, y)}</g>${day ? '' : `<g class="tile-wolf" style="--i:${col + row}"><rect class="wolf-fill" width="${S}" height="${S}"/>${i % 3 ? path('M28 10Q50 70 30 140Q14 70 28 10Z M75 10Q97 70 77 140Q61 70 75 10Z M122 10Q144 70 124 140Q108 70 122 10Z', '#000000') : path('M8 75Q75 5 142 75Q75 145 8 75Z', '#FFFFFF') + '<circle class="wolf-fill" cx="75" cy="75" r="22"/>'}</g>`}</g>`; })}
    ${rect(0, 675, 1200, 525, c.ground)}`;
}

export const STYLES = [
  { id: 'A', name: '山村', draw: village, ground: ['#0A1220', '#2F5A45'] },
  { id: 'B', name: '森林的眼睛', draw: forest, ground: ['#040B08', '#244A39'] },
  { id: 'C', name: '圍著營火', draw: campfire, ground: ['#0D0907', '#5A4636'] },
  { id: 'D', name: '皮影戲台', draw: theatre, ground: ['#22160E', '#6B4A32'] },
  { id: 'E', name: '幾何拼磚', draw: tiles, ground: ['#000000', '#111111'] },
];

export const svg = (style, day) => `<svg viewBox="0 0 1200 1200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${style.draw(day)}</svg>`;
