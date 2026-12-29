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

test('Single-Phone Ring mode: R1 passing rule + override, fixPrevious, Foul ends turn, points go to BOTH actor & guesser, clean round transition', () => {
  const engine = createGameEngine({
    bowl: BOWL,
    mode: 'ring',
    players: PLAYERS,
    rounds: DEFAULT_ROUNDS,
    turnDurationSec: 30,
    playMode: 'single',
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

  // Active card moved to next card; flanking fixPrevious can flip card #1 from passed -> got_it without losing active card!
  const secondCardId = engine.getActorView().activeCard.id;
  assert.notEqual(secondCardId, firstCardId);
  assert.equal(engine.fixPrevious('got_it').ok, true);
  assert.equal(engine.getActorView().activeCard.id, secondCardId);

  // Mark second card Foul -> immediately ends turn & enters turn_recap
  const foulRes = engine.markFoul();
  assert.equal(foulRes.ok, true);
  assert.equal(engine.snapshot().phase, 'turn_recap');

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

test('Dual-Phone mode: Actor taps NEXT CARD with zero latency, Referee sees ZERO secret cards, blind-safe recap & selective Miss->GotIt approval', () => {
  const teams = [
    { id: 't1', name: 'Rouge', playerIds: ['A', 'B'] },
    { id: 't2', name: 'Bleu', playerIds: ['C', 'D'] }
  ];
  const engine = createGameEngine({
    bowl: BOWL,
    mode: 'teams',
    teams,
    players: PLAYERS.slice(0, 4),
    rounds: DEFAULT_ROUNDS,
    turnDurationSec: 30,
    playMode: 'dual',
    rng: createSeededRng(5)
  });

  // Swap phones is allowed between turns
  assert.equal(engine.snapshot().rolesSwapped, false);
  assert.equal(engine.swapDualRoles().ok, true);
  assert.equal(engine.snapshot().rolesSwapped, true);

  engine.startTurn();
  // Swap blocked mid-turn
  assert.equal(engine.swapDualRoles().ok, false);

  // Referee view NEVER reveals any secret card name during active play!
  const refActiveJson = JSON.stringify(engine.getRefereeView());
  for (const card of BOWL) {
    assert.equal(refActiveJson.includes(card.name.en), false, `Referee must not see ${card.name.en}`);
    assert.equal(refActiveJson.includes(card.name.fr), false, `Referee must not see ${card.name.fr}`);
  }

  // Actor sees card #1 and taps NEXT CARD -> immediately advances to card #2, queues card #1 as pending
  const card1 = engine.getActorView().activeCard;
  engine.actorNextCard();
  const card2 = engine.getActorView().activeCard;
  assert.notEqual(card2.id, card1.id);
  assert.equal(engine.getRefereeView().pendingCount, 1);

  // Actor taps NEXT CARD again before Referee has even judged card #1
  engine.actorNextCard();
  assert.equal(engine.getRefereeView().pendingCount, 2);

  // Referee judges card #1 = Got It, card #2 = Passed
  engine.refereeJudge('got_it');
  engine.refereeJudge('passed');
  assert.equal(engine.getRefereeView().pendingCount, 0);

  // Timer expires while card #3 is active -> transitions to turn_recap
  engine.timeExpired();
  assert.equal(engine.snapshot().phase, 'turn_recap');

  // Referee STILL sees zero card names in recap initially
  const refRecapBefore = JSON.stringify(engine.getRefereeView());
  assert.equal(refRecapBefore.includes(card1.name.en), false);
  assert.equal(refRecapBefore.includes(card2.name.en), false);

  // Actor fixes card #1 (Got It -> Passed): stays COMPLETELY BLIND to Referee!
  engine.recapToggleCard(0, 'passed');
  assert.equal(engine.getRefereeView().pendingApprovals.length, 0);
  assert.equal(JSON.stringify(engine.getRefereeView()).includes(card1.name.en), false);

  // Actor fixes card #2 (Passed -> Got It): surfaces ONLY card #2 to Referee for approval!
  engine.recapToggleCard(1, 'got_it');
  const approvals = engine.getRefereeView().pendingApprovals;
  assert.equal(approvals.length, 1);
  assert.equal(approvals[0].entryIndex, 1);
  assert.equal(approvals[0].card.id, card2.id);
  // Card #1 and Card #3 remain hidden from Referee!
  assert.equal(JSON.stringify(engine.getRefereeView()).includes(card1.name.en), false);

  // Confirming recap is blocked while approval is pending
  assert.equal(engine.confirmTurnRecap().ok, false);

  // Referee approves card #2 -> now recap confirms cleanly and awards Team 1 (+1 pt for R1)
  engine.refereeResolveApproval(1, true);
  assert.equal(engine.confirmTurnRecap().ok, true);
  assert.equal(engine.snapshot().scores.t1, 1);
  assert.equal(engine.snapshot().scores.t2, 0);
  assert.equal(engine.snapshot().remainingCount, 2);
});

test('Dual-Phone refereeFoul immediately halts turn, and serialize/restore preserves full mid-game state', () => {
  const engine = createGameEngine({
    bowl: BOWL,
    mode: 'ring',
    players: PLAYERS,
    rounds: [
      ...DEFAULT_ROUNDS,
      { id: 'r4', key: 'statue', points: 4, allowPass: true }
    ],
    turnDurationSec: 45,
    playMode: 'dual',
    rng: createSeededRng(17)
  });

  engine.startTurn();
  engine.actorNextCard(); // card 1 pending (defaults to got_it)
  engine.refereeFoul(); // foul on active/pending halts turn immediately
  assert.equal(engine.snapshot().phase, 'turn_recap');
  assert.equal(engine.getActorView().activeCard, null);

  // Serialize and restore cleanly
  const saved = engine.serialize();
  const restored = restoreGameEngine(saved);
  assert.equal(restored.snapshot().phase, 'turn_recap');
  assert.equal(restored.snapshot().rounds.length, 4);
  assert.equal(restored.snapshot().rounds[3].points, 4);
});
