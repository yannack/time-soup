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
  rounds = [
    { id: 'r1', key: 'free_speech', points: 1, allowPass: false },
    { id: 'r2', key: 'one_word', points: 2, allowPass: true },
    { id: 'r3', key: 'mime', points: 3, allowPass: true }
  ],
  turnDurationSec = 30,
  playMode = 'single',
  rng = Math.random
}) {
  const state = {
    bowl: bowl.map(cloneCard),
    mode,
    teams: teams.map((t) => ({ id: t.id, name: t.name, playerIds: t.playerIds.slice() })),
    players: players.map((p) => ({ id: p.id, name: p.name })),
    rounds: rounds.map((r) => ({ ...r })),
    turnDurationSec,
    playMode,
    roundIndex: 0,
    phase: 'turn_ready',
    rolesSwapped: false,
    scores: initScores(mode, teams, players),
    roundScores: [],
    remainingDeck: shuffleWithRng(bowl.map(cloneCard), rng),
    activeCard: null,
    turnLog: [],
    lastTurnSummary: null
  };

  let scheduler = createTurnScheduler({ mode, teams: state.teams, players: state.players });

  return buildEngineApi(state, () => scheduler, (nextSched) => {
    scheduler = nextSched;
  }, rng);
}

export function restoreGameEngine(saved, { rng = Math.random } = {}) {
  const state = JSON.parse(JSON.stringify(saved.state));
  let scheduler = restoreTurnScheduler(saved.scheduler);
  return buildEngineApi(state, () => scheduler, (nextSched) => {
    scheduler = nextSched;
  }, rng);
}

function buildEngineApi(state, getScheduler, setScheduler, rng) {
  function currentRound() {
    return state.rounds[state.roundIndex];
  }

  function enterRecap() {
    // Any pending dual-phone entries default to 'got_it' when recap opens
    for (const entry of state.turnLog) {
      if (entry.status === 'pending') {
        entry.status = 'got_it';
      }
    }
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
    state.turnLog.push({
      card: state.activeCard,
      status: 'got_it',
      prevMissedStatus: null,
      approval: null
    });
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
    state.turnLog.push({
      card: state.activeCard,
      status: 'passed',
      prevMissedStatus: null,
      approval: null
    });
    state.activeCard = null;
    drawNextCard();
    return { ok: true };
  }

  function markFoul() {
    if (state.phase !== 'turn_active') {
      return { ok: false, error: 'not_turn_active' };
    }
    if (state.activeCard) {
      state.turnLog.push({
        card: state.activeCard,
        status: 'foul',
        prevMissedStatus: null,
        approval: null
      });
    }
    enterRecap();
    return { ok: true };
  }

  function fixPrevious(newOutcome) {
    if (state.phase !== 'turn_active') {
      return { ok: false, error: 'not_turn_active' };
    }
    if (newOutcome !== 'got_it' && newOutcome !== 'passed') {
      return { ok: false, error: 'invalid_outcome' };
    }
    if (state.turnLog.length === 0) {
      return { ok: false, error: 'no_previous_card' };
    }
    const last = state.turnLog[state.turnLog.length - 1];
    last.status = newOutcome;
    return { ok: true, entryIndex: state.turnLog.length - 1, status: newOutcome };
  }

  function timeExpired() {
    if (state.phase !== 'turn_active') {
      return { ok: false, error: 'not_turn_active' };
    }
    if (state.activeCard) {
      state.turnLog.push({
        card: state.activeCard,
        status: 'timeout',
        prevMissedStatus: null,
        approval: null
      });
    }
    enterRecap();
    return { ok: true };
  }

  // --- DUAL-PHONE ACTIONS ---

  function actorNextCard() {
    if (state.playMode !== 'dual' || state.phase !== 'turn_active' || !state.activeCard) {
      return { ok: false, error: 'cannot_advance' };
    }
    state.turnLog.push({
      card: state.activeCard,
      status: 'pending',
      prevMissedStatus: null,
      approval: null
    });
    state.activeCard = null;
    drawNextCard();
    return { ok: true };
  }

  function refereeJudge(outcome) {
    if (state.playMode !== 'dual' || state.phase !== 'turn_active') {
      return { ok: false, error: 'not_dual_active' };
    }
    if (outcome !== 'got_it' && outcome !== 'passed') {
      return { ok: false, error: 'invalid_outcome' };
    }
    const pendingEntry = state.turnLog.find((e) => e.status === 'pending');
    if (pendingEntry) {
      pendingEntry.status = outcome;
      return { ok: true, resolvedPending: true };
    }
    if (state.activeCard) {
      state.turnLog.push({
        card: state.activeCard,
        status: outcome,
        prevMissedStatus: null,
        approval: null
      });
      state.activeCard = null;
      drawNextCard();
      return { ok: true, resolvedPending: false, advancedActor: true };
    }
    return { ok: false, error: 'nothing_to_judge' };
  }

  function refereeFoul() {
    if (state.playMode !== 'dual' || state.phase !== 'turn_active') {
      return { ok: false, error: 'not_dual_active' };
    }
    if (state.activeCard) {
      state.turnLog.push({
        card: state.activeCard,
        status: 'foul',
        prevMissedStatus: null,
        approval: null
      });
    } else {
      const pendingEntry = state.turnLog.find((e) => e.status === 'pending');
      if (pendingEntry) pendingEntry.status = 'foul';
    }
    enterRecap();
    return { ok: true };
  }

  function refereeFixPrevious(newOutcome) {
    if (state.playMode !== 'dual' || state.phase !== 'turn_active') {
      return { ok: false, error: 'not_dual_active' };
    }
    if (newOutcome !== 'got_it' && newOutcome !== 'passed') {
      return { ok: false, error: 'invalid_outcome' };
    }
    for (let i = state.turnLog.length - 1; i >= 0; i--) {
      if (state.turnLog[i].status !== 'pending') {
        state.turnLog[i].status = newOutcome;
        return { ok: true, entryIndex: i, status: newOutcome };
      }
    }
    return { ok: false, error: 'no_judged_card' };
  }

  function swapDualRoles() {
    if (state.phase !== 'turn_ready' && state.phase !== 'round_complete') {
      return { ok: false, error: 'swap_only_between_turns' };
    }
    state.rolesSwapped = !state.rolesSwapped;
    return { ok: true, rolesSwapped: state.rolesSwapped };
  }

  // --- RECAP & APPROVALS ---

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

    if (state.playMode === 'single') {
      entry.status = desiredStatus;
      entry.approval = null;
      return { ok: true, needsApproval: false };
    }

    // Dual-phone blind-safe recap rules:
    if (desiredStatus === 'passed') {
      // Downgrading Got It -> Passed (or cancelling a pending approval) stays completely blind
      entry.status = 'passed';
      entry.approval = null;
      return { ok: true, needsApproval: false };
    }

    // Upgrading Missed/Passed/Timeout/Foul -> Got It requires Referee confirmation of ONLY this card
    if (entry.status !== 'got_it') {
      entry.prevMissedStatus = entry.status;
      entry.approval = 'pending_ref';
      return { ok: true, needsApproval: true };
    }

    return { ok: true, needsApproval: false };
  }

  function refereeResolveApproval(entryIndex, approved) {
    if (state.phase !== 'turn_recap') {
      return { ok: false, error: 'not_turn_recap' };
    }
    const entry = state.turnLog[entryIndex];
    if (!entry || entry.approval !== 'pending_ref') {
      return { ok: false, error: 'no_pending_approval' };
    }
    if (approved) {
      entry.status = 'got_it';
      entry.approval = 'approved';
    } else {
      entry.status = entry.prevMissedStatus || 'passed';
      entry.approval = 'rejected';
    }
    return { ok: true, approved: Boolean(approved), status: entry.status };
  }

  function confirmTurnRecap() {
    if (state.phase !== 'turn_recap') {
      return { ok: false, error: 'not_turn_recap' };
    }
    const hasPendingApproval = state.turnLog.some((e) => e.approval === 'pending_ref');
    if (hasPendingApproval) {
      return { ok: false, error: 'pending_referee_approvals' };
    }

    const round = currentRound();
    const turn = getScheduler().current();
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

    // Always advance scheduler so next turn (or next round) starts fresh with the next Actor/Team
    getScheduler().advance();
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
      playMode: state.playMode,
      rolesSwapped: state.rolesSwapped,
      roundIndex: state.roundIndex,
      currentRound: currentRound(),
      rounds: state.rounds.map((r) => ({ ...r })),
      turnDurationSec: state.turnDurationSec,
      currentTurn: getScheduler().current(),
      scores: { ...state.scores },
      remainingCount: state.remainingDeck.length + (state.activeCard ? 1 : 0),
      bowlSize: state.bowl.length,
      teams: state.teams.map((t) => ({ ...t, playerIds: t.playerIds.slice() })),
      players: state.players.map((p) => ({ ...p })),
      lastTurnSummary: state.lastTurnSummary
    };
  }

  function getActorView() {
    return {
      phase: state.phase,
      playMode: state.playMode,
      mode: state.mode,
      rolesSwapped: state.rolesSwapped,
      roundIndex: state.roundIndex,
      currentRound: currentRound(),
      turnDurationSec: state.turnDurationSec,
      currentTurn: getScheduler().current(),
      remainingCount: state.remainingDeck.length + (state.activeCard ? 1 : 0),
      bowlSize: state.bowl.length,
      activeCard: state.phase === 'turn_active' ? cloneCard(state.activeCard) : null,
      turnLog: state.turnLog.map((e, index) => ({
        index,
        card: cloneCard(e.card),
        status: e.status,
        approval: e.approval
      })),
      scores: { ...state.scores },
      teams: state.teams.map((t) => ({ ...t, playerIds: t.playerIds.slice() })),
      players: state.players.map((p) => ({ ...p })),
      lastTurnSummary: state.lastTurnSummary
    };
  }

  function getRefereeView() {
    // STRICT ZERO-SPOILER CONTRACT: never expose secret card names except explicitly pending Miss->GotIt approvals!
    const pendingCount = state.turnLog.filter((e) => e.status === 'pending').length;
    const pendingApprovals = [];
    const sanitizedTurnLog = state.turnLog.map((e, index) => {
      const revealForApproval = e.approval === 'pending_ref';
      if (revealForApproval) {
        pendingApprovals.push({
          entryIndex: index,
          card: cloneCard(e.card)
        });
      }
      return {
        index,
        status: e.status,
        approval: e.approval,
        card: revealForApproval ? cloneCard(e.card) : null
      };
    });

    const lastJudged = [...state.turnLog].reverse().find((e) => e.status !== 'pending') || null;

    return {
      phase: state.phase,
      playMode: state.playMode,
      mode: state.mode,
      rolesSwapped: state.rolesSwapped,
      roundIndex: state.roundIndex,
      currentRound: currentRound(),
      turnDurationSec: state.turnDurationSec,
      currentTurn: getScheduler().current(),
      remainingCount: state.remainingDeck.length + (state.activeCard ? 1 : 0),
      bowlSize: state.bowl.length,
      pendingCount,
      pendingApprovals,
      sanitizedTurnLog,
      lastJudgedStatus: lastJudged ? lastJudged.status : null,
      scores: { ...state.scores },
      teams: state.teams.map((t) => ({ ...t, playerIds: t.playerIds.slice() })),
      players: state.players.map((p) => ({ ...p })),
      lastTurnSummary: state.lastTurnSummary
    };
  }

  function serialize() {
    return {
      version: 1,
      state: JSON.parse(JSON.stringify(state)),
      scheduler: getScheduler().serialize()
    };
  }

  return {
    startTurn,
    markGotIt,
    markPass,
    markFoul,
    fixPrevious,
    timeExpired,
    actorNextCard,
    refereeJudge,
    refereeFoul,
    refereeFixPrevious,
    swapDualRoles,
    recapToggleCard,
    refereeResolveApproval,
    confirmTurnRecap,
    startNextRound,
    snapshot,
    getActorView,
    getRefereeView,
    serialize
  };
}
