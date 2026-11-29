import { arrowSvg, sceneUri } from '../art.ts';
import { iconGear } from '../icons.ts';
import { openDevSheet, openSettingsSheet } from '../sheets.ts';
import type { Deps } from '../types.ts';

// ホームの絵: 3×3 の猫の絵の左上の 2×2 が、くるっ くるっと まわる（コード製。reduced-motion では止める）
const BLOCK: [number, number][] = [[0.5, 0.5], [1.5, 0.5], [1.5, 1.5], [0.5, 1.5]]; // 左上・右上・右下・左下のタイルの中心（マス単位）
const BLOCK_IDX = [0, 1, 4, 3]; // その位置の 3×3 での番号
const spring = (s: number): number => {
  if (s <= 0) return 0;
  if (s >= 0.8) return 1;
  const z = 0.62;
  const w = 15;
  const wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * s) * (Math.cos(wd * s) + ((z * w) / wd) * Math.sin(wd * s));
};

const heroHtml = (): string => {
  const tiles = Array.from({ length: 9 }, (_, i) => {
    const r = Math.floor(i / 3);
    const c = i % 3;
    return `<div class="hero-tile" data-i="${i}" style="background-position:${c * 50}% ${r * 50}%;transform:translate(${c * 100}%,${r * 100}%)"><span class="hero-face"></span></div>`;
  }).join('');
  return `<div class="hero-board" role="img" aria-label="猫の絵のタイルが くるくる まわる絵" style="--pic:${sceneUri(0, 3, 3)}">${tiles}<span class="hero-dot">${arrowSvg(1, 22)}</span></div>`;
};

export function renderHome(root: HTMLElement, deps: Deps): () => void {
  const { store } = deps;
  let raf = 0;
  const draw = (): void => {
    const total = store.total();
    root.innerHTML = `
      <div class="app app-home home-screen">
        <div class="home-top">
          <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
        </div>
        <div class="home">
          <div class="home-hero">${heroHtml()}</div>
          <h1 class="home-title">くるくるにゃんこ</h1>
          <p class="home-sub">くるっと まわして 猫の絵を そろえよう</p>
          <div class="home-buttons">
            <button class="home-btn primary resume-btn" type="button">${total > 0 ? 'つづきから' : 'はじめる'}</button>
            <button class="home-btn select-btn" type="button">ステージをえらぶ</button>
          </div>
        </div>
        <button class="dev-pill" type="button">テスト用</button>
      </div>`;
    startDemo();
  };

  const startDemo = (): void => {
    cancelAnimationFrame(raf);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const tiles = BLOCK_IDX.map((i) => root.querySelector<HTMLElement>(`.hero-tile[data-i="${i}"]`)!);
    if (tiles.some((t) => !t)) return;
    const t0 = performance.now();
    const frame = (now: number): void => {
      const t = (now - t0) / 1000;
      const turn = Math.floor(t / 1.7); // 1.7 秒ごとに 1 回まわる
      const k = spring(t - turn * 1.7 - 0.5);
      const theta = ((turn % 4) + k) * (Math.PI / 2);
      const cs = Math.cos(theta);
      const sn = Math.sin(theta);
      BLOCK.forEach(([bx, by], i) => {
        const ox = bx - 1;
        const oy = by - 1;
        const x = 1 + ox * cs - oy * sn - 0.5;
        const y = 1 + ox * sn + oy * cs - 0.5;
        tiles[i]!.style.transform = `translate(${(x * 100).toFixed(2)}%,${(y * 100).toFixed(2)}%)`;
      });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  };

  draw();
  const onClick = (ev: Event): void => {
    const t = ev.target as HTMLElement;
    if (t.closest('.resume-btn')) deps.go({ screen: 'play', levelId: store.firstUncleared() });
    else if (t.closest('.select-btn')) deps.go({ screen: 'select' });
    else if (t.closest('.settings-btn')) openSettingsSheet();
    else if (t.closest('.dev-pill')) openDevSheet(store, draw);
  };
  root.addEventListener('click', onClick);
  return () => {
    cancelAnimationFrame(raf);
    root.removeEventListener('click', onClick);
  };
}
