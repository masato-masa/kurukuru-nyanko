// ソルバーを別スレッドで動かす（src/hint.ts から使う）
import { compile, type Compiled, type LevelDef } from './logic.ts';
import { solve } from './solver.ts';

const cache = new Map<string, Compiled>();
const ctx = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage: (m: unknown) => void };
ctx.onmessage = (e: MessageEvent<{ id: number; def: LevelDef; state: number[]; max: number }>) => {
  const { id, def, state, max } = e.data;
  let C = cache.get(def.id);
  if (!C) {
    C = compile(def);
    cache.set(def.id, C);
  }
  ctx.postMessage({ id, sol: solve(C, Uint8Array.from(state), max) });
};
