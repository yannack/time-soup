import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createSetupState,
  createNextGameSetup,
  submitContributionBatch,
  addHostDbTopUp,
  getBlindRosterSummary,
  addPlayer,
  renamePlayer,
  removePlayer,
  assignTeams,
  autoBalanceTeams,
  finalizeBowl,
  TEAM_COLOR_NAMES
} from '../src/js/setup.js';

function createSeededRng(seed = 99) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('contributors can submit custom + DB cards up to maxPerPlayer, edit before Done, re-contribute a 2nd batch, and allow duplicates', () => {
  const setup = createSetupState({ maxPerPlayer: 3 });

  // Alice submits batch 1 (2 custom + 1 DB)
  const r1 = submitContributionBatch(setup, {
    playerName: 'Alice',
    batchId: 'b-alice-1',
    cards: [
      { customName: 'Zidane' },
      { customName: 'Napoleon' },
      { dbEntry: { id: 'Q7186', name: { en: 'Marie Curie', fr: 'Marie Curie' }, hint: { en: 'Physicist', fr: 'Physicienne' } } }
    ]
  });
  assert.equal(r1.ok, true);
  assert.equal(getBlindRosterSummary(setup).totalCards, 3);

  // Alice edits batch 1 before Done (same batchId replaces previous batch)
  const r1Edit = submitContributionBatch(setup, {
    playerName: 'Alice',
    batchId: 'b-alice-1',
    cards: [{ customName: 'Zinedine Zidane' }, { customName: 'Napoleon' }]
  });
  assert.equal(r1Edit.ok, true);
  assert.equal(getBlindRosterSummary(setup).totalCards, 2);

  // Exceeding maxPerPlayer is rejected
  const tooMany = submitContributionBatch(setup, {
    playerName: 'Bob',
    batchId: 'b-bob-1',
    cards: [{ customName: 'A' }, { customName: 'B' }, { customName: 'C' }, { customName: 'D' }]
  });
  assert.equal(tooMany.ok, false);

  // Bob submits a duplicate name ("Napoleon") — allowed!
  const r2 = submitContributionBatch(setup, {
    playerName: 'Bob',
    batchId: 'b-bob-1',
    cards: [{ customName: 'Napoleon' }, { customName: 'Astérix' }]
  });
  assert.equal(r2.ok, true);

  // Alice re-scans QR after Done and contributes a new round (new batchId, case-insensitive player match)
  const r3 = submitContributionBatch(setup, {
    playerName: ' alice ',
    batchId: 'b-alice-2',
    cards: [{ customName: 'Mbappé' }]
  });
  assert.equal(r3.ok, true);

  const summary = getBlindRosterSummary(setup);
  assert.equal(summary.players.length, 2);
  assert.equal(summary.totalCards, 5);
  const aliceSummary = summary.players.find((p) => p.name === 'Alice');
  assert.equal(aliceSummary.cardCount, 3);
});

test('getBlindRosterSummary is strictly blind and never leaks card names', () => {
  const setup = createSetupState({ maxPerPlayer: 4 });
  submitContributionBatch(setup, {
    playerName: 'Clara',
    batchId: 'b1',
    cards: [{ customName: 'Secret Superstar' }]
  });
  addHostDbTopUp(setup, [
    { id: 'Q76', name: { en: 'Barack Obama', fr: 'Barack Obama' }, hint: { en: 'President', fr: 'Président' } }
  ]);

  const summary = getBlindRosterSummary(setup);
  const serialized = JSON.stringify(summary);
  assert.equal(serialized.includes('Secret Superstar'), false);
  assert.equal(serialized.includes('Barack Obama'), false);
  assert.equal(summary.totalCards, 2);
  assert.equal(summary.dbTopUpCount, 1);
});

test('host can add, rename, and remove players with explicit keepCards vs dropCards choice', () => {
  const setup = createSetupState({ maxPerPlayer: 5 });
  submitContributionBatch(setup, {
    playerName: 'Alice',
    batchId: 'b1',
    cards: [{ customName: 'Card A1' }, { customName: 'Card A2' }]
  });
  submitContributionBatch(setup, {
    playerName: 'Bob',
    batchId: 'b2',
    cards: [{ customName: 'Card B1' }]
  });

  const charlie = addPlayer(setup, 'Charlie');
  assert.equal(charlie.name, 'Charlie');
  renamePlayer(setup, charlie.id, 'Charles');

  const aliceId = setup.players.find((p) => p.name === 'Alice').id;
  const bobId = setup.players.find((p) => p.name === 'Bob').id;

  // Remove Alice and DROP her cards
  removePlayer(setup, aliceId, { keepCards: false });
  assert.equal(getBlindRosterSummary(setup).totalCards, 1);

  // Remove Bob and KEEP his cards in the bowl
  removePlayer(setup, bobId, { keepCards: true });
  assert.equal(getBlindRosterSummary(setup).totalCards, 1);
  assert.deepEqual(setup.players.map((p) => p.name), ['Charles']);
});

test('finalizeBowl applies optional bowlCap deterministically and autoBalanceTeams splits players into buckets', () => {
  const setup = createSetupState({ maxPerPlayer: 5, bowlCap: 4 });
  for (const name of ['Alice', 'Bob', 'Clara', 'Dan', 'Eve']) {
    submitContributionBatch(setup, {
      playerName: name,
      batchId: `b-${name}`,
      cards: [{ customName: `${name}-1` }, { customName: `${name}-2` }]
    });
  }
  // 10 cards contributed, capped at 4
  const bowl1 = finalizeBowl(setup, { rng: createSeededRng(3) });
  const bowl2 = finalizeBowl(setup, { rng: createSeededRng(3) });
  assert.equal(bowl1.length, 4);
  assert.deepEqual(bowl1.map((c) => c.id), bowl2.map((c) => c.id));

  // Auto-balance 5 players into 2 teams -> 3 and 2
  const teams = autoBalanceTeams(setup, 2);
  assert.equal(teams.length, 2);
  assert.deepEqual(teams.map((t) => t.playerIds.length).sort(), [2, 3]);

  // Assigning custom teams validates non-empty buckets
  const badAssign = assignTeams(setup, [
    { id: 't1', name: 'Red', playerIds: setup.players.map((p) => p.id) },
    { id: 't2', name: 'Blue', playerIds: [] }
  ]);
  assert.equal(badAssign.ok, false);
});

test('autoBalanceTeams uses simple localized color names (FR: Rouge, Bleu, Jaune, Vert; EN: Red, Blue, Yellow, Green)', () => {
  assert.deepEqual(TEAM_COLOR_NAMES.fr.slice(0, 4), ['Rouge', 'Bleu', 'Jaune', 'Vert']);
  assert.deepEqual(TEAM_COLOR_NAMES.en.slice(0, 4), ['Red', 'Blue', 'Yellow', 'Green']);

  const setup = createSetupState();
  for (const name of ['Alice', 'Bob', 'Clara', 'Dan', 'Eve', 'Fay']) {
    addPlayer(setup, name);
  }

  const frTeams = autoBalanceTeams(setup, 3, 'fr');
  assert.deepEqual(frTeams.map((t) => t.name), ['Rouge', 'Bleu', 'Jaune']);

  const enTeams = autoBalanceTeams(setup, 3, 'en');
  assert.deepEqual(enTeams.map((t) => t.name), ['Red', 'Blue', 'Yellow']);
});

test('createNextGameSetup preserves player names and config while clearing cards and top-ups for a fresh game', () => {
  const prev = createSetupState({ maxPerPlayer: 4, audience: 'fr', turnDurationSec: 45 });
  submitContributionBatch(prev, {
    playerName: 'Alice',
    batchId: 'b1',
    cards: [{ customName: 'Zidane' }]
  });
  submitContributionBatch(prev, {
    playerName: 'Bob',
    batchId: 'b2',
    cards: [{ customName: 'Astérix' }]
  });
  addHostDbTopUp(prev, [{ id: 'Q76', name: { en: 'Barack Obama', fr: 'Barack Obama' } }]);

  const next = createNextGameSetup(prev);
  assert.deepEqual(next.players.map((p) => p.name), ['Alice', 'Bob']);
  assert.equal(getBlindRosterSummary(next).totalCards, 0);
  assert.equal(getBlindRosterSummary(next).dbTopUpCount, 0);
  assert.equal(next.config.maxPerPlayer, 4);
  assert.equal(next.config.audience, 'fr');
  assert.equal(next.config.turnDurationSec, 45);
});
