// 面の生成。  npm run levels
//
// 解から逆回しで作る: ゴールに「逆の動かし」を順にかけて はじめの状態を作るので、全面に必ず解がある。
// 手数は双方向探索（src/solver.ts）で数え直し、par = 最少手数にする（監査では別実装の IDA* とも突き合わせる）。
//
// 面の種類（kind）
//   learn  ワールドの 1 面目。新しい動かしを 1 回かけただけ（par 1）。
//   rand   でたらめな手順で崩す。
//   chain  となりあう動かしが かならず マスを共有する（動かす順番に意味がある = 角から 1 か所ずつ戻す）。
//   near   ほとんど そろっているのに 2〜4 枚だけ ずれている（入れ替えの手順 = 交換子を見つける面）。
//          ゴールからの幅優先探索で、ずれた枚数が少ない状態だけを選ぶ。
//   boss   ほぼ全部がずれている（ずれが 6 割以上）。
import { writeFileSync } from 'node:fs';
import { compile, applyMv, misplaced, keyOf, type Compiled, type LevelDef, type MoveDef } from '../src/logic.ts';
import { solve } from '../src/solver.ts';
import { hash2, mulberry32 } from '../src/rng.ts';

export type Kind = 'learn' | 'rand' | 'chain' | 'near' | 'boss';
export interface Spec {
  rows: number;
  cols: number;
  mv: string; // 例 "R00+ R01- H1± V2+ T00+"
  fixed?: string; // 例 "00 23"（行・列）
  orient?: boolean;
  kind: Kind;
  par: [number, number];
  learn?: string; // learn の手順（解く順）
  mis?: number; // near: ずれた枚数の上限
}

const S = (rows: number, cols: number, mv: string, kind: Kind, par: [number, number], extra: Partial<Spec> = {}): Spec => ({ rows, cols, mv, kind, par, ...extra });

export const SPECS: Spec[][] = [
  // W1 まわす（右まわりの 2×2 だけ）
  [
    S(2, 3, 'R00+ R01+', 'learn', [1, 1], { learn: 'R00+' }),
    S(2, 3, 'R00+ R01+', 'rand', [2, 2]),
    S(3, 3, 'R00+ R01+ R10+ R11+', 'chain', [3, 3]),
    S(3, 3, 'R00+ R01+ R10+ R11+', 'near', [4, 5], { mis: 4 }),
    S(3, 4, 'R00+ R01+ R02+ R10+ R11+ R12+', 'boss', [5, 6]),
  ],
  // W2 ぎゃくまわり（左まわりの点がまざる）
  [
    S(2, 3, 'R00+ R01-', 'learn', [1, 1], { learn: 'R01-' }),
    S(3, 3, 'R00+ R01- R10- R11+', 'chain', [3, 3]),
    S(3, 3, 'R00+ R01- R10- R11+', 'near', [4, 4], { mis: 5 }),
    S(3, 4, 'R00+ R01- R02+ R10- R11+ R12-', 'near', [5, 5], { mis: 4 }),
    S(3, 4, 'R00+ R01- R02+ R10- R11+ R12-', 'boss', [6, 6]),
  ],
  // W3 よこずらし（1 行まるごと）
  [
    S(2, 3, 'H0± R00+ R01+', 'learn', [1, 1], { learn: 'H0+' }),
    S(3, 3, 'H1± R00+ R01+ R10+ R11+', 'chain', [3, 3]),
    S(3, 3, 'H1± R00+ R01+ R10+ R11+', 'near', [4, 4], { mis: 4 }),
    S(3, 4, 'H0± H2± R00+ R02+ R11+', 'near', [5, 5], { mis: 4 }),
    S(3, 4, 'H0± H2± R00+ R02+ R10+ R11+ R12+', 'boss', [6, 6]),
  ],
  // W4 たてずらし（1 列まるごと）
  [
    S(3, 3, 'V1± H1± R00+ R01+ R10+ R11+', 'learn', [1, 1], { learn: 'V1+' }),
    S(3, 3, 'V0± V2± H1± R00+ R11+', 'chain', [4, 4]),
    S(4, 4, 'H0± H3± V0± V3± R11+', 'near', [5, 5], { mis: 4 }),
    S(4, 4, 'H0± H3± V0± V3± R00+ R11+ R22+', 'near', [6, 6], { mis: 4 }),
    S(4, 4, 'H0± H3± V0± V3± R00+ R11- R22+', 'boss', [7, 7]),
  ],
  // W5 おおまわり（3×3 を回す）
  [
    S(4, 4, 'T00+ T01- T10- T11+', 'learn', [1, 1], { learn: 'T00+' }),
    S(4, 5, 'T00+ T01- T02+ T10- T11+ T12-', 'chain', [5, 5]),
    S(4, 5, 'T00+ T01- T02+ T10- T11+ T12-', 'near', [6, 6], { mis: 9 }),
    S(4, 5, 'T00+ T01- T02+ T10- T11+ T12-', 'boss', [7, 7]),
    S(5, 5, 'T00+ T01- T02+ T10- T11+ T12- T20+ T21- T22+', 'boss', [8, 8]),
  ],
  // W6 ピンどめ（動かないタイル）
  [
    S(3, 3, 'R01+ R10+ R11+', 'learn', [1, 1], { fixed: '00', learn: 'R11+' }),
    S(3, 4, 'R01+ R02- R10- R11+ R12+', 'chain', [6, 6], { fixed: '00' }),
    S(4, 4, 'R01+ R02- R10- R11+ R12+ R20+ R21-', 'near', [6, 6], { fixed: '00 33', mis: 4 }),
    S(4, 5, 'R01+ R03- R11- R12+ R20+ R22- H1± H2±', 'chain', [6, 6], { fixed: '00 34' }),
    S(4, 5, 'R01+ R03- R11- R12+ R20+ R22- H1± H2±', 'boss', [8, 8], { fixed: '00 34' }),
  ],
  // W7 むき（絵も回る）
  [
    S(3, 3, 'R00+ R01- R10- R11+', 'learn', [1, 1], { orient: true, learn: 'R00+' }),
    S(3, 4, 'R00+ R01- R02+ R10- R11+ R12-', 'chain', [7, 7], { orient: true }),
    S(3, 4, 'R00+ R01- R02+ R10- R11+ R12-', 'near', [7, 7], { orient: true, mis: 4 }),
    S(4, 4, 'R00+ R01- R02+ R10- R11+ R12- R20+ R21- R22+', 'near', [7, 7], { orient: true, mis: 4 }),
    S(4, 4, 'R00+ R01- R02+ R10- R11+ R12- R20+ R21- R22+', 'boss', [9, 9], { orient: true }),
  ],
  // W8 ぜんぶ
  [
    S(3, 4, 'R00+ R01- R12+ H1± H2±', 'rand', [4, 4], { orient: true, fixed: '03' }),
    S(4, 4, 'R01+ R10- R12- R21+ R22- H3± V3±', 'chain', [7, 7], { orient: true, fixed: '00' }),
    S(4, 4, 'T00+ T11- R02+ R20+ H3±', 'near', [7, 7], { orient: true, mis: 4 }),
    S(4, 5, 'T00+ T11- R13- R20+ H3± V3±', 'near', [8, 8], { orient: true, mis: 9, fixed: '04' }),
    S(5, 5, 'T00+ T02- T20- T22+ T11+ H4± V4±', 'boss', [9, 9], { orient: true }),
  ],
];

export function parseMoves(spec: Spec): MoveDef[] {
  const out: MoveDef[] = [];
  for (const tok of spec.mv.split(/\s+/)) {
    const k = tok[0]!;
    const signs = tok.endsWith('±') ? [1, -1] : [tok.endsWith('+') ? 1 : -1];
    const body = tok.slice(1, -1);
    for (const d of signs as (1 | -1)[]) {
      if (k === 'R' || k === 'T') out.push({ t: 'rot', r: Number(body[0]), c: Number(body[1]), s: k === 'R' ? 2 : 3, d });
      else if (k === 'H') out.push({ t: 'row', r: Number(body), d });
      else out.push({ t: 'col', c: Number(body), d });
    }
  }
  return out;
}

export const fixedCells = (spec: Spec): number[] => (spec.fixed ? spec.fixed.split(/\s+/).map((s) => Number(s[0]) * spec.cols + Number(s[1])) : []);

/** その動かしが固定マスを含むか */
const touchesFixed = (def: MoveDef, spec: Spec, fixed: number[]): boolean => {
  const { rows, cols } = spec;
  const cells: number[] = [];
  if (def.t === 'rot') for (let i = 0; i < def.s; i++) for (let j = 0; j < def.s; j++) cells.push((def.r + i) * cols + def.c + j);
  else if (def.t === 'row') for (let j = 0; j < cols; j++) cells.push(def.r * cols + j);
  else for (let i = 0; i < rows; i++) cells.push(i * cols + def.c);
  return cells.some((c) => fixed.includes(c));
};

export function levelMoves(spec: Spec): MoveDef[] {
  const fx = fixedCells(spec);
  const all = parseMoves(spec);
  for (const m of all)
    if (m.t === 'rot' && (m.r < 0 || m.c < 0 || m.r + m.s > spec.rows || m.c + m.s > spec.cols)) throw new Error(`盤の外にはみだす動かし: ${JSON.stringify(m)}`);
  return all.filter((m) => !touchesFixed(m, spec, fx));
}

const mkDef = (id: string, spec: Spec, start: Uint8Array, par: number, scene: number): LevelDef => ({
  id,
  rows: spec.rows,
  cols: spec.cols,
  orient: !!spec.orient,
  fixed: fixedCells(spec),
  moves: levelMoves(spec),
  start: Array.from(start),
  par,
  kind: spec.kind,
  scene,
});

/** 解く順の動かし列 seq から はじめの状態を作る（ゴールへ「逆の動かし」を、後ろから順にかける） */
export function scramble(C: Compiled, seq: number[]): Uint8Array {
  let s = C.goal;
  for (let i = seq.length - 1; i >= 0; i--) s = applyMv(s, C.mvs[seq[i]!]!, true);
  return s;
}

const share = (C: Compiled, a: number, b: number): boolean => {
  const sa = new Set(C.mvs[a]!.cells);
  return C.mvs[b]!.cells.some((c) => sa.has(c)) || C.mvs[a]!.def.t !== 'rot' || C.mvs[b]!.def.t !== 'rot';
};

/** ゴールからの幅優先探索（逆の動かし）。深さごとに状態を返す。総数が cap を超えたら打ち切る。 */
function ball(C: Compiled, maxDepth: number, cap: number): Uint8Array[][] {
  const layers: Uint8Array[][] = [[C.goal]];
  const seen = new Set([keyOf(C.goal)]);
  for (let d = 1; d <= maxDepth; d++) {
    const nxt: Uint8Array[] = [];
    for (const s of layers[d - 1]!)
      for (const m of C.mvs) {
        const t = applyMv(s, m, true);
        const k = keyOf(t);
        if (seen.has(k)) continue;
        seen.add(k);
        nxt.push(t);
      }
    layers.push(nxt);
    if (seen.size > cap) break;
  }
  return layers;
}

export interface Built {
  def: LevelDef;
  note: string;
}

export function buildLevel(wi: number, li: number): Built {
  const spec = SPECS[wi]![li]!;
  const id = `${wi + 1}-${li + 1}`;
  const scene = wi * 5 + li;
  const proto = mkDef(id, spec, new Uint8Array(spec.rows * spec.cols), 0, scene);
  const C = compile(proto);
  // 押す点どうしは 1 マス以上はなす（盤が小さい画面でも 44px の当たりが取れる）。押せないマス（どの動かしにも入らない）も無いこと
  const pts = C.mvs.filter((m) => m.def.t === 'rot');
  for (let a = 0; a < pts.length; a++)
    for (let b = a + 1; b < pts.length; b++) {
      const d = Math.hypot(pts[a]!.x - pts[b]!.x, pts[a]!.y - pts[b]!.y);
      if (d < 0.99) throw new Error(`${id}: 押す点が近すぎる ${d.toFixed(2)}`);
    }
  for (let i = 0; i < C.n; i++) if (!C.fixed[i] && !C.mvs.some((m) => m.cells.includes(i) || (m.def.t === 'rot' && m.def.s === 3 && i === (m.def.r + 1) * C.cols + m.def.c + 1))) throw new Error(`${id}: マス ${i} をどの動かしも動かさない`);
  const movable = C.n - C.fixed.filter(Boolean).length;
  const [lo, hi] = spec.par;
  const M = C.mvs.length;
  const seedBase = (wi + 1) * 100 + (li + 1);

  if (spec.kind === 'learn') {
    const want = parseMoves({ ...spec, mv: spec.learn! })[0]!;
    const idx = proto.moves.findIndex((m) => JSON.stringify(m) === JSON.stringify(want));
    if (idx < 0) throw new Error(`${id}: learn の動かしが見つからない`);
    const start = scramble(C, [idx]);
    return { def: mkDef(id, spec, start, 1, scene), note: 'learn' };
  }

  if (spec.kind === 'near') {
    // 幅優先で、深さが par の範囲・ずれた枚数が mis 以下の状態を集める
    const layers = ball(C, hi, 2_500_000);
    for (let relax = 0; relax < 3; relax++) {
      const cands: Uint8Array[] = [];
      for (let d = Math.min(hi, layers.length - 1); d >= lo; d--) {
        let best = 99;
        for (const s of layers[d]!) {
          const m = misplaced(s, C.goal);
          if (m > (spec.mis ?? 4) + relax || m > best) continue;
          if (m < best) (best = m), (cands.length = 0);
          cands.push(s);
        }
        if (cands.length) break;
      }
      if (cands.length) {
        const rng = mulberry32(hash2(seedBase, 7));
        const start = cands[Math.floor(rng() * cands.length)]!;
        const par = solve(C, start)!.length;
        return { def: mkDef(id, spec, start, par, scene), note: `near 候補 ${cands.length}・ずれ ${misplaced(start, C.goal)}${relax ? `（緩めた +${relax}）` : ''}` };
      }
    }
    throw new Error(`${id}: near の候補が無い（深さ ${layers.length - 1} まで）`);
  }

  // rand / chain / boss: 手順をサイコロで決めて崩し、par を数え直す
  for (let attempt = 0; attempt < 4000; attempt++) {
    const rng = mulberry32(hash2(seedBase, attempt));
    const k = lo + Math.floor(rng() * (hi - lo + 1));
    const seq: number[] = [];
    for (let i = 0; i < k; i++) {
      let m = Math.floor(rng() * M);
      let tries = 0;
      while (
        i > 0 &&
        (m === seq[i - 1] ||
          // 直前の逆（同じ点を逆に回す）は打ち消し合うだけなので避ける
          (JSON.stringify(inverseOf(C, m)) === JSON.stringify(C.mvs[seq[i - 1]!]!.def) ) ||
          (spec.kind === 'chain' && !share(C, seq[i - 1]!, m))) &&
        tries++ < 50
      )
        m = Math.floor(rng() * M);
      seq.push(m);
    }
    const start = scramble(C, seq);
    const mis = misplaced(start, C.goal);
    if (mis < 3) continue;
    if (spec.kind === 'boss' && mis < Math.ceil(movable * 0.6)) continue;
    const sol = solve(C, start);
    if (!sol || sol.length < lo || sol.length > hi) continue;
    return { def: mkDef(id, spec, start, sol.length, scene), note: `${spec.kind} 試行 ${attempt}・ずれ ${mis}` };
  }
  throw new Error(`${id}: 条件に合う面が作れない`);
}

function inverseOf(C: Compiled, m: number): MoveDef {
  const d = C.mvs[m]!.def;
  if (d.t === 'rot') return { ...d, d: (-d.d) as 1 | -1 };
  if (d.t === 'row') return { ...d, d: (-d.d) as 1 | -1 };
  return { ...d, d: (-d.d) as 1 | -1 };
}

export function buildAll(log = false): { name: string; levels: LevelDef[] }[] {
  const names = ['まわす', 'ぎゃくまわり', 'よこずらし', 'たてずらし', 'おおまわり', 'ピンどめ', 'むき', 'ぜんぶ'];
  return SPECS.map((ws, wi) => ({
    name: names[wi]!,
    levels: ws.map((_, li) => {
      const t0 = Date.now();
      const b = buildLevel(wi, li);
      if (log) console.log(`${b.def.id}  par ${b.def.par}  ${b.note}  (${Date.now() - t0}ms)`);
      return b.def;
    }),
  }));
}

export const toJson = (worlds: { name: string; levels: LevelDef[] }[]): string => JSON.stringify(worlds);

if (process.argv[1] && /gen-levels\.ts$/.test(process.argv[1])) {
  const worlds = buildAll(true);
  writeFileSync(new URL('../src/levels.json', import.meta.url), toJson(worlds));
  console.log('levels.json を書きました');
}
