// ヒント（今の状態から次の 1 手）。探索は Web Worker で行い、画面を止めない。
// Worker が使えない環境では その場で（小さめに区切って）解く。
//   最短が見つかれば最短の次の 1 手。遠すぎて見つからなければ 押してきた手を逆にたどって
//   はじめの状態へ戻り、そこから解く。いつでも次の 1 手が出る。
import { applyMv, compile, keyOf, type Compiled, type LevelDef } from './logic.ts';
import { hintPlan, solve, type Plan } from './solver.ts';

type Res = { seq: number[] | null; exact: boolean} | null;
type Reply = { id: number; res: Res };

export class Hinter {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, (r: Res) => void>();
  private C: Compiled;
  /** 道（状態 → そこからの残りの手順）。道の上にいるあいだは すぐ答えられる */
  private path = new Map<string, { seq: number[]; exact: boolean }>();
  private boot: Promise<void>;
  private startSol: number[] | null = null;

  constructor(private def: LevelDef) {
    this.C = compile(def);
    try {
      this.worker = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<Reply>) => {
        const cb = this.pending.get(e.data.id);
        this.pending.delete(e.data.id);
        cb?.(e.data.res);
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
    this.boot = this.ask(Array.from(this.C.start), [], 'start').then((r) => {
      if (!r?.seq) return;
      this.startSol = r.seq;
      this.remember(this.C.start, r.seq, true, true);
    });
  }

  private ask(state: number[], hist: number[], kind: 'start' | 'plan'): Promise<Res> {
    const id = ++this.seq;
    return new Promise((resolve) => {
      if (this.worker) {
        this.pending.set(id, resolve);
        this.worker.postMessage({ id, def: this.def, state, hist, kind, startSol: this.startSol });
      } else {
        // 同期のフォールバック（画面は一瞬止まる。探索は小さめ）
        setTimeout(() => {
          const from = Uint8Array.from(state);
          if (kind === 'start') return resolve({ seq: solve(this.C, from, 800_000), exact: true });
          const p: Plan | null = hintPlan(this.C, from, hist, this.startSol ?? solve(this.C, this.C.start, 800_000), 12_000);
          resolve(p);
        }, 0);
      }
    });
  }

  /** 道を覚える。final = 最後の状態（そろった状態）も入れるか */
  private remember(from: Uint8Array, sol: number[], final: boolean, exact: boolean): void {
    let s = from;
    for (let i = 0; i < sol.length; i++) {
      this.path.set(keyOf(s), { seq: sol.slice(i), exact });
      s = applyMv(s, this.C.mvs[sol[i]!]!);
    }
    if (final) this.path.set(keyOf(s), { seq: [], exact });
  }

  /**
   * 次の 1 手の番号と、それが「ゴールまでの最短の道」か（exact）。
   * hist = ここまでに押した動かしの番号の列（遠すぎるときに 逆にたどるため）。
   */
  async next(state: Uint8Array, hist: number[]): Promise<{ mi: number; exact: boolean } | null> {
    const hit = this.path.get(keyOf(state));
    if (hit) return hit.seq.length ? { mi: hit.seq[0]!, exact: hit.exact } : null;
    const r = await this.ask(Array.from(state), hist, 'plan');
    if (r?.seq?.length) {
      // 前に覚えた「もどる」手順は捨てる（古い道がまざって ぐるぐる回らないように）
      for (const [k, v] of this.path) if (!v.exact) this.path.delete(k);
      this.remember(state, r.seq, false, r.exact);
      return { mi: r.seq[0]!, exact: r.exact };
    }
    await this.boot;
    return null;
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}
