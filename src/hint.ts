// ヒント（今の状態から最短の次の 1 手）。探索は Web Worker で行い、画面を止めない。
// Worker が使えない環境では その場で（同期で）解く。
import { applyMv, compile, keyOf, type Compiled, type LevelDef } from './logic.ts';
import { solve } from './solver.ts';

type Reply = { id: number; sol: number[] | null };

export class Hinter {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, (s: number[] | null) => void>();
  private C: Compiled;
  /** はじめから ゴールまでの最短の道（状態 → そこからの残りの手順）。道の上にいるあいだは すぐ答えられる */
  private path = new Map<string, number[]>();
  private boot: Promise<void>;

  constructor(private def: LevelDef) {
    this.C = compile(def);
    try {
      this.worker = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<Reply>) => {
        const cb = this.pending.get(e.data.id);
        this.pending.delete(e.data.id);
        cb?.(e.data.sol);
      };
      this.worker.onerror = () => {
        this.worker?.terminate();
        this.worker = null;
        for (const [, cb] of this.pending) cb(null);
        this.pending.clear();
      };
    } catch {
      this.worker = null;
    }
    // はじめの状態からの最短の道を先に作っておく（遊んでいるあいだに Worker が解く）
    this.boot = this.ask(Array.from(this.C.start), 4_000_000).then((sol) => {
      if (!sol) return;
      let s = this.C.start;
      for (let i = 0; i <= sol.length; i++) {
        this.path.set(keyOf(s), sol.slice(i));
        if (i < sol.length) s = applyMv(s, this.C.mvs[sol[i]!]!);
      }
    });
  }

  private ask(state: number[], max: number): Promise<number[] | null> {
    const id = ++this.seq;
    return new Promise((resolve) => {
      if (this.worker) {
        this.pending.set(id, resolve);
        this.worker.postMessage({ id, def: this.def, state, max });
      } else {
        // 同期のフォールバック（画面は一瞬止まる）
        setTimeout(() => resolve(solve(this.C, Uint8Array.from(state), Math.min(max, 800_000))), 0);
      }
    });
  }

  /** 次の 1 手の番号。遠すぎて解けなければ null。 */
  async next(state: Uint8Array): Promise<number | null> {
    const hit = this.path.get(keyOf(state));
    if (hit) return hit.length ? hit[0]! : null;
    const sol = await this.ask(Array.from(state), 1_500_000);
    if (sol && sol.length) {
      // 道の上の状態として覚える
      let s = state;
      for (let i = 0; i < sol.length; i++) {
        this.path.set(keyOf(s), sol.slice(i));
        s = applyMv(s, this.C.mvs[sol[i]!]!);
      }
      return sol[0]!;
    }
    await this.boot;
    return null;
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}
