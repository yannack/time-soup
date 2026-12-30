export function resolveBackAction({ modalOpen = false, hostContribOpen = false, view = 'home', gamePhase = null } = {}) {
  if (modalOpen) {
    return { type: 'close_modal' };
  }
  if (view === 'setup' && hostContribOpen) {
    return { type: 'close_host_contrib' };
  }
  if (view === 'rules') {
    return { type: 'set_view', view: 'setup' };
  }
  if (view === 'setup' || view === 'guest') {
    return { type: 'set_view', view: 'home' };
  }
  if (view === 'game') {
    if (gamePhase === 'turn_active') {
      return { type: 'block_active_turn' };
    }
    return { type: 'set_view', view: 'home' };
  }
  return { type: 'stay_home' };
}

export function shouldCloseModalBackdrop(eventTarget, backdropEl) {
  return Boolean(backdropEl) && eventTarget === backdropEl;
}

export function createHistorySync({ historyObj = globalThis.history, onBack } = {}) {
  let depth = 0;
  let suppressCount = 0;

  function safeReplace(state) {
    try {
      historyObj?.replaceState?.(state, '');
    } catch {
      // Ignore restricted history environments
    }
  }

  function safePush(state) {
    try {
      historyObj?.pushState?.(state, '');
    } catch {
      // Ignore restricted history environments
    }
  }

  function safeGo(delta) {
    try {
      historyObj?.go?.(delta);
    } catch {
      // Ignore restricted history environments
    }
  }

  return {
    init() {
      depth = 0;
      suppressCount = 0;
      safeReplace({ tsDepth: 0, tsTag: 'home' });
    },
    push(tag) {
      depth += 1;
      safePush({ tsDepth: depth, tsTag: tag });
    },
    popSilently(count = 1) {
      const steps = Math.min(depth, Math.max(0, Number(count) || 0));
      if (steps <= 0) return;
      depth -= steps;
      suppressCount += 1;
      safeGo(-steps);
    },
    resetToHome() {
      if (depth <= 0) return;
      const steps = depth;
      depth = 0;
      suppressCount += 1;
      safeGo(-steps);
    },
    handlePopState(event) {
      if (suppressCount > 0) {
        suppressCount -= 1;
        return { suppressed: true };
      }
      const nextDepth = typeof event?.state?.tsDepth === 'number' ? event.state.tsDepth : Math.max(0, depth - 1);
      depth = Math.max(0, nextDepth);
      const res = onBack ? onBack(event) : { type: 'stay_home' };
      if (res?.type === 'block_active_turn') {
        depth += 1;
        safePush({ tsDepth: depth, tsTag: 'game' });
      }
      return { suppressed: false, action: res };
    },
    getDepth() {
      return depth;
    }
  };
}
