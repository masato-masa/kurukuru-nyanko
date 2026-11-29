// でたらめに押したときの成功確率。
//  exactRate: 「めやす回だけ でたらめに押して、ちょうど最短手順になる確率」を数え上げで正確に出す。
//             (はじめから a 回の道の数) × (ゴールまで b 回の道の数) を中間の状態でかけて足す（a + b = par）。
//             道の数 N ÷ (動かしの数)^par。モンテカルロでは測れない 1e-9 でも誤差なしで出る。
//  monteCarlo: めやす×2+2 手以内に どこかでそろう割合（試行で測る。参考値）
import { applyMv, keyOf, type Compiled } from '../src/logic.ts';

function walks(C: Compiled, from: Uint8Array, steps: number, inverse: boolean): Map<string, number> {
  let cur = new Map<string, { s: Uint8Array; n: number }>([[keyOf(from), { s: from, n: 1 }]]);
  for (let i = 0; i < steps; i++) {
    const nxt = new Map<string, { s: Uint8Array; n: number }>();
    for (const { s, n } of cur.values())
      for (const m of C.mvs) {
        const t = applyMv(s, m, inverse);
        const k = keyOf(t);
        const e = nxt.get(k);
        if (e) e.n += n;
        else nxt.set(k, { s: t, n });
      }
    cur = nxt;
  }
  const out = new Map<string, number>();
  for (const [k, v] of cur) out.set(k, v.n);
  return out;
}

/** 最短手順の本数 N と、でたらめに par 回押して一発で決まる確率 N / M^par */
export function exactRate(C: Compiled, par: number): { paths: number; p: number } {
  const a = Math.ceil(par / 2);
  const b = par - a;
  const f = walks(C, C.start, a, false);
  const g = walks(C, C.goal, b, true);
  let paths = 0;
  for (const [k, n] of f) paths += n * (g.get(k) ?? 0);
  return { paths, p: paths / Math.pow(C.mvs.length, par) };
}

export function monteCarlo(C: Compiled, budget: number, trials: number, rng: () => number): number {
  const n = C.n;
  const M = C.mvs.length;
  let ok = 0;
  let a = new Uint8Array(n);
  let b = new Uint8Array(n);
  for (let t = 0; t < trials; t++) {
    a.set(C.start);
    for (let k = 0; k < budget; k++) {
      const m = C.mvs[Math.floor(rng() * M)]!;
      for (let i = 0; i < n; i++) {
        const v = a[i]!;
        b[m.to[i]!] = (v & ~3) | ((v + m.dr[i]!) & 3);
      }
      const tmp = a;
      a = b;
      b = tmp;
      let same = true;
      for (let i = 0; i < n; i++)
        if (a[i] !== C.goal[i]) {
          same = false;
          break;
        }
      if (same) {
        ok++;
        break;
      }
    }
  }
  return ok / trials;
}
