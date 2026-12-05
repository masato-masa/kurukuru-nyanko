import { Hinter } from '../../hint.ts';
import { getLevel, nextLevelId, ALL_LEVELS } from '../../levels.ts';
import { WORLD_CONF, applyMv, compile, isSolved, keyOf, starsOf, worldIndexOf, type Mv } from '../../logic.ts';
import { arrowSvg, pinSvg, sceneUri, slideSvg } from '../art.ts';
import { iconBack, iconGear, iconHelp, iconHint, iconReset, iconUndo } from '../icons.ts';
import { openHelpSheet, openSettingsSheet } from '../sheets.ts';
import { sfx } from '../sfx.ts';
import type { Deps } from '../types.ts';


/** 画面の見出し用: 全ステージを通した番号（1 始まり） */
const stageNo = (id: string): number => ALL_LEVELS.findIndex((l) => l.id === id) + 1;
const stars = (n: number): string => [0, 1, 2].map((i) => `<span class="star${i < n ? ' on' : ''}">★</span>`).join('');
const reduced = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const MARGIN = 44; // ずらしの ▲▼◀▶ を置く盤の外の幅（px）
const MAX_T = 128; // 1 マスの最大（px）
const MIN_T = 36;

/** バネ（少しだけ行き過ぎて戻る）。s は秒。0 → 1 */
const spring = (s: number): number => {
  if (s <= 0) return 0;
  const z = 0.64;
  const w = 17;
  const wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * s) * (Math.cos(wd * s) + ((z * w) / wd) * Math.sin(wd * s));
};
const SETTLE = 0.7; // 秒。これを過ぎたら止まったことにする

interface Anim {
  fx: number;
  fy: number;
  fa: number;
  tx: number;
  ty: number;
  ta: number;
  t0: number;
  /** 盤の端を またぐ動き: 出ていく向き（単位ベクトル）。端から出て、反対側から入る */
  wrap: { dx: number; dy: number } | null;
}
interface Snap {
  state: Uint8Array;
  acc: number[];
}

const dirWord = (m: Mv): string => {
  const d = m.def;
  if (d.t === 'rot') return `${d.s === 3 ? '3×3 を ' : ''}${d.d === 1 ? '右' : '左'}周り`;
  if (d.t === 'row') return d.d === 1 ? '右へずらす' : '左へずらす';
  return d.d === 1 ? '下へずらす' : '上へずらす';
};

export function renderGame(root: HTMLElement, levelId: string, deps: Deps): () => void {
  const def = getLevel(levelId);
  if (!def) {
    deps.go({ screen: 'home' });
    return () => {};
  }
  const level = def;
  const C = compile(level);
  const { rows, cols, n } = C;
  const wi = worldIndexOf(level.id);
  const next = nextLevelId(level.id);
  const noMotion = reduced();
  const hasRow = C.mvs.some((m) => m.def.t === 'row');
  const hasCol = C.mvs.some((m) => m.def.t === 'col');
  const mx = hasRow ? MARGIN : 0;
  const my = hasCol ? MARGIN : 0;

  // ---- 状態 ----
  const acc0 = new Array<number>(n).fill(0); // タイルごとの「回した回数」（符号つき。見た目の角度 = acc × 90°）
  let snaps: Snap[] = [{ state: C.start, acc: acc0 }];
  let moves: number[] = [];
  let stash: { snaps: Snap[]; moves: number[] } | null = null; // やりなおしを取り消す用
  let cleared = false;
  let disposed = false;
  let hintMove = -1;
  let hintTimer = 0;
  let noteTimer = 0;
  let overlayTimer = 0;
  let raf = 0;
  let t = 60; // 1 マスの大きさ（px）
  const hinter = new Hinter(level);
  let hinting = false;

  const cur = (): Snap => snaps[snaps.length - 1]!;

  // ---- DOM ----
  const sceneIdx = (wi * 5 + Number(level.id.split('-')[1]) - 1) % 40;
  root.innerHTML = `
    <div class="app game-screen">
      <header class="header">
        <div class="header-row">
          <div class="header-left"><button class="icon-btn back-btn" type="button" aria-label="戻る">${iconBack()}</button></div>
          <h1 class="title">ステージ ${stageNo(level.id)}</h1>
          <div class="header-actions">
            <button class="icon-btn help-btn" type="button" aria-label="遊びかた">${iconHelp()}</button>
            <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
          </div>
        </div>
        <div class="status-bar">
          <span class="stat"><span class="stat-label">手数</span><span class="stat-num moves">0</span><span class="stat-label">/ 目安 ${level.par}</span></span>
          <span class="stat"><span class="stat-label">もとどおり</span><span class="stat-num ok">0</span><span class="stat-label">/ ${n}</span></span>
        </div>
      </header>
      <div class="board-wrap"><div class="stage"><div class="board" role="group" aria-label="猫の絵のタイル。点をタップして、周りのタイルをまわす"></div></div></div>
      <p class="msg" aria-live="polite"></p>
      <p class="sr-only" aria-live="polite"></p>
      <footer class="footer tools">
        <button class="tool undo-btn" type="button" aria-label="一つ戻す" disabled>${iconUndo()}</button>
        <button class="tool retry-btn" type="button" aria-label="やり直し">${iconReset()}</button>
        <button class="tool hint-btn" type="button" aria-label="ヒント">${iconHint()}</button>
      </footer>
      <div class="overlay game-message" hidden>
        <div class="sheet message-card">
          <p class="message-title">揃った！</p>
          <p class="message-stars"></p>
          <p class="message-sub"></p>
          <div class="message-buttons">
            <button class="sheet-btn next-btn" type="button">次へ</button>
            <button class="sheet-btn quiet again-btn" type="button">もう一度</button>
            <button class="sheet-btn quiet select-btn" type="button">ステージへ</button>
          </div>
        </div>
      </div>
    </div>`;
  const q = <T extends HTMLElement>(s: string): T => root.querySelector<T>(s)!;
  const wrap = q('.board-wrap');
  const stage = q('.stage');
  const board = q('.board');
  const msgEl = q('.msg');
  const srEl = q('.sr-only');
  const undoBtn = q<HTMLButtonElement>('.undo-btn');
  if (!next) q('.next-btn').setAttribute('hidden', '');
  board.style.setProperty('--pic', sceneUri(sceneIdx, cols, rows));

  // タイル（絵の場所 p ごとに 1 枚）
  const tiles: HTMLElement[] = [];
  for (let p = 0; p < n; p++) {
    const el = document.createElement('div');
    el.className = 'tile';
    el.dataset.p = String(p);
    el.innerHTML = `<div class="face"><span class="tn">${p + 1}</span>${C.fixed[p] ? `<span class="pin">${pinSvg()}</span>` : ''}</div>`;
    if (C.fixed[p]) el.classList.add('fixed');
    board.appendChild(el);
    tiles.push(el);
  }
  const hl = document.createElement('div');
  hl.className = 'hl';
  board.appendChild(hl);

  // 押す点・ずらしボタン
  interface Ctl {
    el: HTMLButtonElement;
    mi: number;
  }
  const ctls: Ctl[] = [];
  C.mvs.forEach((m, mi) => {
    const d = m.def;
    const el = document.createElement('button');
    el.type = 'button';
    el.dataset.move = String(mi);
    if (d.t === 'rot') {
      el.className = `dot ${d.s === 3 ? 'big' : ''} ${d.d === 1 ? 'cw' : 'ccw'}`;
      el.setAttribute('aria-label', `${d.r + 1} 行 ${d.c + 1} 列から ${d.s}×${d.s} を ${d.d === 1 ? '右' : '左'}周り`);
      el.innerHTML = `<span class="dot-in">${arrowSvg(d.d, 20)}</span>`;
      board.appendChild(el);
    } else {
      el.className = `slide-btn ${d.t}`;
      const dir = d.t === 'row' ? (d.d === 1 ? 1 : 3) : d.d === 1 ? 2 : 0;
      el.setAttribute('aria-label', d.t === 'row' ? `${d.r + 1} 行を ${d.d === 1 ? '右' : '左'}へずらす` : `${d.c + 1} 列を ${d.d === 1 ? '下' : '上'}へずらす`);
      el.innerHTML = `<span class="slide-in">${slideSvg(dir as 0 | 1 | 2 | 3)}</span>`;
      stage.appendChild(el);
    }
    ctls.push({ el, mi });
  });

  // ---- レイアウト（盤の大きさは JS が決める。操作では 1px も動かない）----
  const place = (c: Ctl): void => {
    const m = C.mvs[c.mi]!;
    const d = m.def;
    const el = c.el;
    if (d.t === 'rot') {
      const D = Math.min(t, 60);
      el.style.width = el.style.height = `${D}px`;
      el.style.left = `${m.x * t - D / 2}px`;
      el.style.top = `${m.y * t - D / 2}px`;
      el.style.setProperty('--d', `${Math.round(Math.min(D, 56) * (d.s === 3 ? 0.62 : 0.54))}px`);
    } else if (d.t === 'row') {
      el.style.width = `${MARGIN}px`;
      el.style.height = `${t}px`;
      el.style.top = `${my + d.r * t}px`;
      el.style.left = d.d === 1 ? `${mx + cols * t}px` : '0px';
    } else {
      el.style.height = `${MARGIN}px`;
      el.style.width = `${t}px`;
      el.style.left = `${mx + d.c * t}px`;
      el.style.top = d.d === 1 ? `${my + rows * t}px` : '0px';
    }
  };
  const layout = (): void => {
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    t = Math.max(MIN_T, Math.min(MAX_T, Math.floor(Math.min((w - 2 * mx) / cols, (h - 2 * my) / rows))));
    stage.style.width = `${cols * t + 2 * mx}px`;
    stage.style.height = `${rows * t + 2 * my}px`;
    board.style.left = `${mx}px`;
    board.style.top = `${my}px`;
    board.style.width = `${cols * t}px`;
    board.style.height = `${rows * t}px`;
    board.style.setProperty('--t', `${t}px`);
    board.style.setProperty('--pw', `${cols * t}px`);
    board.style.setProperty('--ph', `${rows * t}px`);
    for (let p = 0; p < n; p++) {
      const el = tiles[p]!;
      el.style.width = el.style.height = `${t}px`;
      el.style.backgroundPosition = '';
      const f = el.firstElementChild as HTMLElement;
      f.style.backgroundPosition = `${-(p % cols) * t}px ${-Math.floor(p / cols) * t}px`;
    }
    ctls.forEach(place);
    // 表示の位置を、今の状態へ合わせ直す（アニメーションは捨てる）
    syncPose();
  };

  // ---- タイルの見た目（位置・角度。バネでなめらかに）----
  const cx = new Float64Array(n);
  const cy = new Float64Array(n);
  const ca = new Float64Array(n);
  const anims: (Anim | null)[] = new Array(n).fill(null);
  const cellXY = (cell: number): [number, number] => [(cell % cols) * t, Math.floor(cell / cols) * t];
  const cellOf = (s: Uint8Array): number[] => {
    const out = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) out[s[i]! >> 2] = i;
    return out;
  };
  const setTf = (p: number, x: number, y: number, a: number, op = 1): void => {
    const el = tiles[p]!;
    el.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${a.toFixed(2)}deg)`;
    el.style.opacity = op >= 1 ? '' : String(op);
  };
  function syncPose(): void {
    const s = cur();
    const cells = cellOf(s.state);
    for (let p = 0; p < n; p++) {
      const [x, y] = cellXY(cells[p]!);
      cx[p] = x;
      cy[p] = y;
      ca[p] = s.acc[p]! * 90;
      anims[p] = null;
      setTf(p, x, y, ca[p]!);
      tiles[p]!.style.zIndex = '';
    }
  }
  /** 今の表示の位置から、状態 s（snap）の位置へ動かす */
  const retarget = (s: Snap): void => {
    const cells = cellOf(s.state);
    const now = performance.now();
    for (let p = 0; p < n; p++) {
      const [tx, ty] = cellXY(cells[p]!);
      const ta = s.acc[p]! * 90;
      if (Math.abs(tx - cx[p]!) < 0.01 && Math.abs(ty - cy[p]!) < 0.01 && Math.abs(ta - ca[p]!) < 0.01) {
        anims[p] = null;
        continue;
      }
      if (noMotion) {
        cx[p] = tx;
        cy[p] = ty;
        ca[p] = ta;
        anims[p] = null;
        setTf(p, tx, ty, ta);
        continue;
      }
      // 盤をまたぐ（1 マスずらしで 端から反対の端へ行く）動きは、端から出て 反対側から入る
      let wrapDir: Anim['wrap'] = null;
      const dxp = tx - cx[p]!;
      const dyp = ty - cy[p]!;
      if (Math.abs(dyp) < 0.01 && Math.abs(dxp) > t * 1.5) wrapDir = { dx: dxp > 0 ? -1 : 1, dy: 0 };
      else if (Math.abs(dxp) < 0.01 && Math.abs(dyp) > t * 1.5) wrapDir = { dx: 0, dy: dyp > 0 ? -1 : 1 };
      anims[p] = { fx: cx[p]!, fy: cy[p]!, fa: ca[p]!, tx, ty, ta, t0: now, wrap: wrapDir };
      tiles[p]!.style.zIndex = '5';
    }
    kick();
  };
  const frame = (now: number): void => {
    raf = 0;
    if (disposed) return;
    let busy = false;
    for (let p = 0; p < n; p++) {
      const a = anims[p];
      if (!a) continue;
      const sec = (now - a.t0) / 1000;
      if (sec >= SETTLE) {
        cx[p] = a.tx;
        cy[p] = a.ty;
        ca[p] = a.ta;
        anims[p] = null;
        setTf(p, a.tx, a.ty, a.ta);
        tiles[p]!.style.zIndex = '';
        continue;
      }
      busy = true;
      const k = spring(sec);
      let x: number;
      let y: number;
      let op = 1;
      if (a.wrap) {
        // 前半: 端から出ていく / 後半: 反対側から入ってくる
        const kk = Math.min(1.08, Math.max(0, k));
        if (kk < 0.5) {
          const u = kk / 0.5;
          x = a.fx + a.wrap.dx * t * u;
          y = a.fy + a.wrap.dy * t * u;
          op = 1 - 0.55 * u;
        } else {
          const u = (kk - 0.5) / 0.5;
          const ex = a.tx - a.wrap.dx * t;
          const ey = a.ty - a.wrap.dy * t;
          x = ex + (a.tx - ex) * u;
          y = ey + (a.ty - ey) * u;
          op = 0.45 + 0.55 * Math.min(1, u);
        }
      } else {
        x = a.fx + (a.tx - a.fx) * k;
        y = a.fy + (a.ty - a.fy) * k;
      }
      const ang = a.fa + (a.ta - a.fa) * k;
      cx[p] = x;
      cy[p] = y;
      ca[p] = ang;
      setTf(p, x, y, ang, op);
    }
    if (busy) raf = requestAnimationFrame(frame);
  };
  const kick = (): void => {
    if (!raf) raf = requestAnimationFrame(frame);
  };

  // ---- 表示 ----
  const okCount = (): number => {
    const s = cur().state;
    let k = 0;
    for (let i = 0; i < n; i++) if (s[i] === C.goal[i]) k++;
    return k;
  };
  const refresh = (): void => {
    q('.moves').textContent = String(moves.length);
    q('.ok').textContent = String(okCount());
    undoBtn.disabled = (moves.length === 0 && !stash) || cleared;
    const s = cur().state;
    for (let p = 0; p < n; p++) tiles[p]!.classList.toggle('home', s[p] === p * 4);
  };
  const baseMsg = (): string => (level.id.endsWith('-1') ? WORLD_CONF[wi]!.teach : '');
  const setMsg = (text: string, note = false, ms = 0): void => {
    window.clearTimeout(noteTimer);
    msgEl.textContent = text;
    msgEl.classList.toggle('note', note);
    if (ms) noteTimer = window.setTimeout(() => setMsg(baseMsg()), ms);
  };
  const persist = (): void => {
    if (cleared) return;
    if (moves.length === 0) deps.store.dropSave(level.id);
    else deps.store.setProgress(level.id, { h: moves.slice() });
  };
  const clearHint = (): void => {
    window.clearTimeout(hintTimer);
    undoBtn.classList.remove('hint');
    if (hintMove < 0) return;
    ctls[hintMove]?.el.classList.remove('hint');
    undoBtn.classList.remove('hint');
    hintMove = -1;
    hl.classList.remove('show');
  };
  /** 動かす範囲を盤の上で ふちどる */
  const showRegion = (mi: number): void => {
    const d = C.mvs[mi]!.def;
    let x = 0;
    let y = 0;
    let w = cols;
    let h = rows;
    if (d.t === 'rot') {
      x = d.c;
      y = d.r;
      w = h = d.s;
    } else if (d.t === 'row') {
      y = d.r;
      h = 1;
    } else {
      x = d.c;
      w = 1;
    }
    hl.style.left = `${x * t}px`;
    hl.style.top = `${y * t}px`;
    hl.style.width = `${w * t}px`;
    hl.style.height = `${h * t}px`;
    hl.classList.add('show');
  };
  const hideRegion = (): void => {
    if (hintMove >= 0) showRegion(hintMove);
    else hl.classList.remove('show');
  };

  // ---- 手を打つ ----
  const win = (): void => {
    cleared = true;
    clearHint();
    window.clearTimeout(noteTimer);
    setMsg('');
    const s = deps.store.record(level.id, moves.length, level.par);
    refresh();
    sfx.clear();
    board.classList.add('solved');
    root.classList.add('is-cleared');
    if (!noMotion) {
      for (let i = 0; i < 16; i++) {
        const sp = document.createElement('i');
        sp.className = 'spark';
        sp.style.left = `${8 + Math.random() * 84}%`;
        sp.style.top = `${8 + Math.random() * 84}%`;
        sp.style.animationDelay = `${Math.random() * 0.5}s`;
        sp.textContent = '✦';
        board.appendChild(sp);
      }
    }
    srEl.textContent = '揃った！';
    overlayTimer = window.setTimeout(() => {
      if (disposed) return;
      q('.message-stars').innerHTML = stars(s);
      q('.message-sub').textContent = `${moves.length} 手（目安 ${level.par} 手）`;
      q('.game-message').hidden = false;
    }, noMotion ? 250 : 1100);
  };

  const press = (mi: number): void => {
    if (cleared) return;
    clearHint();
    const m = C.mvs[mi]!;
    const before = cur();
    const prevOk = okCount();
    const ns = applyMv(before.state, m);
    const acc = before.acc.slice();
    // 動かしたマスのタイル: 向きが変わるぶんだけ 回した回数を足す（3 は −1）
    for (let i = 0; i < n; i++) {
      const dr = m.dr[i]!;
      if (dr) acc[before.state[i]! >> 2] = acc[before.state[i]! >> 2]! + (dr === 3 ? -1 : dr);
    }
    snaps.push({ state: ns, acc });
    moves.push(mi);
    stash = null;
    retarget(cur());
    const d = m.def;
    if (d.t === 'rot') sfx.turn(d.d);
    else sfx.slide();
    const ok = okCount();
    if (ok > prevOk) sfx.good(ok - prevOk);
    refresh();
    persist();
    setMsg(baseMsg());
    if (isSolved(ns, C.goal)) win();
  };

  const undo = (): void => {
    if (cleared) return;
    clearHint();
    if (moves.length === 0) {
      if (!stash) return;
      // やりなおしを取り消す
      snaps = stash.snaps;
      moves = stash.moves;
      stash = null;
    } else {
      snaps.pop();
      moves.pop();
    }
    sfx.back();
    retarget(cur());
    refresh();
    persist();
  };
  const retry = (): void => {
    if (cleared) return;
    clearHint();
    if (moves.length === 0) return;
    stash = { snaps, moves };
    snaps = [snaps[0]!];
    moves = [];
    sfx.back();
    retarget(cur());
    refresh();
    persist();
  };

  const hint = async (): Promise<void> => {
    if (cleared || hinting) return;
    hinting = true;
    clearHint();
    sfx.hint();
    setMsg('考え中…');
    const start = cur().state;
    const h = await hinter.next(start, moves.slice());
    hinting = false;
    if (disposed || cleared) return;
    if (cur().state !== start && keyOf(cur().state) !== keyOf(start)) return; // 考えているあいだに動かした
    if (h === null) {
      setMsg('ずいぶんはなれたよ。「戻す」か「やり直し」でもどろう', true, 4200);
      undoBtn.classList.add('hint');
      hintMove = -2;
      hintTimer = window.setTimeout(() => {
        undoBtn.classList.remove('hint');
        hintMove = -1;
      }, 3500);
      return;
    }
    const mi = h.mi;
    hintMove = mi;
    ctls[mi]!.el.classList.add('hint');
    showRegion(mi);
    setMsg(h.exact ? `ここを押すといいよ（${dirWord(C.mvs[mi]!)}）` : `ずいぶんはなれたので、まずもどるよ。ここを押す（${dirWord(C.mvs[mi]!)}）`, true);
    window.clearTimeout(hintTimer);
    hintTimer = window.setTimeout(clearHint, 6000);
  };

  // ---- 入力 ----
  const onDown = (ev: PointerEvent): void => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-move]');
    if (!b || cleared) return;
    showRegion(Number(b.dataset.move));
    sfx.press();
  };
  const onUp = (): void => {
    if (hintMove >= 0) showRegion(hintMove);
    else hl.classList.remove('show');
  };
  const onClick = (ev: Event): void => {
    const el = ev.target as HTMLElement;
    const b = el.closest<HTMLButtonElement>('[data-move]');
    if (b) {
      press(Number(b.dataset.move));
      hideRegion();
      return;
    }
    if (el.closest('.back-btn')) deps.go({ screen: 'select' });
    else if (el.closest('.help-btn')) openHelpSheet();
    else if (el.closest('.settings-btn')) openSettingsSheet();
    else if (el.closest('.undo-btn')) undo();
    else if (el.closest('.retry-btn')) retry();
    else if (el.closest('.hint-btn')) void hint();
    else if (el.closest('.next-btn') && next) deps.go({ screen: 'play', levelId: next });
    else if (el.closest('.again-btn')) deps.go({ screen: 'play', levelId: level.id });
    else if (el.closest('.select-btn')) deps.go({ screen: 'select' });
    else if (el.closest('.tile') && !cleared) {
      sfx.miss();
      setMsg('● の点をタップしてね', true, 1600);
    }
  };
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointerup', onUp);
  root.addEventListener('pointercancel', onUp);
  root.addEventListener('click', onClick);
  const ro = new ResizeObserver(() => layout());
  ro.observe(wrap);
  window.addEventListener('orientationchange', layout);

  // ---- 開始 ----
  // 途中のようすがあれば、押した手を順に かけて戻す
  const saved = deps.store.progress(level.id);
  if (saved && saved.h.every((m) => m >= 0 && m < C.mvs.length)) {
    for (const mi of saved.h) {
      const b = cur();
      const m = C.mvs[mi]!;
      const acc = b.acc.slice();
      for (let i = 0; i < n; i++) {
        const dr = m.dr[i]!;
        if (dr) acc[b.state[i]! >> 2] = acc[b.state[i]! >> 2]! + (dr === 3 ? -1 : dr);
      }
      snaps.push({ state: applyMv(b.state, m), acc });
      moves.push(mi);
    }
    if (isSolved(cur().state, C.goal)) {
      snaps = [snaps[0]!];
      moves = [];
    }
  }
  layout();
  refresh();
  setMsg(baseMsg());

  return () => {
    disposed = true;
    window.clearTimeout(hintTimer);
    window.clearTimeout(noteTimer);
    window.clearTimeout(overlayTimer);
    cancelAnimationFrame(raf);
    ro.disconnect();
    window.removeEventListener('orientationchange', layout);
    root.removeEventListener('pointerdown', onDown);
    root.removeEventListener('pointerup', onUp);
    root.removeEventListener('pointercancel', onUp);
    root.removeEventListener('click', onClick);
    hinter.dispose();
  };
}
