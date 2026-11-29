// くるくるにゃんこ の中身。盤・動かし方・状態の更新。画面にも検証にも同じものを使う。
//
// 盤は rows × cols のマス。各マスにはタイルが 1 枚あり、タイルは「絵のどの場所か（piece）」と「向き（o = 0..3）」を持つ。
// 状態は Uint8Array（長さ n）で、マス i のタイル = piece * 4 + o。ゴールは「マス k に piece k・向き 0」。
// 動かし方（Move）は「マス i のタイルがマス to[i] へ行き、向きが dr[i] だけ（右まわりに 90° 単位で）増える」という置換。

export type MoveDef =
  | { t: 'rot'; r: number; c: number; s: 2 | 3; d: 1 | -1 } // 左上 (r,c) の s×s を回す。d=1 右まわり
  | { t: 'row'; r: number; d: 1 | -1 } // r 行を 1 マス ずらす。d=1 右へ
  | { t: 'col'; c: number; d: 1 | -1 }; // c 列を 1 マス ずらす。d=1 下へ

export interface LevelDef {
  id: string;
  rows: number;
  cols: number;
  orient: boolean; // タイルに向きがあるか（回すと絵も回る）
  fixed: number[]; // 動かないマス
  moves: MoveDef[];
  start: number[]; // はじめの状態
  par: number; // 最少手数（ソルバーで確認済み）
  kind: string;
  scene: number;
}

export interface Mv {
  def: MoveDef;
  to: Int16Array;
  dr: Uint8Array;
  invTo: Int16Array;
  invDr: Uint8Array;
  /** この動かしで位置か向きが変わるマス */
  cells: number[];
  /** 押す場所（マス単位。左上が 0,0）。rot のとき中心点。row/col は null */
  x: number;
  y: number;
}

export interface Compiled {
  rows: number;
  cols: number;
  n: number;
  orient: boolean;
  fixed: boolean[];
  mvs: Mv[];
  goal: Uint8Array;
  start: Uint8Array;
  /** 1 回の動かしで変わるマスの最大数 */
  maxTouch: number;
}

export function compileMove(def: MoveDef, rows: number, cols: number, orient: boolean): Mv {
  const n = rows * cols;
  const to = new Int16Array(n);
  const dr = new Uint8Array(n);
  for (let i = 0; i < n; i++) to[i] = i;
  let x = -1;
  let y = -1;
  if (def.t === 'rot') {
    const { r, c, s, d } = def;
    for (let i = 0; i < s; i++)
      for (let j = 0; j < s; j++) {
        const from = (r + i) * cols + (c + j);
        // 右まわり: (i,j) → (j, s-1-i)。左まわり: (i,j) → (s-1-j, i)
        const [ti, tj] = d === 1 ? [j, s - 1 - i] : [s - 1 - j, i];
        to[from] = (r + ti) * cols + (c + tj);
        dr[from] = orient ? (d === 1 ? 1 : 3) : 0;
      }
    x = c + s / 2;
    y = r + s / 2;
  } else if (def.t === 'row') {
    for (let j = 0; j < cols; j++) to[def.r * cols + j] = def.r * cols + ((j + def.d + cols) % cols);
  } else {
    for (let i = 0; i < rows; i++) to[i * cols + def.c] = ((i + def.d + rows) % rows) * cols + def.c;
  }
  const invTo = new Int16Array(n);
  const invDr = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    invTo[to[i]!] = i;
    invDr[to[i]!] = (4 - dr[i]!) & 3;
  }
  const cells: number[] = [];
  for (let i = 0; i < n; i++) if (to[i] !== i || dr[i] !== 0) cells.push(i);
  return { def, to, dr, invTo, invDr, cells, x, y };
}

export function compile(def: LevelDef): Compiled {
  const n = def.rows * def.cols;
  const mvs = def.moves.map((m) => compileMove(m, def.rows, def.cols, def.orient));
  const goal = new Uint8Array(n);
  for (let i = 0; i < n; i++) goal[i] = i * 4;
  const fixed = new Array<boolean>(n).fill(false);
  for (const f of def.fixed) fixed[f] = true;
  return {
    rows: def.rows,
    cols: def.cols,
    n,
    orient: def.orient,
    fixed,
    mvs,
    goal,
    start: Uint8Array.from(def.start),
    maxTouch: Math.max(1, ...mvs.map((m) => m.cells.length)),
  };
}

/** 動かしを 1 回かける（inverse なら逆向き）。新しい配列を返す。 */
export function applyMv(s: Uint8Array, m: Mv, inverse = false): Uint8Array {
  const to = inverse ? m.invTo : m.to;
  const dr = inverse ? m.invDr : m.dr;
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const v = s[i]!;
    out[to[i]!] = (v & ~3) | ((v + dr[i]!) & 3);
  }
  return out;
}

export const keyOf = (s: Uint8Array): string => String.fromCharCode.apply(null, s as unknown as number[]);

export function isSolved(s: Uint8Array, goal: Uint8Array): boolean {
  for (let i = 0; i < s.length; i++) if (s[i] !== goal[i]) return false;
  return true;
}

/** ゴールと違うマスの数 */
export function misplaced(s: Uint8Array, goal: Uint8Array): number {
  let k = 0;
  for (let i = 0; i < s.length; i++) if (s[i] !== goal[i]) k++;
  return k;
}

/** ★: めやす以内で 3、めやすの 1.5 倍 + 1 以内で 2、あとは 1 */
export function starsOf(moves: number, par: number): 1 | 2 | 3 {
  if (moves <= par) return 3;
  if (moves <= Math.ceil(par * 1.5) + 1) return 2;
  return 1;
}

/** 解の手順（動かしの番号列）を、はじめの状態へ順にかけたときの状態 */
export function replay(C: Compiled, seq: number[], from: Uint8Array = C.start): Uint8Array {
  let s = from;
  for (const m of seq) s = applyMv(s, C.mvs[m]!);
  return s;
}

export interface WorldConf {
  name: string;
  teach: string;
}
export const WORLD_CONF: WorldConf[] = [
  { name: 'まわす', teach: '点を タップすると、まわりの 4 マスが 右まわりに くるっと まわるよ' },
  { name: 'ぎゃくまわり', teach: '↺ の点は 左まわり。↻ と ↺ を よく 見わけよう' },
  { name: 'よこずらし', teach: '◀ ▶ を おすと、1 行が まるごと よこに ずれるよ' },
  { name: 'たてずらし', teach: '▲ ▼ を おすと、1 列が まるごと たてに ずれるよ' },
  { name: 'おおまわり', teach: '大きな 輪の 点は 3×3 の 9 マスを まとめて まわす' },
  { name: 'ピンどめ', teach: 'ピンの タイルは うごかない。ピンを ふくむ 点は ないよ' },
  { name: 'むき', teach: 'まわすと 絵も いっしょに まわる。数字の むきで たしかめよう' },
  { name: 'ぜんぶ', teach: 'ここまでの しかけが ぜんぶ まざるよ。ゆっくり 手順を 考えよう' },
];

/** 面の番号 "3-2" → 0 始まりのワールド番号 */
export const worldIndexOf = (id: string): number => Number(id.split('-')[0]) - 1;
