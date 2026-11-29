import { defineConfig } from 'vite';

// GitHub Pages のプロジェクトページは /kurukuru-nyanko/ 配下。本番ビルドだけベースパスを付ける。
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/kurukuru-nyanko/' : '/',
}));
