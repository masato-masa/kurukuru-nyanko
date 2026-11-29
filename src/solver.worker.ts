// ソルバーを別スレッドで動かす（src/hint.ts から使う）
import { compile, type Compiled, type LevelDef } from './logic.ts';
import { hintPlan, solve } from './solver.ts';

type Req = { id: number; def: LevelDef; state: number[]; hist: number[]; kind: 'start' | 'plan'; startSol: number[] | null};
const cache = new Map<string, Compiled>();
const ctx = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage: (m: unknown) => void };
ctx.onmessage = (e: MessageEvent<Req>) => {
  const { id, def, state, hist, kind, startSol } = e.data;
  let C = cache.get(def.id);
  if (!C) {
    C = compile(def);
    cache.set(def.id, C);
  }
  const from = Uint8Array.from(state);
  ctx.postMessage({ id, res: kind === 'start' ? { seq: solve(C, from, 4_000_000), exact: true } : hintPlan(C, from, hist, startSol) });
};
