// ソルバー（実装 1）: 双方向の幅優先探索。はじめの状態からは「動かし」を、ゴールからは「逆の動かし」を
// 1 層ずつ広げて、出会ったところで つなぐ。最少手数の手順（動かしの番号列）を返す。
//   - ヒント（今の状態からの最短の次の 1 手）と、par の確認に使う。
//   - 層ごとに完全に広げ、出会いが見つかった層の中で最小の合計を取るので、最少であることが保証される。
import { applyMv, isSolved, keyOf, type Compiled } from './logic.ts';

const ROOT = 255;

interface Side {
  seen: Map<string, number>; // key → depth * 256 + 来たときの動かし番号
  frontier: Uint8Array[];
}

const decode = (key: string): Uint8Array => {
  const a = new Uint8Array(key.length);
  for (let i = 0; i < key.length; i++) a[i] = key.charCodeAt(i);
  return a;
};

/**
 * from からゴールまでの最少手順。見つからない（つながらない・探索が maxNodes を超えた）ときは null。
 * 戻り値は動かしの番号の並び。空配列なら すでにゴール。
 */
export function solve(C: Compiled, from: Uint8Array, maxNodes = 4_000_000): number[] | null {
  if (isSolved(from, C.goal)) return [];
  const fk = keyOf(from);
  const gk = keyOf(C.goal);
  const F: Side = { seen: new Map([[fk, ROOT]]), frontier: [from] };
  const B: Side = { seen: new Map([[gk, ROOT]]), frontier: [C.goal] };
  let df = 0;
  let db = 0;
  const M = C.mvs.length;
  while (F.frontier.length && B.frontier.length) {
    const fwd = F.frontier.length <= B.frontier.length;
    const me = fwd ? F : B;
    const other = fwd ? B : F;
    const nextDepth = (fwd ? df : db) + 1;
    const next: Uint8Array[] = [];
    let best = -1;
    let bestKey = '';
    for (const s of me.frontier) {
      for (let m = 0; m < M; m++) {
        const t = applyMv(s, C.mvs[m]!, !fwd);
        const k = keyOf(t);
        if (me.seen.has(k)) continue;
        me.seen.set(k, nextDepth * 256 + m);
        next.push(t);
        const o = other.seen.get(k);
        if (o !== undefined) {
          const total = nextDepth + (o >> 8);
          if (best < 0 || total < best) {
            best = total;
            bestKey = k;
          }
        }
      }
    }
    if (fwd) df = nextDepth;
    else db = nextDepth;
    me.frontier = next;
    if (best >= 0) return path(C, F, B, bestKey);
    if (F.seen.size + B.seen.size > maxNodes) return null;
  }
  return null;
}

function path(C: Compiled, F: Side, B: Side, meet: string): number[] {
  const head: number[] = [];
  let k = meet;
  for (;;) {
    const v = F.seen.get(k)!;
    const m = v & 255;
    if (m === ROOT) break;
    head.push(m);
    k = keyOf(applyMv(decode(k), C.mvs[m]!, true)); // m をかける前の状態
  }
  head.reverse();
  const tail: number[] = [];
  k = meet;
  for (;;) {
    const v = B.seen.get(k)!;
    const m = v & 255;
    if (m === ROOT) break;
    // ゴール側の状態 k は「逆の動かし m」で来た。順の m をかけると親（ゴールに近いほう）に着く。
    tail.push(m);
    k = keyOf(applyMv(decode(k), C.mvs[m]!));
  }
  return head.concat(tail);
}

/** 最少手数だけ欲しいとき */
export const distance = (C: Compiled, from: Uint8Array, maxNodes?: number): number | null => solve(C, from, maxNodes)?.length ?? null;

/** 動かし m を 1 回かけたあと、元の状態へ戻すための押し方（逆の動かしがあれば 1 回、なければ m を周期ぶんくりかえす） */
export function undoPress(C: Compiled, m: number): number[] {
  const mv = C.mvs[m]!;
  for (let j = 0; j < C.mvs.length; j++) {
    const o = C.mvs[j]!;
    let id = true;
    for (let i = 0; i < C.n && id; i++) if (o.to[mv.to[i]!] !== i || ((mv.dr[i]! + o.dr[mv.to[i]!]!) & 3) !== 0) id = false;
    if (id) return [j];
  }
  // 周期: m を k 回かけると元に戻る → あと k − 1 回
  let s = C.goal;
  for (let k = 1; k <= 24; k++) {
    s = applyMv(s, mv);
    if (isSolved(s, C.goal)) return new Array<number>(k - 1).fill(m);
  }
  return [];
}

/** 押した手の列から、打ち消し合う手（直後の逆の手・同じ手を一周ぶん）をのぞく */
export function reduceHist(C: Compiled, hist: number[]): number[] {
  const st: number[] = [];
  for (const m of hist) {
    st.push(m);
    for (;;) {
      const n = st.length;
      if (n >= 2) {
        const u = undoPress(C, st[n - 2]!);
        if (u.length === 1 && u[0] === st[n - 1]) {
          st.length = n - 2;
          continue;
        }
      }
      const k = undoPress(C, m).length + 1; // m を k 回押すと元に戻る（逆の動かしがあれば 2 回 = 打ち消しは上で済み）
      if (k > 1 && n >= k && st.slice(n - k).every((x) => x === m) && undoPress(C, m).every((x) => x === m)) {
        st.length = n - k;
        continue;
      }
      break;
    }
  }
  return st;
}

/** 手順の途中で同じ状態にもどってくる（一周して何も変わらない）ところを取りのぞく */
export function cutLoops(C: Compiled, from: Uint8Array, seq: number[]): number[] {
  const out: number[] = [];
  const at = new Map<string, number>([[keyOf(from), 0]]); // 状態 → そこまでに積んだ手数
  let s = from;
  for (const m of seq) {
    s = applyMv(s, C.mvs[m]!);
    const k = keyOf(s);
    const i = at.get(k);
    if (i !== undefined) {
      for (const [kk, v] of at) if (v > i) at.delete(kk);
      out.length = i;
    } else {
      out.push(m);
      at.set(k, out.length);
    }
  }
  return out;
}

export interface Plan {
  seq: number[];
  /** 最短の手順か（false: 遠いので、押してきた手を逆にたどる手順） */
  exact: boolean;
}

/**
 * ヒントの手順を必ず出す（はじめの状態からは必ず解ける）。
 *  1. 最短。探索は小さく区切り、遠ければ すぐ あきらめる（Worker でも 端末が遅くても 1 秒ほどで返すため）。
 *  2. 届かないとき: 押してきた手を逆にたどって はじめの状態へ戻り、そこから最短。長いときは はじめの数手だけ出し、
 *     近づいたら また 1. から探しなおす（途中で最短が見つかれば そちらへ乗りかえる）。
 *     「1 枚ぶん直す」ような部分目標も試したが、直した手を またもどす分だけ 道が 3 倍ほど長くなったので採らなかった。
 */
export function hintPlan(C: Compiled, from: Uint8Array, hist: number[], startSol: number[] | null, nearMax = 40_000): Plan | null {
  const a = solve(C, from, nearMax);
  if (a && a.length) return { seq: a, exact: true };
  const sol = startSol ?? solve(C, C.start, 4_000_000);
  if (!sol) return null;
  const raw: number[] = [];
  const red = reduceHist(C, hist);
  for (let i = red.length - 1; i >= 0; i--) raw.push(...undoPress(C, red[i]!));
  const back = reduceHist(C, raw);
  for (let len = 4; ; len += 4) {
    const seq = cutLoops(C, from, len < back.length ? back.slice(0, len) : back.concat(sol));
    if (seq.length) return { seq, exact: false };
    if (len >= back.length) return null;
  }
}
