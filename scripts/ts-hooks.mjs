/**
 * Крючок разрешения модулей для `node --experimental-strip-types`: Node умеет
 * исполнять TypeScript напрямую, но не угадывает расширения. Игра импортирует
 * файлы без расширений (`from '../core/math'`), поэтому здесь дописываем `.ts`
 * или `/index.ts`, если файл существует. Нужен только самопроверке — в сборку
 * не попадает.
 */
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({
  resolve(spec, ctx, next) {
    try {
      return next(spec, ctx);
    } catch (err) {
      if (!spec.startsWith('.') && !spec.startsWith('/')) throw err;
      const base = new URL(spec, ctx.parentURL ?? 'file:///');
      for (const ext of ['.ts', '.tsx', '/index.ts', '/index.tsx']) {
        const url = new URL(base.href + ext);
        if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
      }
      throw err;
    }
  },
});
