const DEFAULT_ROUNDS = [
  { id: 'r1', key: 'free_speech', points: 1, allowPass: false },
  { id: 'r2', key: 'one_word', points: 2, allowPass: true },
  { id: 'r3', key: 'mime', points: 3, allowPass: true }
];

export const TEAM_COLOR_NAMES = Object.freeze({
  en: ['Red', 'Blue', 'Yellow', 'Green', 'Purple', 'Orange'],
  fr: ['Rouge', 'Bleu', 'Jaune', 'Vert', 'Violet', 'Orange']
});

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

export function createSetupState(config = {}) {
  const mergedConfig = {
    maxPerPlayer: 5,
    audience: 'shared',
    age: 'family',
    difficulty: 'standard',
    showHint: true,
    bowlCap: null,
    turnDurationSec: 30,
    allowPassInRound1: false,
    mode: 'teams',
    round4Mode: 'off',
    round4Points: 4,
    rounds: DEFAULT_ROUNDS.map((r) => ({ ...r })),
    ...config
  };

  return {
    config: mergedConfig,
    players: [],
    batches: {},
    dbTopUps: [],
    teams: [],
    startingTeamId: null,
    nextPlayerSeq: 1,
    nextCardSeq: 1
  };
}

export function createNextGameSetup(prevSetup) {
  const prevConfig = prevSetup?.config || {};
  const next = createSetupState({
    ...prevConfig,
    rounds: Array.isArray(prevConfig.rounds)
      ? prevConfig.rounds.map((r) => ({ ...r }))
      : DEFAULT_ROUNDS.map((r) => ({ ...r }))
  });

  const oldToNewId = new Map();
  for (const p of prevSetup?.players || []) {
    const created = findOrCreatePlayer(next, p.name);
    if (created) oldToNewId.set(p.id, created.id);
  }

  if (Array.isArray(prevSetup?.teams) && prevSetup.teams.length >= 2) {
    const mappedTeams = prevSetup.teams
      .map((t) => ({
        id: t.id,
        name: t.name,
        colorIndex: t.colorIndex,
        playerIds: (t.playerIds || []).map((pid) => oldToNewId.get(pid)).filter(Boolean)
      }))
      .filter((t) => t.playerIds.length > 0);
    if (mappedTeams.length >= 2) {
      next.teams = mappedTeams;
      next.startingTeamId = mappedTeams.some((t) => t.id === prevSetup.startingTeamId)
        ? prevSetup.startingTeamId
        : mappedTeams[0].id;
    }
  }

  return next;
}

function normalizeCard(state, rawCard, contributorId) {
  if (!rawCard || typeof rawCard !== 'object') return null;

  if (rawCard.dbEntry && rawCard.dbEntry.name) {
    const db = rawCard.dbEntry;
    const en = String(db.name.en || db.name.fr || '').trim();
    const fr = String(db.name.fr || db.name.en || '').trim();
    if (!en && !fr) return null;
    return {
      id: `c-${state.nextCardSeq++}`,
      dbId: db.id || null,
      kind: db.kind || 'person',
      name: { en, fr },
      hint: db.hint ? { en: db.hint.en || '', fr: db.hint.fr || '' } : null,
      contributorId
    };
  }

  const customName = String(rawCard.customName || '').trim();
  if (!customName) return null;
  return {
    id: `c-${state.nextCardSeq++}`,
    customName,
    contributorId
  };
}

function findOrCreatePlayer(state, rawName) {
  const trimmed = String(rawName || '').trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  const existing = state.players.find((p) => p.name.toLowerCase() === lower);
  if (existing) return existing;

  const created = {
    id: `p-${state.nextPlayerSeq++}`,
    name: trimmed
  };
  state.players.push(created);
  return created;
}

export function submitContributionBatch(state, { playerName, cards, batchId }) {
  const trimmedName = String(playerName || '').trim();
  if (!trimmedName) {
    return { ok: false, error: 'player_name_required' };
  }
  if (!batchId) {
    return { ok: false, error: 'batch_id_required' };
  }
  if (!Array.isArray(cards) || cards.length === 0) {
    return { ok: false, error: 'cards_required' };
  }
  if (cards.length > state.config.maxPerPlayer) {
    return { ok: false, error: 'max_per_player_exceeded' };
  }

  const player = findOrCreatePlayer(state, trimmedName);
  const normalized = [];
  for (const raw of cards) {
    const card = normalizeCard(state, raw, player.id);
    if (!card) {
      return { ok: false, error: 'invalid_card' };
    }
    normalized.push(card);
  }

  state.batches[batchId] = {
    batchId,
    playerId: player.id,
    cards: normalized
  };

  return {
    ok: true,
    playerId: player.id,
    batchId,
    cardCount: normalized.length
  };
}

export function addHostDbTopUp(state, entries) {
  if (!Array.isArray(entries)) return 0;
  let added = 0;
  for (const entry of entries) {
    const card = normalizeCard(state, { dbEntry: entry }, '__db__');
    if (card) {
      state.dbTopUps.push(card);
      added++;
    }
  }
  return added;
}

export function getBlindRosterSummary(state) {
  const countsByPlayer = new Map();
  let batchCardsTotal = 0;
  let orphanCardsTotal = 0;

  for (const batch of Object.values(state.batches)) {
    const count = batch.cards.length;
    batchCardsTotal += count;
    if (batch.playerId) {
      countsByPlayer.set(batch.playerId, (countsByPlayer.get(batch.playerId) || 0) + count);
    } else {
      orphanCardsTotal += count;
    }
  }

  const players = state.players.map((p) => ({
    id: p.id,
    name: p.name,
    cardCount: countsByPlayer.get(p.id) || 0
  }));

  return {
    players,
    dbTopUpCount: state.dbTopUps.length,
    orphanCardCount: orphanCardsTotal,
    totalCards: batchCardsTotal + state.dbTopUps.length
  };
}

export function addPlayer(state, name) {
  return findOrCreatePlayer(state, name);
}

export function renamePlayer(state, playerId, newName) {
  const trimmed = String(newName || '').trim();
  if (!trimmed) return false;
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return false;
  player.name = trimmed;
  return true;
}

export function removePlayer(state, playerId, { keepCards = true } = {}) {
  const idx = state.players.findIndex((p) => p.id === playerId);
  if (idx === -1) return false;

  state.players.splice(idx, 1);

  for (const team of state.teams) {
    team.playerIds = team.playerIds.filter((id) => id !== playerId);
  }

  for (const [batchId, batch] of Object.entries(state.batches)) {
    if (batch.playerId === playerId) {
      if (keepCards) {
        batch.playerId = null;
      } else {
        delete state.batches[batchId];
      }
    }
  }

  return true;
}

export function autoBalanceTeams(state, teamCount = 2, langOrNames = 'en') {
  const palette = Array.isArray(langOrNames)
    ? langOrNames
    : TEAM_COLOR_NAMES[langOrNames === 'fr' ? 'fr' : 'en'];
  const count = Math.max(2, Math.min(teamCount, Math.max(2, state.players.length)));
  const teams = Array.from({ length: count }, (_, i) => ({
    id: `t-${i + 1}`,
    name: palette[i] || `Team ${i + 1}`,
    colorIndex: i,
    playerIds: []
  }));

  state.players.forEach((player, idx) => {
    teams[idx % count].playerIds.push(player.id);
  });

  state.teams = teams;
  if (!teams.some((t) => t.id === state.startingTeamId)) {
    state.startingTeamId = teams[0]?.id || null;
  }
  return teams;
}

export function relabelDefaultTeams(state, lang) {
  const palette = TEAM_COLOR_NAMES[lang === 'fr' ? 'fr' : 'en'];
  const allDefaults = new Set([...TEAM_COLOR_NAMES.en, ...TEAM_COLOR_NAMES.fr]);
  for (let i = 0; i < (state.teams || []).length; i++) {
    const team = state.teams[i];
    if (allDefaults.has(team.name) && palette[team.colorIndex ?? i]) {
      team.name = palette[team.colorIndex ?? i];
    }
  }
}

export function assignTeams(state, teams) {
  if (!Array.isArray(teams) || teams.length < 2) {
    return { ok: false, error: 'at_least_two_teams' };
  }

  const seenPlayers = new Set();
  const normalized = [];
  for (const team of teams) {
    if (!team || !Array.isArray(team.playerIds) || team.playerIds.length === 0) {
      return { ok: false, error: 'empty_team' };
    }
    for (const pid of team.playerIds) {
      if (seenPlayers.has(pid)) {
        return { ok: false, error: 'duplicate_player_in_teams' };
      }
      seenPlayers.add(pid);
    }
    normalized.push({
      id: team.id,
      name: String(team.name || team.id).trim(),
      colorIndex: team.colorIndex,
      playerIds: team.playerIds.slice()
    });
  }

  state.teams = normalized;
  if (!normalized.some((t) => t.id === state.startingTeamId)) {
    state.startingTeamId = normalized[0]?.id || null;
  }
  return { ok: true, teams: normalized };
}

export function finalizeBowl(state, { rng = Math.random } = {}) {
  const allCards = [];
  for (const batch of Object.values(state.batches)) {
    for (const card of batch.cards) {
      allCards.push({ ...card });
    }
  }
  for (const card of state.dbTopUps) {
    allCards.push({ ...card });
  }

  const shuffled = shuffleWithRng(allCards, rng);
  const cap = state.config.bowlCap;
  if (Number.isInteger(cap) && cap > 0 && shuffled.length > cap) {
    return shuffled.slice(0, cap);
  }
  return shuffled;
}
