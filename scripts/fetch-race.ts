/** 경기를 미리 받아 둔다: npm run fetch -- 11436 9693 */
import { join } from 'node:path';
import { createClient } from '../server/openf1.ts';
import { createStore } from '../server/store.ts';

const keys = process.argv.slice(2).map(Number);
if (!keys.length || keys.some(k => !Number.isInteger(k))) { console.error('사용법: npm run fetch -- <session_key> …'); process.exit(1); }
const store = createStore({ dir: join(import.meta.dirname, '..', 'data'), api: createClient() });
for (const key of keys) {
  const began = Date.now();
  const s = await store.prepare(key);
  let playable = 0;
  const timer = setInterval(() => { if (s.playable && !playable) playable = Date.now() - began; }, 100);
  await store.wait(key);
  clearInterval(timer);
  console.log(`${key} ${s.phase} ${s.done}/${s.total} 재생가능 ${(playable / 1000).toFixed(1)}s 전체 ${((Date.now() - began) / 1000).toFixed(1)}s ${s.error ?? ''}`);
  if (s.phase === 'error') process.exitCode = 1;
}
