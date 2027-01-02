import { createTurnScheduler, restoreTurnScheduler } from './rotation.js';

function shuffleWithRng(items, rng = Math.random) {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function cloneCard(card) {
  return card ? JSON.parse(JSON.stringify(card)) : null;
}

function initScores(mode, teams, players) {
  const scores = {};
  if (mode === 'teams') {
    for (const t of teams) scores[t.id] = 0;
  } else {
    for (const p of players) scores[p.id] = 0;
  }
  return scores;
}

export function createGameEngine({
  bowl,
  mode = 'teams',
  teams = [],
  players = [],
  startingTeamId = null,
  rounds = [
    { id: 'r1', key: 'free_speech', points: 1, allowPass: false },
    { id: 'r2', key: 'one_word', points: 2, allowPass: true },
    { id: 'r3', key: 'mime', points: 3, allowPass: true }
  ],
  turnDurationSec = 30,
  rng = Math.random
}) {
  const state = {
    bowl: bowl.map(cloneCard),
    mode,
    teams: teams.map((t) => ({ id: t.id, name: t.name, playerIds: t.playerIds.slice() })),
    players: players.map((p) => ({ id: p.id, name: p.name })),
    rounds: rounds.map((r) => ({ ...r })),
    turnDurationSec,
    roundIndex: 0,
    phase: 'turn_ready',
    scores: initScores(mode, teams, players),
    remainingDeck: shuffleWithRng(bowl.map(cloneCard), rng),
    activeCard: null,
    turnLog: [],
    lastTurnSummary: null
  };

  const scheduler = createTurnScheduler({
    mode,
    teams: state.teams,
    players: state.players,
    startingTeamId
  });

  return buildEngineApi(state, scheduler, rng);
}

export function restoreGameEngine(saved, { rng = Math.random } = {}) {
  const state = JSON.parse(JSON.stringify(saved.state));
  const scheduler = restoreTurnScheduler(saved.scheduler);
  return buildEngineApi(state, scheduler, rng);
}

function buildEngineApi(state, scheduler, rng) {
  function currentRound() {
    return state.rounds[state.roundIndex];
  }

  function enterRecap() {
    state.activeCard = null;
    state.phase = 'turn_recap';
  }

  function drawNextCard() {
    if (state.remainingDeck.length === 0) {
      enterRecap();
      return null;
    }
    state.activeCard = state.remainingDeck.shift();
    return state.activeCard;
  }

  function startTurn() {
    if (state.phase !== 'turn_ready') {
      return { ok: false, error: 'not_turn_ready' };
    }
    state.turnLog = [];
    state.phase = 'turn_active';
    drawNextCard();
    return { ok: true };
  }

  function markGotIt() {
    if (state.phase !== 'turn_active' || !state.activeCard) {
      return { ok: false, error: 'no_active_card' };
    }
    state.turnLog.push({ card: state.activeCard, status: 'got_it' });
    state.activeCard = null;
    drawNextCard();
    return { ok: true };
  }

  function markPass({ override = false } = {}) {
    if (state.phase !== 'turn_active' || !state.activeCard) {
      return { ok: false, error: 'no_active_card' };
    }
    const round = currentRound();
    if (!round.allowPass && !override) {
      return { ok: false, error: 'pass_not_allowed' };
    }
    state.turnLog.push({ card: state.activeCard, status: 'passed' });
    state.activeCard = null;
    drawNextCard();
    return { ok: true };
  }

  function markFoul() {
    if (state.phase !== 'turn_active') {
      return { ok: false, error: 'not_turn_active' };
    }
    if (state.activeCard) {
      state.turnLog.push({ card: state.activeCard, status: 'foul' });
    }
    enterRecap();
    return { ok: true };
  }

  function timeExpired() {
    if (state.phase !== 'turn_active') {
      return { ok: false, error: 'not_turn_active' };
    }
    if (state.activeCard) {
      state.turnLog.push({ card: state.activeCard, status: 'timeout', wasTimeout: true });
    }
    enterRecap();
    return { ok: true };
  }

  function recapToggleCard(entryIndex, desiredStatus) {
    if (state.phase !== 'turn_recap') {
      return { ok: false, error: 'not_turn_recap' };
    }
    const entry = state.turnLog[entryIndex];
    if (!entry) {
      return { ok: false, error: 'invalid_entry' };
    }
    if (desiredStatus !== 'got_it' && desiredStatus !== 'passed') {
      return { ok: false, error: 'invalid_status' };
    }
    entry.status = desiredStatus;
    return { ok: true };
  }

  function confirmTurnRecap() {
    if (state.phase !== 'turn_recap') {
      return { ok: false, error: 'not_turn_recap' };
    }

    const round = currentRound();
    const turn = scheduler.current();
    let gotItCount = 0;
    const returnedCards = [];

    for (const entry of state.turnLog) {
      if (entry.status === 'got_it') {
        gotItCount++;
      } else {
        returnedCards.push(entry.card);
      }
    }

    const earnedPoints = gotItCount * round.points;
    if (state.mode === 'teams') {
      state.scores[turn.teamId] = (state.scores[turn.teamId] || 0) + earnedPoints;
    } else {
      state.scores[turn.actorId] = (state.scores[turn.actorId] || 0) + earnedPoints;
      state.scores[turn.guesserId] = (state.scores[turn.guesserId] || 0) + earnedPoints;
    }

    if (returnedCards.length > 0) {
      state.remainingDeck = shuffleWithRng([...state.remainingDeck, ...returnedCards], rng);
    }

    state.lastTurnSummary = {
      turn,
      roundIndex: state.roundIndex,
      gotItCount,
      missedCount: returnedCards.length,
      earnedPoints
    };

    scheduler.advance();
    state.turnLog = [];

    if (state.remainingDeck.length === 0) {
      if (state.roundIndex + 1 < state.rounds.length) {
        state.phase = 'round_complete';
      } else {
        state.phase = 'game_over';
      }
    } else {
      state.phase = 'turn_ready';
    }

    return { ok: true, gotItCount, earnedPoints, phase: state.phase };
  }

  function startNextRound() {
    if (state.phase !== 'round_complete') {
      return { ok: false, error: 'not_round_complete' };
    }
    state.roundIndex += 1;
    state.remainingDeck = shuffleWithRng(state.bowl.map(cloneCard), rng);
    state.activeCard = null;
    state.turnLog = [];
    state.phase = 'turn_ready';
    return { ok: true, roundIndex: state.roundIndex };
  }

  function snapshot() {
    return {
      phase: state.phase,
      mode: state.mode,
      roundIndex: state.roundIndex,
      currentRound: currentRound(),
      rounds: state.rounds.map((r) => ({ ...r })),
      turnDurationSec: state.turnDurationSec,
      currentTurn: scheduler.current(),
      scores: { ...state.scores },
      remainingCount: state.remainingDeck.length + (state.activeCard ? 1 : 0),
      bowlSize: state.bowl.length,
      teams: state.teams.map((t) => ({ ...t, playerIds: t.playerIds.slice() })),
      players: state.players.map((p) => ({ ...p })),
      lastTurnSummary: state.lastTurnSummary
    };
  }

  function getActorView() {
    const turnLog = state.turnLog.map((e, index) => ({
      index,
      card: cloneCard(e.card),
      status: e.status,
      wasTimeout: Boolean(e.wasTimeout || e.status === 'timeout')
    }));
    // Pin any buzzer-beater (timed-out) card to the top of End-of-Turn Recap so it is never hidden below the fold
    const recapEntries = [
      ...turnLog.filter((e) => e.wasTimeout),
      ...turnLog.filter((e) => !e.wasTimeout)
    ];
    return {
      ...snapshot(),
      activeCard: state.phase === 'turn_active' ? cloneCard(state.activeCard) : null,
      turnLog,
      recapEntries
    };
  }

  function serialize() {
    return {
      version: 2,
      state: JSON.parse(JSON.stringify(state)),
      scheduler: scheduler.serialize()
    };
  }

  return {
    startTurn,
    markGotIt,
    markPass,
    markFoul,
    timeExpired,
    recapToggleCard,
    confirmTurnRecap,
    startNextRound,
    snapshot,
    getActorView,
    serialize
  };
}
