// 絵はすべてコード製の SVG。画像ファイルは持たない。
// 盤全体で 1 枚の猫の絵（sceneSvg）を描き、タイルは その一部を切り出して見せる（CSS の background-position）。
// 絵の違いは 形（耳・しっぽ・小物・散らした飾り）と、マスごとの目印（形のちがう小さな絵。となりと同じ形にしない）で見分けられる。色だけに頼らない。
import { mulberry32, hash2 } from '../rng.ts';

interface Fur {
  fur: string;
  dark: string;
  belly: string;
  eye: string;
  patch?: string;
}
const FURS: Fur[] = [
  { fur: '#f2a65a', dark: '#c9772e', belly: '#fde3c0', eye: '#3b2a1c' },
  { fur: '#a2adbd', dark: '#6f7b8d', belly: '#e9eef5', eye: '#2c3340' },
  { fur: '#f8f4ee', dark: '#d7cbbd', belly: '#ffffff', eye: '#3b3a4a' },
  { fur: '#58505f', dark: '#352f3c', belly: '#7a7287', eye: '#ffd54a' },
  { fur: '#fbefdc', dark: '#c9772e', belly: '#ffffff', eye: '#3b2a1c', patch: '#4a4452' },
];

interface Bg {
  top: string;
  bottom: string;
  ground: string;
  ground2: string;
  deco: string[];
  night?: boolean;
}
const BGS: Bg[] = [
  { top: '#bfe3ff', bottom: '#eaf7ff', ground: '#9fd88a', ground2: '#82c26f', deco: ['#ffffff', '#ff9fb8', '#ffe16b', '#b8a6ff'] },
  { top: '#ffcf9e', bottom: '#ffb5a8', ground: '#e6a066', ground2: '#cf8650', deco: ['#fff1c9', '#ff8c6b', '#ffd36b', '#ffffff'] },
  { top: '#c9f2df', bottom: '#eafaf3', ground: '#7fcba0', ground2: '#63b585', deco: ['#ffffff', '#5fc7a0', '#ffe16b', '#9ad6ff'] },
  { top: '#3b3870', bottom: '#6b5fa8', ground: '#4a4885', ground2: '#3c3a70', deco: ['#ffe58a', '#ffffff', '#b8a6ff', '#ffb3d1'], night: true },
  { top: '#a9e2f3', bottom: '#d9f4fb', ground: '#f0dfa6', ground2: '#e0cb86', deco: ['#ffffff', '#ff9f8a', '#5ec1d9', '#ffe16b'] },
  { top: '#ffe5b8', bottom: '#ffd0a0', ground: '#c98a4b', ground2: '#b3743a', deco: ['#e0612b', '#f2a33a', '#a04a1e', '#fff1c9'] },
  { top: '#dfeafa', bottom: '#f7fbff', ground: '#ffffff', ground2: '#e3edf8', deco: ['#ffffff', '#9ec5f0', '#c9d9f2', '#ffb3d1'] },
  { top: '#ffd3ee', bottom: '#d5e3ff', ground: '#ffe58a', ground2: '#ffd35e', deco: ['#ff7aa8', '#5ec1ff', '#ffe16b', '#9be39b'] },
];

const f = (n: number): string => String(Math.round(n * 10) / 10);

const star = (x: number, y: number, r: number): string => {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push(`${f(x + Math.cos(a) * rr)},${f(y + Math.sin(a) * rr)}`);
  }
  return pts.join(' ');
};


/**
 * 目印（ランドマーク）。どのマスにも 1 つずつ、形のちがう大きめの絵を置く。
 * 空の高さのマスは空のもの、地面の高さのマスは地面のものから、となりどうしが同じ形・同じ色にならないように選ぶ。
 * 形に上下があるので、向きのある面（むき）でも どちらが上か分かる。
 */
const INK = '#3b2a4a';
const LM_COL = ['#ff6b8a', '#ffb02e', '#7a63e0', '#2fb5a3', '#ef5b3a', '#4aa3ff'];
const sw = `stroke="${INK}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"`;
const SKY_LM: ((c: string) => string)[] = [
  (c) => `<ellipse cx="0" cy="-6" rx="11" ry="13" fill="${c}" ${sw}/><path d="M0 7 l-3 4 h6 z" fill="${c}" ${sw}/><path d="M0 11 q-5 6 0 11 q5 5 0 10" fill="none" ${sw}/>`, // 風船
  (c) => `<polygon points="0,-16 11,-2 0,12 -11,-2" fill="${c}" ${sw}/><path d="M0 -16 V12 M-11 -2 H11" ${sw} fill="none"/><path d="M0 12 q-7 6 0 11 q7 5 0 10" fill="none" ${sw}/>`, // たこ
  (c) => `<polygon points="${star(0, 0, 15)}" fill="${c}" ${sw}/>`, // 星
  (c) => `<path d="M0 12 C-18 -2 -12 -16 0 -8 C12 -16 18 -2 0 12 Z" fill="${c}" ${sw}/>`, // ハート
  (c) => `<circle r="8" fill="${c}" ${sw}/>${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<path d="M0 -12 V-17" ${sw} transform="rotate(${i * 45})"/>`).join('')}`, // 太陽
  (c) => `<path d="M6 -15 A15 15 0 1 0 12 8 A11 11 0 1 1 6 -15 Z" fill="${c}" ${sw}/>`, // 三日月
  (c) => `<polygon points="-16,2 16,-10 6,12 0,4 -6,10" fill="${c}" ${sw}/><path d="M16 -10 L0 4" ${sw} fill="none"/>`, // 紙ひこうき
  (c) => `<path d="M-16 -2 Q-8 -14 0 -2 Q8 -14 16 -2" fill="none" stroke="${c}" stroke-width="6" stroke-linecap="round"/><path d="M-16 -2 Q-8 -14 0 -2 Q8 -14 16 -2" fill="none" ${sw} opacity="0.55"/>`, // とり
  (c) => `<ellipse cx="-8" cy="-4" rx="8" ry="11" fill="${c}" ${sw} transform="rotate(-25 -8 -4)"/><ellipse cx="8" cy="-4" rx="8" ry="11" fill="${c}" ${sw} transform="rotate(25 8 -4)"/><rect x="-2" y="-8" width="4" height="20" rx="2" fill="${INK}"/>`, // ちょうちょ
];
const GROUND_LM: ((c: string) => string)[] = [
  (c) => `<rect x="-3" y="2" width="6" height="14" fill="#9a6a3a" ${sw}/><circle cy="-6" r="13" fill="${c}" ${sw}/>`, // 木
  (c) => `<rect x="-4" y="0" width="8" height="14" rx="2" fill="#fff6e0" ${sw}/><path d="M-16 2 A16 14 0 0 1 16 2 Z" fill="${c}" ${sw}/><circle cx="-6" cy="-4" r="2.2" fill="#fff"/><circle cx="5" cy="-6" r="2.2" fill="#fff"/>`, // きのこ
  (c) => `<path d="M-8 18 V-16" ${sw} fill="none"/><polygon points="-8,-16 14,-9 -8,-2" fill="${c}" ${sw}/>`, // はた
  (c) => `<path d="M0 4 V18" stroke="#3e9b4f" stroke-width="3.4" stroke-linecap="round"/>${[0, 1, 2, 3, 4].map((i) => `<ellipse cy="-8" rx="5.5" ry="8" fill="${c}" ${sw} transform="rotate(${i * 72} 0 -1) translate(0 0)"/>`).join('')}<circle cy="-1" r="4.2" fill="#ffe16b" ${sw}/>`, // はな
  (c) => `<path d="M0 -4 V16 q0 4 -4 4" fill="none" ${sw}/><path d="M-17 -2 A17 15 0 0 1 17 -2 Q8 -6 0 -2 Q-8 -6 -17 -2 Z" fill="${c}" ${sw}/>`, // かさ
  (c) => `<rect x="-13" y="-2" width="26" height="18" fill="#fff6e0" ${sw}/><polygon points="-16,-2 0,-16 16,-2" fill="${c}" ${sw}/><rect x="-3" y="6" width="6" height="10" fill="#9a6a3a" ${sw}/>`, // いえ
  (c) => `<rect x="-4" y="-14" width="8" height="30" rx="4" fill="${c}" ${sw}/><path d="M-4 2 H-11 V-6 M4 -2 H11 V-10" fill="none" stroke="${c}" stroke-width="6" stroke-linecap="round"/><path d="M-4 2 H-11 V-6 M4 -2 H11 V-10" fill="none" ${sw} opacity="0.55"/>`, // サボテン
  (c) => `<path d="M-14 14 L-6 -10 L2 4 L8 -4 L16 14 Z" fill="${c}" ${sw}/>`, // やま
];

/** マスごとに目印を選ぶ（となり・うえ・ひだりと同じ形・同じ色にしない） */
function landmarks(cols: number, rows: number, gy: number, rnd: () => number): string {
  const H = rows * 100;
  const kind: number[] = [];
  const col: number[] = [];
  let out = '';
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const sky = (r + 0.5) * 100 < Math.min(gy - 8, H);
      const pool = sky ? SKY_LM : GROUND_LM;
      const near = [c > 0 ? i - 1 : -1, r > 0 ? i - cols : -1];
      const base = sky ? 0 : 100;
      let k = Math.floor(rnd() * pool.length);
      for (let tries = 0; tries < 20 && near.some((j) => j >= 0 && kind[j] === base + k); tries++) k = (k + 1) % pool.length;
      let cc = Math.floor(rnd() * LM_COL.length);
      for (let tries = 0; tries < 20 && near.some((j) => j >= 0 && col[j] === cc); tries++) cc = (cc + 1) % LM_COL.length;
      kind.push(base + k);
      col.push(cc);
      const x = c * 100 + 50 + (rnd() - 0.5) * 22;
      const y = r * 100 + 50 + (rnd() - 0.5) * 22;
      out += `<g transform="translate(${f(x)} ${f(y)}) scale(1.35)" style="filter:drop-shadow(0 0 2px #fff) drop-shadow(0 0 1px #fff)">${pool[k]!(LM_COL[cc]!)}</g>`;
    }
  return out;
}

/** 猫（すわった正面。120×120 の枠の中） */
function cat(fur: Fur, pose: number): string {
  const { fur: c, dark: d, belly: b, eye: e } = fur;
  const ear = '#f6b3b3';
  const tail =
    pose % 2 === 0
      ? `<path d="M82 100 C112 100 116 70 100 62" fill="none" stroke="${c}" stroke-width="9" stroke-linecap="round"/><path d="M100 62 C97 59 95 57 94 55" fill="none" stroke="${d}" stroke-width="9" stroke-linecap="round"/>`
      : `<path d="M82 102 C108 110 118 90 112 72" fill="none" stroke="${c}" stroke-width="9" stroke-linecap="round"/><circle cx="112" cy="70" r="5" fill="${d}"/>`;
  const patch = fur.patch ? `<path d="M34 34 L56 30 L50 52 L34 56 Z" fill="${fur.patch}" opacity="0.9"/><ellipse cx="82" cy="88" rx="11" ry="14" fill="#f2a65a" opacity="0.95"/>` : '';
  return `
  ${tail}
  <ellipse cx="60" cy="88" rx="27" ry="27" fill="${c}"/>
  <ellipse cx="60" cy="94" rx="15" ry="18" fill="${b}"/>
  <path d="M40 76 q-2 -6 2 -10 M80 76 q2 -6 -2 -10" stroke="${d}" stroke-width="2.4" fill="none" stroke-linecap="round"/>
  <ellipse cx="50" cy="112" rx="9" ry="5.6" fill="${b}" stroke="${d}" stroke-width="1.2"/>
  <ellipse cx="70" cy="112" rx="9" ry="5.6" fill="${b}" stroke="${d}" stroke-width="1.2"/>
  <polygon points="33,40 36,14 56,30" fill="${c}"/><polygon points="87,40 84,14 64,30" fill="${c}"/>
  <polygon points="38,34 39,21 50,30" fill="${ear}"/><polygon points="82,34 81,21 70,30" fill="${ear}"/>
  <ellipse cx="60" cy="52" rx="29" ry="24" fill="${c}"/>
  ${patch}
  <path d="M60 31 v8 M52 32 l2 7 M68 32 l-2 7" stroke="${d}" stroke-width="2.4" stroke-linecap="round"/>
  <ellipse cx="49" cy="52" rx="4.4" ry="5.4" fill="${e}"/><ellipse cx="71" cy="52" rx="4.4" ry="5.4" fill="${e}"/>
  <circle cx="50.6" cy="50.2" r="1.6" fill="#fff"/><circle cx="72.6" cy="50.2" r="1.6" fill="#fff"/>
  <ellipse cx="42" cy="62" rx="5" ry="3.2" fill="#ff9fb0" opacity="0.55"/><ellipse cx="78" cy="62" rx="5" ry="3.2" fill="#ff9fb0" opacity="0.55"/>
  <path d="M57 58 h6 l-3 3.4 z" fill="#e8798a"/>
  <path d="M60 61.4 q-3 4 -7 2 M60 61.4 q3 4 7 2" stroke="${d}" stroke-width="1.6" fill="none" stroke-linecap="round"/>
  <path d="M30 56 l-12 -3 M30 61 l-13 2 M90 56 l12 -3 M90 61 l13 2" stroke="${d}" stroke-width="1.2" stroke-linecap="round"/>`;
}

/** 小物（猫のそば）。形で見分けられるように 4 種 */
function prop(kind: number, bg: Bg): string {
  if (kind === 0) {
    // 毛糸玉
    return `<g transform="translate(14 96)"><circle cx="0" cy="0" r="11" fill="#e8798a"/><path d="M-9 -4 q9 6 18 -2 M-10 2 q10 7 20 0 M-6 8 q7 3 13 -2" stroke="#fff" stroke-width="1.5" fill="none" opacity="0.85"/><path d="M11 3 C22 8 26 14 34 12" stroke="#e8798a" stroke-width="2.2" fill="none" stroke-linecap="round"/></g>`;
  }
  if (kind === 1) {
    // さかな
    return `<g transform="translate(10 98)"><ellipse cx="9" cy="0" rx="13" ry="7" fill="#7cc3ea"/><polygon points="22,0 32,-7 32,7" fill="#5aa8d4"/><circle cx="3" cy="-1.5" r="1.6" fill="#243b53"/><path d="M10 -6 q4 6 0 12" stroke="#fff" stroke-width="1.4" fill="none" opacity="0.8"/></g>`;
  }
  if (kind === 2) {
    // はな
    const petals = [0, 72, 144, 216, 288].map((a) => `<ellipse cx="0" cy="-6.5" rx="3.8" ry="6" fill="#ff9fb8" transform="rotate(${a})"/>`).join('');
    return `<g transform="translate(106 92)"><path d="M0 4 v22" stroke="#6bbf59" stroke-width="2.4"/><path d="M0 16 q8 -2 9 -9" stroke="#6bbf59" stroke-width="2" fill="none"/>${petals}<circle r="3.4" fill="#ffe16b"/></g>`;
  }
  if (kind === 3) {
    // ねずみ
    return `<g transform="translate(104 100)"><ellipse cx="0" cy="0" rx="10" ry="6.4" fill="#b9b2c4"/><circle cx="-8" cy="-5" r="3.4" fill="#b9b2c4"/><circle cx="-5" cy="-6.6" r="3" fill="#d9d3e3"/><circle cx="-9.6" cy="-1" r="1.1" fill="#3b3a4a"/><circle cx="-12" cy="0.4" r="1.2" fill="#e8798a"/><path d="M10 0 q9 2 12 -6" stroke="#e8c2cc" stroke-width="1.8" fill="none" stroke-linecap="round"/></g>`;
  }
  // 鈴
  return `<g transform="translate(106 98)"><circle r="8" fill="#ffd54a" stroke="#d9a21b" stroke-width="1.4"/><path d="M-8 1 h16" stroke="#d9a21b" stroke-width="1.2"/><circle cx="0" cy="4" r="1.6" fill="#d9a21b"/><path d="M0 -8 q-4 -8 -12 -6" stroke="#e8798a" stroke-width="2" fill="none"/></g>`;
}

/**
 * 盤全体の絵。idx = 面の通し番号（0〜39）。ワールド（idx/5）で背景、面（idx%5）で毛並み・小物・ポーズが変わる。
 * viewBox は (cols*100) × (rows*100)。中央に 120×120 の猫を置き、まわりは散らした飾りで埋める
 * （どのタイルにも ちがう飾りがあるので、絵の場所が見分けられる）。
 */
export function sceneSvg(idx: number, cols: number, rows: number, marks = true): string {
  const W = cols * 100;
  const H = rows * 100;
  const world = Math.floor(idx / 5) % 8;
  const li = idx % 5;
  const bg = BGS[world]!;
  const fur = FURS[li]!;
  const rnd = mulberry32(hash2(idx + 1, cols * 10 + rows));
  const s = (Math.min(W, H) / 120) * 0.92;
  const gy = H * 0.74;
  let deco = '';
  const count = cols * rows * 9;
  for (let i = 0; i < count; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const col = bg.deco[Math.floor(rnd() * bg.deco.length)]!;
    const k = Math.floor(rnd() * 4);
    const r = 2.2 + rnd() * 3.8;
    if (k === 0) deco += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${col}" opacity="0.85"/>`;
    else if (k === 1) deco += `<polygon points="${star(x, y, r * 1.5)}" fill="${col}" opacity="0.9"/>`;
    else if (k === 2) deco += `<rect x="${f(x - r)}" y="${f(y - r)}" width="${f(r * 2)}" height="${f(r * 2)}" rx="1.2" fill="${col}" opacity="0.8" transform="rotate(${Math.floor(rnd() * 90)} ${f(x)} ${f(y)})"/>`;
    else deco += `<path d="M${f(x - r * 1.4)} ${f(y)} q${f(r * 1.4)} ${f(-r * 2)} ${f(r * 2.8)} 0" stroke="${col}" stroke-width="1.6" fill="none" stroke-linecap="round" opacity="0.9"/>`;
  }
  // 雲（夜は月）
  let sky = '';
  for (let i = 0; i < Math.max(2, cols); i++) {
    const x = ((i + 0.3 + rnd() * 0.4) * W) / Math.max(2, cols);
    const y = H * (0.1 + rnd() * 0.22);
    sky += bg.night
      ? i === 0
        ? `<circle cx="${f(x)}" cy="${f(y)}" r="16" fill="#fff4c2"/><circle cx="${f(x + 6)}" cy="${f(y - 3)}" r="14" fill="${bg.top}"/>`
        : ''
      : `<g fill="#ffffff" opacity="0.92"><ellipse cx="${f(x)}" cy="${f(y)}" rx="22" ry="8"/><ellipse cx="${f(x - 10)}" cy="${f(y - 6)}" rx="11" ry="8"/><ellipse cx="${f(x + 8)}" cy="${f(y - 8)}" rx="13" ry="9"/></g>`;
  }
  const hills = `<path d="M0 ${f(gy)} Q${f(W * 0.25)} ${f(gy - 18)} ${f(W * 0.5)} ${f(gy)} T${f(W)} ${f(gy)} V${H} H0 Z" fill="${bg.ground}"/><path d="M0 ${f(gy + 14)} Q${f(W * 0.3)} ${f(gy + 2)} ${f(W * 0.62)} ${f(gy + 14)} T${f(W)} ${f(gy + 10)} V${H} H0 Z" fill="${bg.ground2}"/>`;
  const lms = marks ? landmarks(cols, rows, gy, mulberry32(hash2(idx + 7, cols * 10 + rows))) : '';
  const catG = `<g transform="translate(${f(W / 2 - 60 * s)} ${f(H / 2 - 62 * s)}) scale(${f(s)})">${prop(li, bg)}${cat(fur, li)}</g>`;
  const lg = `g${idx}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="none"><defs><linearGradient id="${lg}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg.top}"/><stop offset="1" stop-color="${bg.bottom}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#${lg})"/>${sky}${hills}${deco}${lms}${catG}</svg>`;
}

export const svgUri = (svg: string): string => `url('data:image/svg+xml;utf8,${encodeURIComponent(svg).replace(/'/g, '%27')}')`;

/** 盤の絵を data URI にする（面ごとに 1 回だけ作る） */
export function sceneUri(idx: number, cols: number, rows: number): string {
  return svgUri(sceneSvg(idx, cols, rows));
}

/** 右まわり・左まわりの矢印（点の中に入れる。線だけで描く） */
export function arrowSvg(dir: 1 | -1, size = 18, stroke = '#fff'): string {
  const path = dir === 1 ? 'M12 4.6 a7.4 7.4 0 1 1 -7.1 5.4' : 'M12 4.6 a7.4 7.4 0 1 0 7.1 5.4';
  const head = dir === 1 ? 'M6.5 13.8 L4.9 10 L1.5 12.4' : 'M17.5 13.8 L19.1 10 L22.5 12.4';
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="${stroke}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/><path d="${head}"/></svg>`;
}

/** ピン（動かないタイルの印。形でわかる） */
export const pinSvg = (): string =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="9" r="5.2" fill="#e5586b" stroke="#fff" stroke-width="1.6"/><path d="M12 14 v7" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/><path d="M12 14 v7" stroke="#8a93a6" stroke-width="1.8" stroke-linecap="round"/></svg>`;

/** ずらしの矢印（▲▼◀▶）。dir: 0 上 1 右 2 下 3 左 */
export function slideSvg(dir: 0 | 1 | 2 | 3): string {
  const rot = [0, 90, 180, 270][dir]!;
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="rotate(${rot} 12 12)"><path d="M12 5 L19 15 H5 Z" fill="#fff" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></g></svg>`;
}

/** アプリのアイコン: 猫の顔を 2×2 に切って、まんなかにくるくる矢印 */
export function iconSvg(): string {
  const scene = sceneSvg(0, 2, 2, false).replace(/<svg[^>]*>/, '').replace('</svg>', '');
  const K = 0.41; // 100 のマスを 41px に
  const at = [
    [8, 8, 0, 0],
    [51, 8, 1, 0],
    [8, 51, 0, 1],
    [51, 51, 1, 1],
  ] as const;
  const clips = at.map(([x, y], i) => `<clipPath id="ic${i}"><rect x="${x}" y="${y}" width="41" height="41" rx="7"/></clipPath>`).join('');
  const uses = at
    .map(([x, y, c, r], i) => `<g clip-path="url(#ic${i})"><use href="#icscene" transform="translate(${f(x - c * 100 * K)} ${f(y - r * 100 * K)}) scale(${K})"/></g>`)
    .join('');
  return `<defs><g id="icscene">${scene}</g>${clips}</defs><rect width="100" height="100" rx="22" fill="#f6f5ef"/>${uses}
  <circle cx="50" cy="50" r="17" fill="#9179d1" stroke="#f6f5ef" stroke-width="4"/>
  <g transform="translate(36 36) scale(1.17)" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.6 a7.4 7.4 0 1 1 -7.1 5.4"/><path d="M6.5 13.8 L4.9 10 L1.5 12.4"/></g>`;
}
