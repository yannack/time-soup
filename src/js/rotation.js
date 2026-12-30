function buildRingCycle(players) {
  const n = players.length;
  if (n < 2) {
    throw new Error('Ring mode requires at least 2 players');
  }
  const cycle = [];
  if (n % 2 === 1) {
    // Odd N: step-2 ring guarantees every directed edge (i -> i+1) with zero consecutive repeats for N >= 5
    for (let k = 0; k < n; k++) {
      const actorIdx = (2 * k) % n;
      const guesserIdx = (actorIdx + 1) % n;
      cycle.push([actorIdx, guesserIdx]);
    }
  } else {
    // Even N: two-pass alternating cycle (evens first, then odds)
    for (let i = 0; i < n; i += 2) {
      cycle.push([i, (i + 1) % n]);
    }
    for (let i = 1; i < n; i += 2) {
      cycle.push([i, (i + 1) % n]);
    }
  }
  return cycle;
}

export function createTurnScheduler({ mode = 'teams', teams = [], players = [], startingTeamId = null }) {
  const playerMap = new Map(players.map((p) => [p.id, p.name]));

  if (mode === 'ring') {
    const ringPlayers = players.map((p) => ({ id: p.id, name: p.name }));
    const cycle = buildRingCycle(ringPlayers);
    let cursor = 0;

    return {
      current() {
        const [aIdx, gIdx] = cycle[cursor];
        const actor = ringPlayers[aIdx];
        const guesser = ringPlayers[gIdx];
        return {
          type: 'ring',
          actorId: actor.id,
          actorName: actor.name,
          guesserId: guesser.id,
          guesserName: guesser.name
        };
      },
      advance() {
        cursor = (cursor + 1) % cycle.length;
        return this.current();
      },
      serialize() {
        return {
          mode: 'ring',
          players: ringPlayers,
          cursor
        };
      }
    };
  }

  if (!Array.isArray(teams) || teams.length < 2) {
    throw new Error('Team mode requires at least 2 teams');
  }

  const teamList = teams.map((t) => ({
    id: t.id,
    name: t.name,
    playerIds: t.playerIds.slice()
  }));
  const startIdx = startingTeamId ? teamList.findIndex((t) => t.id === startingTeamId) : 0;
  let teamCursor = startIdx >= 0 ? startIdx : 0;
  const actorCursors = teamList.map(() => 0);

  return {
    current() {
      const team = teamList[teamCursor];
      const actorIdx = actorCursors[teamCursor] % team.playerIds.length;
      const actorId = team.playerIds[actorIdx];
      return {
        type: 'team',
        teamId: team.id,
        teamName: team.name,
        actorId,
        actorName: playerMap.get(actorId) || actorId,
        guesserLabel: team.name
      };
    },
    advance() {
      const team = teamList[teamCursor];
      actorCursors[teamCursor] = (actorCursors[teamCursor] + 1) % team.playerIds.length;
      teamCursor = (teamCursor + 1) % teamList.length;
      return this.current();
    },
    serialize() {
      return {
        mode: 'teams',
        players: players.map((p) => ({ id: p.id, name: p.name })),
        teams: teamList,
        teamCursor,
        actorCursors: actorCursors.slice()
      };
    }
  };
}

export function restoreTurnScheduler(snapshot) {
  if (snapshot.mode === 'ring') {
    const sched = createTurnScheduler({
      mode: 'ring',
      players: snapshot.players || []
    });
    const steps = snapshot.cursor || 0;
    for (let i = 0; i < steps; i++) {
      sched.advance();
    }
    return sched;
  }

  const playerMap = new Map((snapshot.players || []).map((p) => [p.id, p.name]));
  const teamList = (snapshot.teams || []).map((t) => ({
    id: t.id,
    name: t.name,
    playerIds: t.playerIds.slice()
  }));
  let teamCursor = snapshot.teamCursor || 0;
  const actorCursors = (snapshot.actorCursors || teamList.map(() => 0)).slice();

  return {
    current() {
      const team = teamList[teamCursor];
      const actorIdx = actorCursors[teamCursor] % team.playerIds.length;
      const actorId = team.playerIds[actorIdx];
      return {
        type: 'team',
        teamId: team.id,
        teamName: team.name,
        actorId,
        actorName: playerMap.get(actorId) || actorId,
        guesserLabel: team.name
      };
    },
    advance() {
      const team = teamList[teamCursor];
      actorCursors[teamCursor] = (actorCursors[teamCursor] + 1) % team.playerIds.length;
      teamCursor = (teamCursor + 1) % teamList.length;
      return this.current();
    },
    serialize() {
      return {
        mode: 'teams',
        players: (snapshot.players || []).map((p) => ({ id: p.id, name: p.name })),
        teams: teamList,
        teamCursor,
        actorCursors: actorCursors.slice()
      };
    }
  };
}
