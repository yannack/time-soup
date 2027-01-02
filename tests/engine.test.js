import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameEngine, restoreGameEngine } from '../src/js/engine.js';

function createSeededRng(seed = 101) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const PLAYERS = [
  { id: 'A', name: 'Alice' },
  { id: 'B', name: 'Bob' },
  { id: 'C', name: 'Clara' },
  { id: 'D', name: 'Dan' },
  { id: 'E', name: 'Eve' }
];

const BOWL = [
  { id: 'c1', name: { en: 'Marie Curie', fr: 'Marie Curie' }, hint: { en: 'Physicist', fr: 'Physicienne' } },
  { id: 'c2', name: { en: 'Asterix', fr: 'Astérix' }, hint: { en: 'Gaul', fr: 'Gaulois' } },
  { id: 'c3', name: { en: 'Barack Obama', fr: 'Barack Obama' }, hint: { en: 'President', fr: 'Président' } }
];

const DEFAULT_ROUNDS = [
  { id: 'r1', key: 'free_speech', points: 1, allowPass: false },
  { id: 'r2', key: 'one_word', points: 2, allowPass: true },
  { id: 'r3', key: 'mime', points: 3, allowPass: true }
];

test('Single-Phone Ring mode: R1 passing rule + override, Foul ends turn, End-of-Turn Recap fixes calls, points go to BOTH actor & guesser, clean round transition', () => {
  const engine = createGameEngine({
    bowl: BOWL,
    mode: 'ring',
    players: PLAYERS,
    rounds: DEFAULT_ROUNDS,
    turnDurationSec: 30,
    rng: createSeededRng(1)
  });

  assert.equal(engine.snapshot().phase, 'turn_ready');
  assert.equal(engine.snapshot().currentTurn.actorId, 'A');
  assert.equal(engine.snapshot().currentTurn.guesserId, 'B');

  engine.startTurn();
  assert.equal(engine.snapshot().phase, 'turn_active');
  const firstCardId = engine.getActorView().activeCard.id;

  // R1 passing is disallowed by default without override
  assert.equal(engine.markPass().ok, false);
  // Override passing IS allowed (e.g. kids mercy)
  assert.equal(engine.markPass({ override: true }).ok, true);

  const secondCardId = engine.getActorView().activeCard.id;
  assert.notEqual(secondCardId, firstCardId);

  // Mark second card Foul -> immediately ends turn & enters turn_recap
  const foulRes = engine.markFoul();
  assert.equal(foulRes.ok, true);
  assert.equal(engine.snapshot().phase, 'turn_recap');

  // Fix first card in End-of-Turn Recap (passed -> got_it)
  assert.equal(engine.recapToggleCard(0, 'got_it').ok, true);

  // Confirm recap: 1 card got_it (+1 pt to Alice AND +1 pt to Bob), 1 fouled card returned to remaining deck (2 left)
  engine.confirmTurnRecap();
  let snap = engine.snapshot();
  assert.equal(snap.scores.A, 1);
  assert.equal(snap.scores.B, 1);
  assert.equal(snap.scores.C, 0);
  assert.equal(snap.remainingCount, 2);
  assert.equal(snap.phase, 'turn_ready');
  // Next turn in Ring mode: C -> D
  assert.equal(snap.currentTurn.actorId, 'C');
  assert.equal(snap.currentTurn.guesserId, 'D');

  // C->D guesses remaining 2 cards -> bowl empties -> turn_recap -> confirm -> round_complete!
  engine.startTurn();
  engine.markGotIt();
  engine.markGotIt();
  assert.equal(engine.snapshot().phase, 'turn_recap');
  engine.confirmTurnRecap();

  snap = engine.snapshot();
  assert.equal(snap.phase, 'round_complete');
  assert.equal(snap.scores.C, 2);
  assert.equal(snap.scores.D, 2);

  // Start Round 2 (2 pts/card): fresh deck of 3 cards, next actor/guesser in rotation is E -> A (no timer carryover)
  engine.startNextRound();
  snap = engine.snapshot();
  assert.equal(snap.phase, 'turn_ready');
  assert.equal(snap.roundIndex, 1);
  assert.equal(snap.remainingCount, 3);
  assert.equal(snap.currentTurn.actorId, 'E');
  assert.equal(snap.currentTurn.guesserId, 'A');
});

test('Team mode respects startingTeamId, scores per team, handles timeExpired + recap edits, and serializes/restores cleanly with optional Round 4', () => {
  const teams = [
    { id: 't1', name: 'Rouge', playerIds: ['A', 'B'] },
    { id: 't2', name: 'Bleu', playerIds: ['C', 'D'] }
  ];
  const engine = createGameEngine({
    bowl: BOWL,
    mode: 'teams',
    teams,
    players: PLAYERS.slice(0, 4),
    startingTeamId: 't2',
    rounds: [
      ...DEFAULT_ROUNDS,
      { id: 'r4', key: 'statue', points: 4, allowPass: true }
    ],
    turnDurationSec: 45,
    rng: createSeededRng(17)
  });

  // Team 2 (Bleu) starts first as chosen
  assert.equal(engine.snapshot().currentTurn.teamId, 't2');
  assert.equal(engine.snapshot().currentTurn.actorId, 'C');

  engine.startTurn();
  engine.markGotIt();
  engine.timeExpired();
  assert.equal(engine.snapshot().phase, 'turn_recap');
  assert.equal(engine.getActorView().activeCard, null);

  // Serialize and restore mid-recap
  const restored = restoreGameEngine(engine.serialize());
  assert.equal(restored.snapshot().phase, 'turn_recap');
  assert.equal(restored.snapshot().rounds.length, 4);
  assert.equal(restored.snapshot().rounds[3].points, 4);

  restored.confirmTurnRecap();
  assert.equal(restored.snapshot().scores.t2, 1);
  assert.equal(restored.snapshot().scores.t1, 0);
  assert.equal(restored.snapshot().currentTurn.teamId, 't1');
});

test('End-of-Turn Recap pins any timed-out buzzer-beater card at the top and toggling it to got_it completes the round if it was the last card', () => {
  const engine = createGameEngine({
    bowl: BOWL,
    mode: 'ring',
    players: PLAYERS,
    rounds: DEFAULT_ROUNDS,
    turnDurationSec: 30,
    rng: createSeededRng(11)
  });

  engine.startTurn();
  engine.markGotIt();
  engine.markGotIt();
  // 3rd (final) card is active when timer expires
  const finalCardId = engine.getActorView().activeCard.id;
  engine.timeExpired();

  const view = engine.getActorView();
  assert.equal(view.phase, 'turn_recap');
  assert.equal(Array.isArray(view.recapEntries), true, 'getActorView exposes ordered recapEntries');
  assert.equal(view.recapEntries.length, 3);
  // Timed-out buzzer-beater card must be pinned FIRST (position 0) while preserving its original entry index
  assert.equal(view.recapEntries[0].status, 'timeout');
  assert.equal(view.recapEntries[0].card.id, finalCardId);

  // Toggling that buzzer-beater card to got_it via its original index awards points and finishes Round 1!
  assert.equal(engine.recapToggleCard(view.recapEntries[0].index, 'got_it').ok, true);
  const res = engine.confirmTurnRecap();
  assert.equal(res.ok, true);
  assert.equal(res.gotItCount, 3);
  assert.equal(res.phase, 'round_complete');
});
