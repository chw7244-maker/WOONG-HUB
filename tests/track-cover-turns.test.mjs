import assert from 'node:assert/strict';
import test from 'node:test';
import { coverTurn, workerCoverLimit } from '../src/lib/track-cover.ts';

test('결산 covers ask the worker only a few at a time and the next one starts when a turn is freed', async () => {
  const frees = [];
  let started = 0;
  for (let n = 0; n < workerCoverLimit + 3; n++) void coverTurn().then(free => { started++; frees.push(free); });
  await new Promise(r => setTimeout(r, 0));
  assert.equal(started, workerCoverLimit);
  frees[0]();
  frees[0](); // freeing twice gives back only one turn
  await new Promise(r => setTimeout(r, 0));
  assert.equal(started, workerCoverLimit + 1);
  frees.slice(1).forEach(free => free());
  await new Promise(r => setTimeout(r, 0));
  assert.equal(started, workerCoverLimit + 3);
  frees.forEach(free => free());
});
