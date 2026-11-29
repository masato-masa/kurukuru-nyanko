// 全面の監査。  npm test   （--quick で でたらめ試行を減らす）
//
//  A 構造      40 面（8 ワールド × 5）・盤 2×3〜5×5・タイルは重複なし・ピンは元の場所・向きは orient の面だけ・
//              どのマスも動かせる（ピン以外）・押す点どうしは 1 マス以上はなれている
//  B 解の存在  はじめの状態はゴールではなく、記録した par の手でゴールへ行ける
//  C par       実装 1（src/solver.ts の双方向 BFS）と、実装 2（この中の IDA*。動かしを定義から別に書き起こし、
//              タイルごとの最短手数の表と「1 手で動くタイル数の上限」から作った許容的な見つもりを使う）が、
//              記録した par と一致する。IDA* は par − 1 手以内に解が無いことも示す。
//  D 動かし    src/logic.ts の置換と、この中で別に書いた動かしが、でたらめな状態で一致する
//  E ヒント    はじめの状態と、でたらめに崩した状態から、ヒント（最短の次の 1 手）を辿ると、毎手 最少手数が 1 ずつ減って必ず解ける
//  E2 遠いヒント  最短が見つからないほど遠い状態（でたらめに 14 手崩す）でも、ヒントが毎回 次の 1 手を出し、辿れば必ず解ける（呼び出し 1 回あたりの時間も測る）
//  F 単調      ワールド内で 盤のマス数・par が減らない
//  G 新要素    各ワールドの 1 面目に そのワールドの新しい動かしがある
//  H 手筋      near はずれ ≤ 規定、boss はずれ 6 割以上、2〜5 面目は chain/near/boss/rand（1 面目だけ learn・par 1）
//  I でたらめ  でたらめに押したときの成功率（ワールド別）
//  J 再現      生成器を回し直すと levels.json と一致
import { readFileSync } from 'node:fs';
import { applyMv, compile, isSolved, misplaced, starsOf, type Compiled, type LevelDef, type MoveDef } from '../src/logic.ts';
import { distance, hintPlan, solve } from '../src/solver.ts';
import { mulberry32 } from '../src/rng.ts';
import { SPECS, buildAll, toJson } from './gen-levels.ts';
import { exactRate, monteCarlo } from './rates.ts';

const quick = process.argv.includes('--quick');
const data = JSON.parse(readFileSync(new URL('../src/levels.json', import.meta.url), 'utf8')) as { name: string; levels: LevelDef[] }[];
let fails = 0;
const fail = (m: string): void => {
  fails++;
  console.log('  NG:', m);
};
const check = (c: boolean, m: string): void => {
  if (!c) fail(m);
};
const levels = data.flatMap((w) => w.levels);
check(data.length === 8 && data.every((w) => w.levels.length === 5), '8 ワールド × 5 面');
check(levels.length === 40, '全 40 面');

// ---------------------------------------------------------------- 実装 2: 動かしを定義から別に書く
/** 盤を 2 次元の配列に起こして動かす（logic.ts の置換表は使わない） */
function applyDef(state: number[], def: MoveDef, rows: number, cols: number, orient: boolean): number[] {
  const g: number[][] = [];
  for (let r = 0; r < rows; r++) g.push(state.slice(r * cols, (r + 1) * cols));
  const out = g.map((row) => row.slice());
  const turn = (v: number, k: number): number => (orient ? (v & ~3) | ((v + k) & 3) : v);
  if (def.t === 'rot') {
    const { r, c, s, d } = def;
    for (let i = 0; i < s; i++)
      for (let j = 0; j < s; j++) {
        const v = g[r + i]![c + j]!;
        if (d === 1) out[r + j]![c + (s - 1 - i)] = turn(v, 1);
        else out[r + (s - 1 - j)]![c + i] = turn(v, 3);
      }
  } else if (def.t === 'row') {
    for (let j = 0; j < cols; j++) out[def.r]![(j + def.d + cols) % cols] = g[def.r]![j]!;
  } else {
    for (let i = 0; i < rows; i++) out[(i + def.d + rows) % rows]![def.c] = g[i]![def.c]!;
  }
  return out.flat();
}

interface Ida {
  par: number;
  nodes: number;
}
/** IDA*。h = max( 最も遠いタイルの最短手数, ceil(最短手数の合計 / 1 手で動くタイル数の上限) )。上限 limit 手までで最少手数を求める。 */
function ida(def: LevelDef, limit: number): Ida | null {
  const { rows, cols, orient } = def;
  const n = rows * cols;
  const goal = Array.from({ length: n }, (_, i) => i * 4);
  const mv = def.moves;
  // 1 手で動くタイル数の上限（タイルごとにラベルを付けて動かし、変わったマスを数える）
  const label = Array.from({ length: n }, (_, i) => i * 4);
  let maxTouch = 1;
  for (const m of mv) {
    const o = applyDef(label, m, rows, cols, orient);
    maxTouch = Math.max(maxTouch, o.filter((v, i) => v !== label[i]).length);
  }
  // タイル 1 枚だけの最短手数（他のタイルは無視）: マス・向きの組 (cell*4+o) → ゴール (home*4) までの手数
  const next: number[][] = Array.from({ length: n * 4 }, () => []);
  for (let cell = 0; cell < n; cell++)
    for (let o = 0; o < 4; o++) {
      if (!orient && o > 0) continue;
      const probe = new Array<number>(n).fill(-1);
      probe[cell] = 99 * 4 + o; // 目印
      for (const m of mv) {
        const out = applyDef(probe.map((v) => (v < 0 ? 0 : v)), m, rows, cols, orient);
        // 目印のあるマスを探す
        const at = out.findIndex((v) => v >> 2 === 99);
        next[cell * 4 + o]!.push(at * 4 + (out[at]! & 3));
      }
    }
  const rev: number[][] = Array.from({ length: n * 4 }, () => []);
  next.forEach((tos, a) => tos.forEach((b) => rev[b]!.push(a)));
  const dTile: number[][] = []; // dTile[piece][cell*4+o]
  for (let p = 0; p < n; p++) {
    const d = new Array<number>(n * 4).fill(99);
    d[p * 4] = 0;
    const q = [p * 4];
    for (let h = 0; h < q.length; h++) for (const w of rev[q[h]!]!) if (d[w] === 99) ((d[w] = d[q[h]!]! + 1), q.push(w));
    dTile.push(d);
  }
  const hOf = (s: number[]): number => {
    let sum = 0;
    let mx = 0;
    for (let i = 0; i < n; i++) {
      const v = s[i]!;
      const d = dTile[v >> 2]![i * 4 + (v & 3)]!;
      sum += d;
      if (d > mx) mx = d;
    }
    return Math.max(mx, Math.ceil(sum / maxTouch));
  };
  let nodes = 0;
  const start = def.start.slice();
  for (let L = hOf(start); L <= limit; L++) {
    const tt = new Map<string, number>();
    const dfs = (s: number[], g: number): boolean => {
      nodes++;
      const h = hOf(s);
      if (h === 0) return true;
      if (g + h > L) return false;
      const key = s.join(',');
      const seen = tt.get(key);
      if (seen !== undefined && seen <= g) return false;
      tt.set(key, g);
      for (const m of mv) if (dfs(applyDef(s, m, rows, cols, orient), g + 1)) return true;
      return false;
    };
    if (dfs(start, 0)) return { par: L, nodes };
  }
  return null;
}

// ---------------------------------------------------------------- A 構造 / B / C / D
const rows: string[][] = [];
const compiled = new Map<string, Compiled>();
const rngD = mulberry32(2026);
for (const l of levels) {
  const C = compile(l);
  compiled.set(l.id, C);
  const tag = `面 ${l.id}`;
  const n = l.rows * l.cols;
  // A
  check(l.rows >= 2 && l.cols >= 2 && l.rows <= 5 && l.cols <= 5 && n >= 6, `${tag}: 盤 ${l.rows}×${l.cols}`);
  check(l.start.length === n, `${tag}: start の長さ`);
  const pieces = new Set(l.start.map((v) => v >> 2));
  check(pieces.size === n && [...pieces].every((p) => p >= 0 && p < n), `${tag}: タイルが重複・欠け`);
  check(l.orient || l.start.every((v) => (v & 3) === 0), `${tag}: orient でないのに向きがある`);
  for (const f of l.fixed) check(l.start[f] === f * 4, `${tag}: ピン ${f} がゴールの場所にない`);
  for (let i = 0; i < n; i++)
    if (!l.fixed.includes(i) && !C.mvs.some((m) => m.cells.includes(i) || (m.def.t === 'rot' && m.def.s === 3 && i === (m.def.r + 1) * l.cols + m.def.c + 1))) fail(`${tag}: マス ${i} をどの動かしも動かさない`);
  for (const m of C.mvs) for (const f of l.fixed) check(!m.cells.includes(f) && m.to[f] === f && m.dr[f] === 0, `${tag}: 動かしがピン ${f} を動かす`);
  const rotPts = C.mvs.filter((m) => m.def.t === 'rot');
  let minGap = 9;
  for (let a = 0; a < rotPts.length; a++) for (let b = a + 1; b < rotPts.length; b++) minGap = Math.min(minGap, Math.hypot(rotPts[a]!.x - rotPts[b]!.x, rotPts[a]!.y - rotPts[b]!.y));
  check(minGap >= 0.99, `${tag}: 押す点が近すぎる ${minGap.toFixed(2)} マス`);
  check(C.mvs.length <= 14, `${tag}: 動かしが多すぎる ${C.mvs.length}`);
  // D 置換と別実装の一致
  for (let t = 0; t < 30; t++) {
    let s: Uint8Array = Uint8Array.from(l.start);
    let a = l.start.slice();
    for (let k = 0; k < 6; k++) {
      const mi = Math.floor(rngD() * C.mvs.length);
      s = applyMv(s, C.mvs[mi]!);
      a = applyDef(a, l.moves[mi]!, l.rows, l.cols, l.orient);
    }
    if (!a.every((v, i) => v === s[i])) {
      fail(`${tag}: 動かしの置換が別実装と食い違う`);
      break;
    }
  }
  // B / C
  check(!isSolved(C.start, C.goal), `${tag}: はじめからゴール`);
  const t0 = Date.now();
  const sol = solve(C, C.start);
  check(!!sol, `${tag}: 解けない`);
  let s = C.start;
  for (const m of sol ?? []) s = applyMv(s, C.mvs[m]!);
  check(isSolved(s, C.goal), `${tag}: 解の手順がゴールに着かない`);
  check(sol?.length === l.par, `${tag}: 実装 1 の最少手数 ${sol?.length} ≠ par ${l.par}`);
  const t1 = Date.now();
  const r2 = ida(l, l.par + 1);
  check(r2?.par === l.par, `${tag}: 実装 2（IDA*）の最少手数 ${r2?.par} ≠ par ${l.par}`);
  rows.push([l.id, `${l.rows}×${l.cols}`, l.kind, String(C.mvs.length), String(l.par), String(sol?.length ?? '-'), String(r2?.par ?? '-'), String(r2?.nodes ?? '-'), `${t1 - t0}`, `${Date.now() - t1}`]);
}
console.log('面    盤    種類   動かし par 実装1 実装2 IDA*節点 BFS ms IDA ms');
for (const r of rows) console.log(r.map((x, i) => x.padEnd([5, 5, 6, 6, 4, 6, 6, 9, 7, 7][i]!)).join(''));

// ---------------------------------------------------------------- E ヒント
let hintSteps = 0;
let hintRuns = 0;
let skipped = 0;
for (const l of levels) {
  const C = compiled.get(l.id)!;
  const tag = `面 ${l.id}`;
  const runFrom = (from: Uint8Array, label: string): void => {
    let s = from;
    let d = distance(C, s, 3_000_000);
    if (d === null) return label === 'はじめ' ? fail(`${tag}: ${label} 解けない`) : void skipped++;
    const d0 = d;
    for (let step = 0; step < d0; step++) {
      const sol = solve(C, s)!;
      s = applyMv(s, C.mvs[sol[0]!]!);
      const nd = distance(C, s, 3_000_000);
      if (nd !== d - 1) return fail(`${tag}: ${label} ヒントで最少手数が ${d} → ${nd}（1 減らない）`);
      d = nd;
      hintSteps++;
    }
    check(isSolved(s, C.goal), `${tag}: ${label} ヒントを辿ってもゴールに着かない`);
    hintRuns++;
  };
  runFrom(C.start, 'はじめ');
  for (let t = 0; t < 2; t++) {
    let s = C.start;
    const k = 1 + Math.floor(rngD() * (l.par >= 8 ? 2 : 4));
    for (let i = 0; i < k; i++) s = applyMv(s, C.mvs[Math.floor(rngD() * C.mvs.length)]!);
    runFrom(s, `でたらめ ${k} 手`);
  }
}
console.log(`ヒント: ${hintRuns} 本の道を辿り（${hintSteps} 手）、毎手 最少手数が 1 減った（探索上限で見送り ${skipped}）`);

// ---------------------------------------------------------------- E2 遠いヒント（src/hint.ts と同じ手順: 道を覚えて辿り、道から外れたら hintPlan で探しなおす）
{
  let worst = 0;
  let steps = 0;
  let runs = 0;
  let farPlans = 0;
  for (const l of levels) {
    const C = compiled.get(l.id)!;
    const startSol = solve(C, C.start)!;
    for (let t = 0; t < 2; t++) {
      let s: Uint8Array = C.start;
      const hist: number[] = [];
      for (let i = 0; i < 14; i++) {
        const m = Math.floor(rngD() * C.mvs.length);
        s = applyMv(s, C.mvs[m]!);
        hist.push(m);
      }
      const path = new Map<string, { seq: number[]; exact: boolean }>();
      let n = 0;
      while (!isSolved(s, C.goal) && n < 300) {
        const key = Array.from(s).join(',');
        let h = path.get(key);
        if (!h) {
          const t0 = Date.now();
          const p = hintPlan(C, s, hist, startSol);
          worst = Math.max(worst, Date.now() - t0);
          if (!p) break;
          if (!p.exact) farPlans++;
          for (const [k, v] of path) if (!v.exact) path.delete(k);
          let q = s;
          for (let i = 0; i < p.seq.length; i++) {
            path.set(Array.from(q).join(','), { seq: p.seq.slice(i), exact: p.exact });
            q = applyMv(q, C.mvs[p.seq[i]!]!);
          }
          h = path.get(key)!;
        }
        s = applyMv(s, C.mvs[h.seq[0]!]!);
        hist.push(h.seq[0]!);
        n++;
      }
      check(isSolved(s, C.goal), `面 ${l.id}: 遠いヒントを辿っても ${n} 手でそろわない`);
      steps += n;
      runs++;
    }
  }
  check(worst <= 1500, `遠いヒントの 1 回の探索が長い: ${worst}ms`);
  console.log(`遠いヒント: ${runs} 本（14 手崩した状態から）を辿って全部そろった（平均 ${(steps / runs).toFixed(1)} 手・最短が届かず「もどる」案内にした探索 ${farPlans} 回・探索 1 回の最長 ${worst}ms）`);
}

// ---------------------------------------------------------------- F 単調 / G 新要素 / H 手筋
for (let w = 0; w < 8; w++) {
  const ls = data[w]!.levels;
  for (let i = 1; i < 5; i++) {
    check(ls[i]!.rows * ls[i]!.cols >= ls[i - 1]!.rows * ls[i - 1]!.cols, `W${w + 1}: 盤が小さくなる ${ls[i - 1]!.id} → ${ls[i]!.id}`);
    check(ls[i]!.par >= ls[i - 1]!.par, `W${w + 1}: par が減る ${ls[i - 1]!.id} → ${ls[i]!.id}`);
  }
  if (w < 7) check(ls[0]!.kind === 'learn' && ls[0]!.par === 1, `W${w + 1}: 1 面目は learn・par 1`);
  for (let i = 1; i < 5; i++) check(ls[i]!.kind !== 'learn', `W${w + 1}: ${ls[i]!.id} が learn`);
  check(ls[4]!.kind === 'boss' || ls[4]!.kind === 'rand' || w === 7 || ls[4]!.kind === 'near', `W${w + 1}: 5 面目の種類`);
}
const has = (l: LevelDef, f: (m: MoveDef) => boolean): boolean => l.moves.some(f);
const first = data.map((w) => w.levels[0]!);
check(has(first[1]!, (m) => m.t === 'rot' && m.d === -1), 'W2 1 面目に左まわり');
check(has(first[2]!, (m) => m.t === 'row'), 'W3 1 面目に行ずらし');
check(has(first[3]!, (m) => m.t === 'col'), 'W4 1 面目に列ずらし');
check(has(first[4]!, (m) => m.t === 'rot' && m.s === 3), 'W5 1 面目に 3×3');
check(first[5]!.fixed.length > 0, 'W6 1 面目にピン');
check(first[6]!.orient, 'W7 1 面目に向き');
check(first[7]!.orient && first[7]!.fixed.length > 0 && has(first[7]!, (m) => m.t === 'row'), 'W8 1 面目に ぜんぶ（向き・ピン・行ずらし）');
for (let w = 0; w < 8; w++)
  data[w]!.levels.forEach((l, i) => {
    const C = compiled.get(l.id)!;
    const spec = SPECS[w]![i]!;
    const mis = misplaced(C.start, C.goal);
    const movable = C.n - l.fixed.length;
    if (l.kind === 'near') check(mis <= Math.max(spec.mis ?? 4, 8), `${l.id}: near のずれ ${mis}`);
    if (l.kind === 'boss') check(mis >= Math.ceil(movable * 0.6), `${l.id}: boss のずれ ${mis} / ${movable}`);
  });
console.log('★のしきい値（par → 3★ / 2★）:', [1, 3, 5, 7, 9].map((p) => `${p}→${p}/${[...Array(40).keys()].filter((m) => starsOf(m, p) >= 2).pop()}`).join('  '));

// ---------------------------------------------------------------- I でたらめ成功率
// 正確な値: めやす回だけ でたらめに押して、ちょうど最短手順になる確率 p（数え上げ。試行では測れない 1e-9 でも誤差なし）。
//   幾何平均 = 5 面の log10 p の平均 / 算術平均 = 2〜5 面目の p の平均（1 面目は learn・par 1 で p = 1/動かし数 になるので除く）。
//   どちらもワールド順に下がること（KN-4）。
// 参考値: めやす×2+2 手以内に どこかでそろう割合（試行。1 面目だけ大きいので全 5 面の平均と 2〜5 面目の平均を両方出す）。
const TRIALS = quick ? 3000 : 40000;
const rngR = mulberry32(7);
console.log('でたらめ成功率');
console.log('  W   幾何(5面)  算術(2-5面) | 面ごとの log10 p (最短手順の本数)                   | 参考: 試行 全5面 / 2-5面');
const worldGeo: number[] = [];
const worldAri: number[] = [];
for (let w = 0; w < 8; w++) {
  const ex = data[w]!.levels.map((l) => exactRate(compiled.get(l.id)!, l.par));
  const geo = ex.reduce((s, e) => s + Math.log10(e.p), 0) / 5;
  const ari = ex.slice(1).reduce((s, e) => s + e.p, 0) / 4;
  worldGeo.push(geo);
  worldAri.push(ari);
  const mc = data[w]!.levels.map((l) => monteCarlo(compiled.get(l.id)!, l.par * 2 + 2, TRIALS, rngR));
  const mean = mc.reduce((x, y) => x + y, 0) / 5;
  const mean4 = mc.slice(1).reduce((x, y) => x + y, 0) / 4;
  console.log(`  W${w + 1}  1e${geo.toFixed(2).padStart(6)}  ${ari.toExponential(2)} | ${ex.map((e) => `${Math.log10(e.p).toFixed(1)}(${e.paths})`).join(' ').padEnd(52)} | ${(mean * 100).toFixed(2)}% / ${(mean4 * 100).toFixed(3)}%`);
}
for (let w = 1; w < 8; w++) {
  check(worldGeo[w]! < worldGeo[w - 1]!, `でたらめ成功率（幾何）が W${w} → W${w + 1} で下がらない（1e${worldGeo[w - 1]!.toFixed(2)} → 1e${worldGeo[w]!.toFixed(2)}）`);
  check(worldAri[w]! < worldAri[w - 1]!, `でたらめ成功率（2〜5 面目の算術）が W${w} → W${w + 1} で下がらない（${worldAri[w - 1]!.toExponential(2)} → ${worldAri[w]!.toExponential(2)}）`);
}

// ---------------------------------------------------------------- J 再現
if (!quick) {
  const again = toJson(buildAll());
  check(again === JSON.stringify(data), '生成器を回し直すと levels.json と一致する');
}

console.log(fails === 0 ? '\nOK: すべて通りました' : `\n${fails} 件 NG`);
process.exit(fails === 0 ? 0 : 1);
