import test from 'node:test';
import assert from 'node:assert/strict';

import { createTurnScheduler, restoreTurnScheduler } from '../src/js/rotation.js';

const FIVE_PLAYERS = [
  { id: 'A', name: 'Alice' },
  { id: 'B', name: 'Bob' },
  { id: 'C', name: 'Clara' },
  { id: 'D', name: 'Dan' },
  { id: 'E', name: 'Eve' }
];

test('Ring mode with odd N=5 produces exact A->B, C->D, E->A, B->C, D->E sequence with zero back-to-back player repeats', () => {
  const sched = createTurnScheduler({ mode: 'ring', players: FIVE_PLAYERS });

  const turns = [];
  for (let i = 0; i < 6; i++) {
    const t = sched.current();
    turns.push(`${t.actorId}->${t.guesserId}`);
    sched.advance();
  }

  assert.deepEqual(turns, ['A->B', 'C->D', 'E->A', 'B->C', 'D->E', 'A->B']);

  // Verify zero player overlap between any two consecutive turns
  for (let i = 1; i < turns.length; i++) {
    const prev = turns[i - 1].split('->');
    const curr = turns[i].split('->');
    assert.equal(prev.some((id) => curr.includes(id)), false, `No overlap between ${turns[i - 1]} and ${turns[i]}`);
  }
});

test('Ring mode with odd N=3 visits every directed pair A->B, C->A, B->C', () => {
  const sched = createTurnScheduler({ mode: 'ring', players: FIVE_PLAYERS.slice(0, 3) });
  const turns = [];
  for (let i = 0; i < 4; i++) {
    const t = sched.current();
    turns.push(`${t.actorId}->${t.guesserId}`);
    sched.advance();
  }
  assert.deepEqual(turns, ['A->B', 'C->A', 'B->C', 'A->B']);
});

test('Ring mode with even N=4 and N=6 alternates even pairs then odd pairs so every player acts and guesses once per cycle', () => {
  const sched4 = createTurnScheduler({ mode: 'ring', players: FIVE_PLAYERS.slice(0, 4) });
  const turns4 = [];
  for (let i = 0; i < 5; i++) {
    const t = sched4.current();
    turns4.push(`${t.actorId}->${t.guesserId}`);
    sched4.advance();
  }
  assert.deepEqual(turns4, ['A->B', 'C->D', 'B->C', 'D->A', 'A->B']);

  const sixPlayers = [...FIVE_PLAYERS, { id: 'F', name: 'Fay' }];
  const sched6 = createTurnScheduler({ mode: 'ring', players: sixPlayers });
  const turns6 = [];
  for (let i = 0; i < 7; i++) {
    const t = sched6.current();
    turns6.push(`${t.actorId}->${t.guesserId}`);
    sched6.advance();
  }
  assert.deepEqual(turns6, ['A->B', 'C->D', 'E->F', 'B->C', 'D->E', 'F->A', 'A->B']);
});

test('Team mode cycles teams and rotates actors independently within uneven teams, and serializes/restores cleanly', () => {
  const teams = [
    { id: 't1', name: 'Vermilion', playerIds: ['A', 'B', 'C'] },
    { id: 't2', name: 'Cobalt', playerIds: ['D', 'E'] }
  ];
  const sched = createTurnScheduler({ mode: 'teams', teams, players: FIVE_PLAYERS });

  const turns = [];
  for (let i = 0; i < 4; i++) {
    const t = sched.current();
    turns.push(`${t.teamId}:${t.actorId}`);
    sched.advance();
  }
  assert.deepEqual(turns, ['t1:A', 't2:D', 't1:B', 't2:E']);

  // Serialize mid-game and restore
  const snap = sched.serialize();
  const restored = restoreTurnScheduler(snap);
  const nextTwo = [];
  for (let i = 0; i < 2; i++) {
    const t = restored.current();
    nextTwo.push(`${t.teamId}:${t.actorId}`);
    restored.advance();
  }
  assert.deepEqual(nextTwo, ['t1:C', 't2:D']);
});

test('Team mode supports picking which team starts first via startingTeamId and preserves it across serialize/restore', () => {
  const teams = [
    { id: 't1', name: 'Rouge', playerIds: ['A', 'B'] },
    { id: 't2', name: 'Bleu', playerIds: ['C', 'D'] },
    { id: 't3', name: 'Jaune', playerIds: ['E'] }
  ];
  const sched = createTurnScheduler({ mode: 'teams', teams, players: FIVE_PLAYERS, startingTeamId: 't2' });

  const turns = [];
  for (let i = 0; i < 4; i++) {
    const t = sched.current();
    turns.push(`${t.teamId}:${t.actorId}`);
    sched.advance();
  }
  assert.deepEqual(turns, ['t2:C', 't3:E', 't1:A', 't2:D']);

  const restored = restoreTurnScheduler(sched.serialize());
  assert.equal(restored.current().teamId, 't3');
});
