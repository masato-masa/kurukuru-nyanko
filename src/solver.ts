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
