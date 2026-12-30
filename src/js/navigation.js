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
