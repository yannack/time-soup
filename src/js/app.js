import {
  AGE_TIERS,
  FAMILIARITY_TIERS,
  AUDIENCE_MODES,
  filterEntries,
  sampleEntries,
  formatCardDisplay
} from './db.js';
import {
  createSetupState,
  createNextGameSetup,
  submitContributionBatch,
  addHostDbTopUp,
  getBlindRosterSummary,
  addPlayer,
  renamePlayer,
  removePlayer,
  autoBalanceTeams,
  relabelDefaultTeams,
  finalizeBowl
} from './setup.js';
import { createGameEngine, restoreGameEngine } from './engine.js';
import {
  saveSessionState,
  loadSessionState,
  clearSessionState,
  savePreferences,
  loadPreferences,
  saveLastPlayers,
  loadLastPlayers
} from './storage.js';
import { t } from './i18n.js';
import { createAudioController } from './audio.js';
import { createWakeLockController } from './wakelock.js';
import { resolveBackAction, shouldCloseModalBackdrop, createHistorySync } from './navigation.js';
import {
  createSyncManager,
  renderQrSvg,
  getJoinUrl,
  getJoinCodeFromUrl
} from './sync.js';

const TEAM_COLORS = ['#E64833', '#2351C2', '#E8AE2A', '#2E7D5B', '#7C3AED', '#C2410C'];

const ICONS = {
  pot: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11h16v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5v-5Z"/><path d="M2 11h20"/><path d="M8 7c0-1.5 1-2 1-3.5"/><path d="M12 7c0-1.5 1-2 1-3.5"/><path d="M16 7c0-1.5 1-2 1-3.5"/></svg>`,
  soundOn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a9 9 0 0 1 0 14"/></svg>`,
  soundOff: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>`,
  gear: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>`,
  qr: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM20 14v3h-3M14 20h6"/></svg>`,
  diamond: `<svg viewBox="0 0 20 20" fill="currentColor"><path d="M10 2 L16 10 L10 18 L4 10 Z"/></svg>`,
  ornament: `<svg viewBox="0 0 100 10" fill="none" stroke="currentColor" stroke-width="1.6"><line x1="2" y1="5" x2="40" y2="5"/><path d="M44 5 L50 1.5 L56 5 L50 8.5 Z" fill="currentColor"/><line x1="60" y1="5" x2="98" y2="5"/></svg>`
};

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fmtClock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function roundMeta(lang, round) {
  if (!round) return { name: '', rule: '' };
  switch (round.key) {
    case 'free_speech':
      return { name: t(lang, 'round1Name'), rule: t(lang, 'round1Rule') };
    case 'one_word':
      return { name: t(lang, 'round2Name'), rule: t(lang, 'round2Rule') };
    case 'mime':
      return { name: t(lang, 'round3Name'), rule: t(lang, 'round3Rule') };
    case 'statue':
      return { name: t(lang, 'round4Statue').replace(/\s*\(\+4\)/, ''), rule: t(lang, 'round4StatueRule') };
    case 'sound':
      return { name: t(lang, 'round4Sound').replace(/\s*\(\+4\)/, ''), rule: t(lang, 'round4SoundRule') };
    default:
      return { name: round.key, rule: '' };
  }
}

function statusLabel(lang, status) {
  switch (status) {
    case 'got_it': return t(lang, 'statusGotIt');
    case 'passed': return t(lang, 'statusPassed');
    case 'foul': return t(lang, 'statusFoul');
    default: return t(lang, 'statusTimeout');
  }
}

// --- Application State ---
const savedPrefs = loadPreferences() || {};
const defaultLang = savedPrefs.lang || (navigator.language?.toLowerCase().startsWith('fr') ? 'fr' : 'en');

const app = {
  lang: defaultLang === 'fr' ? 'fr' : 'en',
  dbEntries: [],
  view: 'home', // 'home' | 'setup' | 'rules' | 'game' | 'guest'
  setup: createSetupState(),
  engine: null,
  showQr: false,
  hostContribOpen: false,
  contribDraft: null,
  syncStatus: 'idle',
  // Timer
  turnEndsAt: null,
  timerInterval: null,
  lastTickSec: null,
  // Guest contributor state
  guestRoomConfig: null,
  guestTotalCards: 0,
  // PWA update & install
  deferredInstallPrompt: null,
  pendingUpdateReload: false
};

const audio = createAudioController({ initialMuted: Boolean(savedPrefs.muted) });
const wakeLock = createWakeLockController();
const rootEl = document.getElementById('app');
const modalRoot = document.getElementById('modal-root');
const toastRoot = document.getElementById('toast-root');
let toastTimer = null;

function showToast(msg) {
  clearTimeout(toastTimer);
  toastRoot.innerHTML = `<div class="toast">${esc(msg)}</div>`;
  toastTimer = setTimeout(() => {
    toastRoot.innerHTML = '';
  }, 2200);
}

function persistHostSession() {
  if (app.view === 'guest') return;
  if (app.setup.players.length > 0) {
    saveLastPlayers(app.setup.players.map((p) => p.name));
  }
  saveSessionState({
    view: app.view,
    roomId: sync.getRoomId(),
    setup: app.setup,
    engine: app.engine ? app.engine.serialize() : null
  });
}

function makeFreshContribDraft(playerName = '') {
  return {
    batchId: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    playerName,
    cards: [],
    dealSuggestion: null,
    submitted: false
  };
}

// --- Sync Manager (Setup Multi-Phone QR Contribution) ---
const sync = createSyncManager({
  onStatus({ status }) {
    app.syncStatus = status;
    render();
  },
  onHostMessage(msg) {
    handleHostSyncMessage(msg);
  },
  onGuestMessage(msg) {
    handleGuestSyncMessage(msg);
  }
});

function buildRoomConfigForGuests() {
  const summary = getBlindRosterSummary(app.setup);
  return {
    type: 'ROOM_CONFIG',
    config: {
      maxPerPlayer: app.setup.config.maxPerPlayer,
      audience: app.setup.config.audience,
      age: app.setup.config.age,
      difficulty: app.setup.config.difficulty,
      showHint: app.setup.config.showHint
    },
    totalCards: summary.totalCards
  };
}

function handleHostSyncMessage(msg) {
  switch (msg.type) {
    case '__GUEST_OPEN__':
      sync.sendToGuest(msg.connId, buildRoomConfigForGuests());
      break;
    case 'SUBMIT_BATCH': {
      const res = submitContributionBatch(app.setup, {
        playerName: msg.playerName,
        batchId: msg.batchId,
        cards: msg.cards
      });
      const summary = getBlindRosterSummary(app.setup);
      sync.sendToGuest(msg.connId, {
        type: 'BATCH_ACK',
        ok: res.ok,
        error: res.error || null,
        totalCards: summary.totalCards
      });
      if (res.ok) {
        audio.playTap();
        persistHostSession();
        sync.broadcastToContributors(buildRoomConfigForGuests());
        render();
      }
      break;
    }
  }
}

function handleGuestSyncMessage(msg) {
  switch (msg.type) {
    case 'ROOM_CONFIG':
      app.guestRoomConfig = msg.config;
      app.guestTotalCards = msg.totalCards || 0;
      if (!app.contribDraft) app.contribDraft = makeFreshContribDraft();
      render();
      break;
    case 'BATCH_ACK':
      if (msg.ok && app.contribDraft) {
        app.contribDraft.submitted = true;
        app.guestTotalCards = msg.totalCards || app.guestTotalCards;
        showToast(t(app.lang, 'submittedThanks'));
      }
      render();
      break;
  }
}

// --- Turn Timer ---
function stopTurnTimer() {
  if (app.timerInterval) {
    clearInterval(app.timerInterval);
    app.timerInterval = null;
  }
  app.turnEndsAt = null;
  app.lastTickSec = null;
}

function checkAutoRecapTimerStop() {
  if (app.engine && app.engine.snapshot().phase !== 'turn_active') {
    stopTurnTimer();
    wakeLock.release();
    audio.playFanfare();
  }
}

function startTurnOnHost() {
  if (!app.engine) return;
  const res = app.engine.startTurn();
  if (!res.ok) return;
  audio.unlock();
  audio.playTap();
  wakeLock.acquire();

  const durationMs = app.engine.snapshot().turnDurationSec * 1000;
  app.turnEndsAt = Date.now() + durationMs;
  app.lastTickSec = null;
  persistHostSession();
  render();

  clearInterval(app.timerInterval);
  app.timerInterval = setInterval(() => {
    if (!app.engine || app.engine.snapshot().phase !== 'turn_active') {
      stopTurnTimer();
      return;
    }
    const remainingMs = Math.max(0, app.turnEndsAt - Date.now());
    const secLeft = Math.ceil(remainingMs / 1000);
    updateLiveTimerDom(remainingMs, durationMs);

    if (secLeft <= 5 && secLeft > 0 && secLeft !== app.lastTickSec) {
      app.lastTickSec = secLeft;
      audio.playTick(secLeft <= 3);
    }

    if (remainingMs <= 0) {
      stopTurnTimer();
      wakeLock.release();
      audio.playBuzzer();
      app.engine.timeExpired();
      persistHostSession();
      render();
      checkPendingSwReload();
    }
  }, 100);
}

function updateLiveTimerDom(remainingMs, totalMs) {
  const clockEl = document.getElementById('live-clock');
  const fillEl = document.getElementById('live-timer-fill');
  if (clockEl) {
    clockEl.textContent = fmtClock(remainingMs / 1000);
    clockEl.classList.toggle('urgent', remainingMs <= 5000 && remainingMs > 0);
  }
  if (fillEl) {
    const pct = totalMs > 0 ? Math.max(0, Math.min(100, (remainingMs / totalMs) * 100)) : 0;
    fillEl.style.width = `${pct.toFixed(1)}%`;
  }
}

function checkPendingSwReload() {
  const isActiveTurn = Boolean(app.engine && app.engine.snapshot().phase === 'turn_active');
  if (app.pendingUpdateReload && !isActiveTurn) {
    window.location.reload();
  }
}

// --- Contributor Deal Helper ---
function dealOneSuggestion(config, draft) {
  const usedIds = new Set(
    (draft?.cards || []).map((c) => c.dbEntry?.id).filter(Boolean)
  );
  if (draft?.dealSuggestion?.id) usedIds.add(draft.dealSuggestion.id);
  const picks = sampleEntries(app.dbEntries, 1, {
    audience: config.audience,
    age: config.age,
    difficulty: config.difficulty,
    excludeIds: usedIds
  });
  return picks[0] || sampleEntries(app.dbEntries, 1, {
    audience: config.audience,
    age: config.age,
    difficulty: config.difficulty
  })[0] || null;
}

// --- Rendering ---
function renderTopbar({ roundBadge = null, remainingCount = null } = {}) {
  const langNext = app.lang === 'fr' ? 'en' : 'fr';
  const compactBrand = Boolean(roundBadge);
  return `
    <header class="topbar">
      <button class="brand-stamp ${compactBrand ? 'compact' : ''}" data-action="go-home" aria-label="Time Soup">
        ${ICONS.pot}
        ${compactBrand ? '' : '<span>Time Soup</span>'}
      </button>
      ${roundBadge ? `<div class="round-pill">${esc(roundBadge)}</div>` : ''}
      ${remainingCount !== null ? `
        <div class="ticket-badge">
          <span class="num">${remainingCount}</span>
          <span class="lbl">${esc(t(app.lang, 'cardsLeft', { count: '' }).trim())}</span>
        </div>
      ` : `
        <div class="topbar-tools">
          <button class="pill-btn" data-action="toggle-lang">${langNext.toUpperCase()}</button>
          <button class="pill-btn" data-action="toggle-mute" aria-label="Sound">${audio.isMuted() ? ICONS.soundOff : ICONS.soundOn}</button>
          <button class="pill-btn" data-action="open-settings" aria-label="Settings">${ICONS.gear}</button>
        </div>
      `}
    </header>
  `;
}

function renderHome() {
  const saved = loadSessionState();
  const canResume = Boolean(saved && (saved.engine || (saved.setup && saved.setup.players?.length > 0)));
  return `
    ${renderTopbar()}
    <main class="screen" style="justify-content: center;">
      <section class="hero-card">
        <div class="hero-card-inner">
          <div style="width:68px;height:68px;margin:0 auto;">
            <img src="./icons/icon.svg" alt="Time Soup" style="width:100%;height:100%;">
          </div>
          <h1 class="hero-title">${esc(t(app.lang, 'appTitle'))}</h1>
          <p class="hero-tagline">${esc(t(app.lang, 'tagline'))}</p>
        </div>
      </section>

      <div class="panel" style="display:flex;flex-direction:column;gap:10px;">
        <button class="btn btn-lg btn-sage btn-block" data-action="start-new-setup">${esc(t(app.lang, 'newGame'))}</button>
        ${canResume ? `<button class="btn btn-mustard btn-block" data-action="resume-saved">${esc(t(app.lang, 'resumeGame'))}</button>` : ''}
        <div class="divider"></div>
        <form id="join-code-form" class="input-row">
          <input class="input" name="roomCode" placeholder="ts-xxxxx" autocomplete="off" autocapitalize="off">
          <button class="btn btn-cobalt" type="submit">${esc(t(app.lang, 'joinRoom'))}</button>
        </form>
      </div>
    </main>
  `;
}

function renderContributorPanel({ isHostSheet = false }) {
  const cfg = isHostSheet ? app.setup.config : (app.guestRoomConfig || app.setup.config);
  const draft = app.contribDraft || (app.contribDraft = makeFreshContribDraft());
  const max = cfg.maxPerPlayer || 5;
  const atLimit = draft.cards.length >= max;

  if (draft.submitted) {
    return `
      <div class="panel" style="text-align:center;display:flex;flex-direction:column;gap:10px;">
        <h2 class="section-title">${esc(t(app.lang, 'submittedThanks'))}</h2>
        <p class="section-sub">${esc(draft.playerName)} · ${draft.cards.length} / ${max}</p>
        <div class="grid-2">
          <button class="btn btn-sm" data-action="contrib-edit">${esc(t(app.lang, 'editMyCards'))}</button>
          <button class="btn btn-sm btn-mustard" data-action="contrib-another">${esc(t(app.lang, 'contributeAgain'))}</button>
        </div>
        ${isHostSheet ? `<button class="btn btn-sm btn-sage" data-action="close-host-contrib">OK</button>` : ''}
      </div>
    `;
  }

  const dealDisp = draft.dealSuggestion
    ? formatCardDisplay(draft.dealSuggestion, { uiLang: app.lang, audience: cfg.audience, showHint: true })
    : null;

  return `
    <div class="panel" style="display:flex;flex-direction:column;gap:10px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h2 class="section-title" style="margin:0;">${esc(t(app.lang, 'contributeHere'))}</h2>
        <span class="roster-count">${draft.cards.length} / ${max}</span>
      </div>

      <div class="field">
        <label class="field-label">${esc(t(app.lang, 'yourName'))}</label>
        <input class="input" id="contrib-name" value="${esc(draft.playerName)}" placeholder="${esc(t(app.lang, 'enterNamePlaceholder'))}">
      </div>

      <form id="contrib-custom-form" class="input-row">
        <input class="input" id="contrib-custom-input" placeholder="${esc(t(app.lang, 'customCardPlaceholder'))}" ${atLimit ? 'disabled' : ''}>
        <button class="btn btn-cobalt" type="submit" ${atLimit ? 'disabled' : ''}>${esc(t(app.lang, 'addCustom'))}</button>
      </form>

      ${!atLimit ? `
        <div>
          ${dealDisp ? `
            <div class="deal-preview">
              <div class="deal-preview-name">${esc(dealDisp.primary)}</div>
              ${dealDisp.secondary ? `<div class="card-secondary">${esc(dealDisp.secondary)}</div>` : ''}
              ${dealDisp.hint ? `<div class="small-note" style="font-style:italic;">${esc(dealDisp.hint)}</div>` : ''}
              <div class="grid-2" style="margin-top:4px;">
                <button class="btn btn-sm" data-action="contrib-deal">${esc(t(app.lang, 'reroll'))}</button>
                <button class="btn btn-sm btn-sage" data-action="contrib-keep-deal">${esc(t(app.lang, 'keepCard'))}</button>
              </div>
            </div>
          ` : `
            <button class="btn btn-sm btn-mustard btn-block" data-action="contrib-deal">${esc(t(app.lang, 'dealFromDb'))}</button>
          `}
        </div>
      ` : ''}

      ${draft.cards.length > 0 ? `
        <div class="roster-list">
          ${draft.cards.map((c, idx) => {
            const label = c.dbEntry
              ? formatCardDisplay(c.dbEntry, { uiLang: app.lang, audience: cfg.audience, showHint: false }).primary
              : c.customName;
            return `
              <div class="roster-item">
                <span class="roster-name">${esc(label)}</span>
                <button class="pill-btn" data-action="contrib-remove-card" data-idx="${idx}">✕</button>
              </div>
            `;
          }).join('')}
        </div>
      ` : ''}

      <div class="grid-2">
        ${isHostSheet ? `<button class="btn btn-sm" data-action="close-host-contrib">✕</button>` : '<span></span>'}
        <button class="btn btn-sage" data-action="contrib-submit" ${draft.cards.length === 0 ? 'disabled' : ''}>${esc(t(app.lang, 'doneContributing'))}</button>
      </div>
    </div>
  `;
}

function renderSetup() {
  const cfg = app.setup.config;
  const summary = getBlindRosterSummary(app.setup);
  const effectiveBowlCount = cfg.bowlCap && cfg.bowlCap > 0
    ? Math.min(summary.totalCards, cfg.bowlCap)
    : summary.totalCards;
  const matchingDbCount = filterEntries(app.dbEntries, {
    audience: cfg.audience,
    age: cfg.age,
    difficulty: cfg.difficulty
  }).length;
  const roomId = sync.getRoomId();
  const joinUrl = roomId ? getJoinUrl(roomId) : '';

  const audienceHelpKey =
    cfg.audience === 'fr'
      ? 'audienceHelpFr'
      : cfg.audience === 'us'
        ? 'audienceHelpUs'
        : cfg.audience === 'shared'
          ? 'audienceHelpShared'
          : 'audienceHelpMixed';

  return `
    ${renderTopbar()}
    <main class="screen">
      <div class="panel" style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
        <div style="display:flex;align-items:center;gap:10px;">
          <div class="pot-counter">
            <span class="pot-counter-num">${summary.totalCards}</span>
            <span class="pot-counter-lbl">${esc(t(app.lang, 'inPotShort'))}</span>
          </div>
          <div>
            <h2 class="section-title" style="margin:0;">${esc(t(app.lang, 'setupTitle'))}</h2>
            <p class="section-sub">
              ${esc(t(app.lang, 'cardsInPot', { count: summary.totalCards }))}${cfg.bowlCap && cfg.bowlCap > 0 ? ` · ${esc(t(app.lang, 'cappedAt', { cap: cfg.bowlCap }))}` : ''}
            </p>
          </div>
        </div>
        <button class="btn btn-sm btn-mustard" data-action="toggle-qr">
          ${ICONS.qr}
          <span>${esc(t(app.lang, app.showQr ? 'hideQr' : 'showQr'))}</span>
        </button>
      </div>

      ${app.showQr && roomId ? `
        <div class="qr-wrap">
          <div class="setup-banner-title">${esc(t(app.lang, 'qrBannerTitle'))}</div>
          <p class="section-sub">${esc(t(app.lang, 'scanToJoin'))}</p>
          <div class="qr-svg">${renderQrSvg(joinUrl)}</div>
          <span class="room-code-chip">${esc(roomId)}</span>
          <button class="btn btn-sm" data-action="copy-join-link">${esc(t(app.lang, 'copyLink'))}</button>
        </div>
      ` : ''}

      ${app.hostContribOpen ? renderContributorPanel({ isHostSheet: true }) : `
        <div class="panel" style="display:flex;flex-direction:column;gap:8px;">
          <div>
            <div class="setup-banner-title">${esc(t(app.lang, 'contributeBannerTitle'))}</div>
            <p class="small-note" style="margin:2px 0 0;">${esc(t(app.lang, 'contributeBannerSubtitle'))}</p>
          </div>
          <button class="btn btn-cobalt btn-block" data-action="open-host-contrib">${esc(t(app.lang, 'contributeHere'))}</button>
        </div>
      `}

      <div class="panel">
        <div class="setup-banner-title" style="margin-bottom:2px;">${esc(t(app.lang, 'autoFillTitle'))}</div>
        <p class="small-note" style="margin:0 0 10px;">${esc(t(app.lang, 'autoFillSubtitle'))}</p>

        <div class="grid-4" style="margin-bottom:12px;">
          <button class="btn btn-sm btn-mustard" data-action="host-top-up" data-count="5" ${matchingDbCount === 0 ? 'disabled' : ''}>${esc(t(app.lang, 'addRandomBtn', { count: 5 }))}</button>
          <button class="btn btn-sm btn-mustard" data-action="host-top-up" data-count="10" ${matchingDbCount === 0 ? 'disabled' : ''}>${esc(t(app.lang, 'addRandomBtn', { count: 10 }))}</button>
          <button class="btn btn-sm" data-action="host-top-up" data-count="20" ${matchingDbCount === 0 ? 'disabled' : ''}>${esc(t(app.lang, 'addRandomBtn', { count: 20 }))}</button>
          <button class="btn btn-sm" data-action="host-top-up" data-count="40" ${matchingDbCount === 0 ? 'disabled' : ''}>${esc(t(app.lang, 'addRandomBtn', { count: 40 }))}</button>
        </div>

        <div class="divider" style="margin-bottom:10px;"></div>

        <div class="field">
          <span class="field-label">${esc(t(app.lang, 'audienceLabel'))} (${matchingDbCount})</span>
          <div class="segmented">
            ${AUDIENCE_MODES.map((m) => `
              <button class="seg-btn ${cfg.audience === m ? 'active' : ''}" data-action="set-cfg" data-key="audience" data-val="${m}">
                ${esc(t(app.lang, m === 'fr' ? 'audienceFr' : m === 'us' ? 'audienceUs' : m === 'shared' ? 'audienceShared' : 'audienceMixed'))}
              </button>
            `).join('')}
          </div>
          <div class="audience-help-box">${esc(t(app.lang, audienceHelpKey))}</div>
        </div>

        <div class="field">
          <span class="field-label">${esc(t(app.lang, 'ageLabel'))}</span>
          <div class="segmented">
            ${AGE_TIERS.map((a) => `
              <button class="seg-btn ${cfg.age === a ? 'active' : ''}" data-action="set-cfg" data-key="age" data-val="${a}">
                ${esc(t(app.lang, a === 'kids' ? 'ageKids' : a === 'family' ? 'ageFamily' : 'ageAdults'))}
              </button>
            `).join('')}
          </div>
        </div>

        <div class="field">
          <span class="field-label">${esc(t(app.lang, 'difficultyLabel'))}</span>
          <div class="segmented">
            ${FAMILIARITY_TIERS.map((d) => `
              <button class="seg-btn ${cfg.difficulty === d ? 'active' : ''}" data-action="set-cfg" data-key="difficulty" data-val="${d}">
                ${esc(t(app.lang, d === 'mainstream' ? 'diffMainstream' : d === 'standard' ? 'diffStandard' : 'diffExpert'))}
              </button>
            `).join('')}
          </div>
        </div>

        <div class="grid-2" style="margin-top:8px;">
          <div class="field">
            <label class="field-label">${esc(t(app.lang, 'maxPerPlayer'))}</label>
            <input class="input" type="number" min="1" max="20" value="${cfg.maxPerPlayer}" data-input-cfg="maxPerPlayer">
          </div>
          <div class="field">
            <label class="field-label">${esc(t(app.lang, 'bowlCapLabel'))}</label>
            <input class="input" type="number" min="0" max="200" value="${cfg.bowlCap || 0}" data-input-cfg="bowlCap">
          </div>
        </div>

        <label class="toggle-row">
          <span style="font-weight:700;font-size:0.9rem;">${esc(t(app.lang, 'showHints'))}</span>
          <input type="checkbox" ${cfg.showHint ? 'checked' : ''} data-check-cfg="showHint">
        </label>
      </div>

      <div class="panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:6px;">
          <h3 class="section-title" style="margin:0;font-size:1.05rem;">${esc(t(app.lang, 'playersJoined', { count: summary.players.length }))}</h3>
          <div style="display:flex;align-items:center;gap:6px;">
            ${summary.dbTopUpCount > 0 ? `<span class="roster-count">${esc(t(app.lang, 'autoFillBadge', { count: summary.dbTopUpCount }))}</span>` : ''}
            ${summary.players.length > 0 ? `<button class="pill-btn" data-action="clear-players">${esc(t(app.lang, 'clearPlayers'))}</button>` : ''}
          </div>
        </div>

        <div class="roster-list" style="margin-bottom:10px;">
          ${summary.players.map((p) => `
            <div class="roster-item">
              <span class="roster-name">${esc(p.name)}</span>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="roster-count">${p.cardCount}</span>
                <button class="pill-btn" data-action="rename-player" data-id="${esc(p.id)}">✎</button>
                <button class="pill-btn" data-action="remove-player" data-id="${esc(p.id)}" data-count="${p.cardCount}">✕</button>
              </div>
            </div>
          `).join('')}
        </div>

        <form id="add-player-form" class="input-row">
          <input class="input" name="playerName" placeholder="${esc(t(app.lang, 'addPlayerPlaceholder'))}">
          <button class="btn btn-sm" type="submit">+</button>
        </form>
      </div>

      <button class="btn btn-lg btn-sage btn-block" data-action="go-rules" ${summary.players.length < 2 || summary.totalCards < 2 ? 'disabled' : ''}>
        ${esc(t(app.lang, 'nextStepTeams', { count: effectiveBowlCount }))}
      </button>
    </main>
  `;
}

function renderRules() {
  const cfg = app.setup.config;
  const players = app.setup.players;
  if (cfg.mode === 'teams' && (!app.setup.teams || app.setup.teams.length < 2)) {
    autoBalanceTeams(app.setup, 2, app.lang);
  }
  relabelDefaultTeams(app.setup, app.lang);
  if (cfg.mode === 'teams' && app.setup.teams.length > 0 && !app.setup.teams.some((tm) => tm.id === app.setup.startingTeamId)) {
    app.setup.startingTeamId = app.setup.teams[0].id;
  }

  const playerById = new Map(players.map((p) => [p.id, p]));
  const canStart =
    (cfg.mode === 'ring' && players.length >= 3) ||
    (cfg.mode === 'teams' && app.setup.teams.length >= 2 && app.setup.teams.every((tm) => tm.playerIds.length > 0));

  return `
    ${renderTopbar()}
    <main class="screen">
      <div class="panel">
        <div class="field">
          <span class="field-label">${esc(t(app.lang, 'gameModeLabel'))}</span>
          <div class="segmented">
            <button class="seg-btn ${cfg.mode === 'teams' ? 'active' : ''}" data-action="set-cfg" data-key="mode" data-val="teams">${esc(t(app.lang, 'modeTeams'))}</button>
            <button class="seg-btn ${cfg.mode === 'ring' ? 'active' : ''}" data-action="set-cfg" data-key="mode" data-val="ring">${esc(t(app.lang, 'modeRing'))}</button>
          </div>
        </div>

        ${cfg.mode === 'teams' ? `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin:10px 0 8px;">
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="field-label">${esc(t(app.lang, 'teamCountLabel'))}</span>
              ${[2, 3, 4].filter((n) => n <= Math.max(2, players.length)).map((n) => `
                <button class="pill-btn ${app.setup.teams.length === n ? 'btn-mustard' : ''}" data-action="set-team-count" data-count="${n}">${n}</button>
              `).join('')}
            </div>
            <button class="pill-btn" data-action="auto-balance-teams">${esc(t(app.lang, 'autoBalance'))}</button>
          </div>

          <div class="team-buckets">
            ${app.setup.teams.map((team, tIdx) => {
              const isStarter = app.setup.startingTeamId === team.id;
              return `
                <div class="team-bucket ${isStarter ? 'starter' : ''}">
                  <div class="team-bucket-header" style="justify-content:space-between;">
                    <div style="display:flex;align-items:center;gap:6px;">
                      <span class="team-dot" style="background:${TEAM_COLORS[(team.colorIndex ?? tIdx) % TEAM_COLORS.length]}"></span>
                      <span>${esc(team.name)}</span>
                    </div>
                    <button class="starter-pill ${isStarter ? 'active' : ''}" data-action="set-starting-team" data-tid="${esc(team.id)}">
                      ${isStarter ? '★ ' + esc(t(app.lang, 'startsFirst')) : esc(t(app.lang, 'pickStarter'))}
                    </button>
                  </div>
                  <div>
                    ${team.playerIds.map((pid) => {
                      const p = playerById.get(pid);
                      return p ? `<button class="player-chip" data-action="cycle-player-team" data-pid="${esc(pid)}">${esc(p.name)} ↻</button>` : '';
                    }).join('')}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <p class="small-note" style="margin:6px 0 8px;">${esc(t(app.lang, 'ringExplain'))}</p>
          <div class="roster-list">
            ${players.map((p, idx) => `
              <div class="roster-item">
                <span class="roster-name">${idx + 1}. ${esc(p.name)}</span>
                <div style="display:flex;gap:4px;">
                  <button class="pill-btn" data-action="move-player" data-idx="${idx}" data-dir="-1" ${idx === 0 ? 'disabled' : ''}>↑</button>
                  <button class="pill-btn" data-action="move-player" data-idx="${idx}" data-dir="1" ${idx === players.length - 1 ? 'disabled' : ''}>↓</button>
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </div>

      <div class="panel">
        <div class="field">
          <span class="field-label">${esc(t(app.lang, 'turnDurationLabel'))}</span>
          <div class="segmented">
            ${[20, 30, 45, 60, 90].map((sec) => `
              <button class="seg-btn ${cfg.turnDurationSec === sec ? 'active' : ''}" data-action="set-cfg" data-key="turnDurationSec" data-val="${sec}">${sec}s</button>
            `).join('')}
          </div>
        </div>

        <label class="toggle-row">
          <span style="font-weight:700;font-size:0.88rem;">${esc(t(app.lang, 'allowPassR1'))}</span>
          <input type="checkbox" ${cfg.allowPassInRound1 ? 'checked' : ''} data-check-cfg="allowPassInRound1">
        </label>

        <div class="divider"></div>
        <span class="field-label">${esc(t(app.lang, 'roundPointsTitle'))}</span>
        <div class="grid-3" style="margin-top:6px;">
          ${cfg.rounds.map((r, i) => `
            <div class="field">
              <label class="field-label">R${i + 1}</label>
              <input class="input" type="number" min="1" max="10" value="${r.points}" data-round-pts="${i}">
            </div>
          `).join('')}
        </div>

        <div class="field" style="margin-top:8px;">
          <span class="field-label">${esc(t(app.lang, 'round4Label'))}</span>
          <div class="segmented">
            <button class="seg-btn ${cfg.round4Mode === 'off' ? 'active' : ''}" data-action="set-cfg" data-key="round4Mode" data-val="off">${esc(t(app.lang, 'round4Off'))}</button>
            <button class="seg-btn ${cfg.round4Mode === 'statue' ? 'active' : ''}" data-action="set-cfg" data-key="round4Mode" data-val="statue">${esc(t(app.lang, 'round4Statue'))}</button>
            <button class="seg-btn ${cfg.round4Mode === 'sound' ? 'active' : ''}" data-action="set-cfg" data-key="round4Mode" data-val="sound">${esc(t(app.lang, 'round4Sound'))}</button>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <button class="btn" data-action="back-to-setup">←</button>
        <button class="btn btn-lg btn-sage" data-action="launch-game" ${!canStart ? 'disabled' : ''}>${esc(t(app.lang, 'startGame'))}</button>
      </div>
    </main>
  `;
}

function renderScoreboardList(view) {
  const rows = view.mode === 'teams'
    ? view.teams.map((tm) => ({ id: tm.id, name: tm.name, pts: view.scores[tm.id] || 0 }))
    : view.players.map((p) => ({ id: p.id, name: p.name, pts: view.scores[p.id] || 0 }));
  rows.sort((a, b) => b.pts - a.pts);
  const topPts = rows[0]?.pts ?? 0;

  return `
    <div class="roster-list">
      ${rows.map((r, i) => `
        <div class="score-row ${i === 0 && topPts > 0 ? 'leader' : ''}">
          <span>${i + 1}. ${esc(r.name)}</span>
          <span class="score-pts">${esc(t(app.lang, 'ptsUnit', { pts: r.pts }))}</span>
        </div>
      `).join('')}
    </div>
  `;
}

function renderTurnHeader(view) {
  const turn = view.currentTurn;
  const guesser = turn.type === 'team' ? turn.teamName : turn.guesserName;
  const guesserRole = turn.type === 'team' ? t(app.lang, 'teamRole') : t(app.lang, 'guesserRole');
  const remainSec = app.turnEndsAt ? Math.max(0, (app.turnEndsAt - Date.now()) / 1000) : view.turnDurationSec;
  const pct = view.turnDurationSec > 0 ? Math.max(0, Math.min(100, (remainSec / view.turnDurationSec) * 100)) : 100;

  return `
    <div class="turn-strip">
      <div class="turn-pair">
        <div class="turn-names">
          <span>${esc(turn.actorName)}</span>
          <span style="color:var(--vermilion);">→</span>
          <span>${esc(guesser)}</span>
        </div>
        <div class="turn-roles">${esc(t(app.lang, 'actorRole'))} · ${esc(guesserRole)}</div>
      </div>
      <div id="live-clock" class="timer-clock ${remainSec <= 5 ? 'urgent' : ''}">${fmtClock(remainSec)}</div>
    </div>
    <div class="timer-bar">
      <div id="live-timer-fill" class="timer-bar-fill" style="width:${pct.toFixed(1)}%;"></div>
    </div>
  `;
}

function renderPlayingCard(card, audience, showHint) {
  const disp = formatCardDisplay(card, { uiLang: app.lang, audience, showHint });
  return `
    <div class="card-stage">
      <article class="play-card card-flip" data-card-id="${esc(card?.id || '')}">
        <div class="play-card-inner">
          <span class="card-pip tl">${ICONS.pot}</span>
          <span class="card-pip tr">${ICONS.diamond}</span>
          <span class="card-pip bl">${ICONS.diamond}</span>
          <span class="card-pip br">${ICONS.pot}</span>
          <h1 class="card-name">${esc(disp.primary)}</h1>
          ${disp.secondary ? `<p class="card-secondary">${esc(disp.secondary)}</p>` : ''}
          ${disp.hint ? `<p class="card-hint">${esc(disp.hint)}</p>` : ''}
          <div class="card-ornament">${ICONS.ornament}</div>
        </div>
      </article>
    </div>
  `;
}

function renderGameplay({ view, audience, showHint }) {
  const roundNum = view.roundIndex + 1;
  const rMeta = roundMeta(app.lang, view.currentRound);
  const badge = t(app.lang, 'roundBanner', {
    num: roundNum,
    name: rMeta.name,
    pts: view.currentRound.points
  });
  rootEl.setAttribute('data-round', String(Math.min(4, roundNum)));

  const turn = view.currentTurn;
  const guesser = turn.type === 'team' ? turn.teamName : turn.guesserName;

  // --- TURN READY (HANDOFF COVER) ---
  if (view.phase === 'turn_ready') {
    return `
      ${renderTopbar({ roundBadge: badge, remainingCount: view.remainingCount })}
      <main class="screen" style="justify-content:space-between;">
        <div class="panel" style="text-align:center;">
          <p class="field-label" style="margin:0 0 6px;">${esc(rMeta.rule)}</p>
          <p class="section-sub">${esc(t(app.lang, 'handPhoneTo'))}</p>
          <h1 style="font-family:var(--font-serif);font-size:2.1rem;margin:6px 0;">
            ${esc(turn.actorName)} <span style="color:var(--vermilion);">→</span> ${esc(guesser)}
          </h1>
        </div>

        <div class="panel">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span class="field-label">${esc(t(app.lang, 'scoreboard'))}</span>
            <div style="display:flex;align-items:center;gap:6px;">
              <button class="pill-btn" data-action="toggle-lang" aria-label="${esc(t(app.lang, 'language'))}">${app.lang === 'fr' ? 'EN' : 'FR'}</button>
              <button class="pill-btn" data-action="toggle-mute" aria-label="Sound">${audio.isMuted() ? ICONS.soundOff : ICONS.soundOn}</button>
            </div>
          </div>
          ${renderScoreboardList(view)}
        </div>

        <button class="btn btn-lg btn-sage btn-block" data-action="game-start-turn">${esc(t(app.lang, 'tapToReveal'))}</button>
      </main>
    `;
  }

  // --- TURN ACTIVE (CLEAN SINGLE-PHONE LAYOUT) ---
  if (view.phase === 'turn_active') {
    const allowPass = view.currentRound.allowPass;
    return `
      ${renderTopbar({ roundBadge: badge, remainingCount: view.remainingCount })}
      <main class="screen">
        ${renderTurnHeader(view)}
        ${renderPlayingCard(view.activeCard, audience, showHint)}
        <div class="controls-dock">
          <div class="action-row-main">
            <button class="btn btn-lg btn-outline-vermilion" data-action="game-pass" data-override="${allowPass ? '0' : '1'}">
              ${esc(t(app.lang, allowPass ? 'passBtn' : 'passOverride'))}
            </button>
            <button class="btn btn-lg btn-sage" data-action="game-got-it">
              ${esc(t(app.lang, 'gotIt'))}
            </button>
          </div>
          <div class="action-row-sub">
            <button class="btn btn-sm btn-vermilion" data-action="game-foul">${esc(t(app.lang, 'foulBtn'))}</button>
          </div>
        </div>
      </main>
    `;
  }

  // --- TURN RECAP ---
  if (view.phase === 'turn_recap') {
    const log = view.recapEntries || view.turnLog || [];
    return `
      ${renderTopbar({ roundBadge: badge, remainingCount: view.remainingCount })}
      <main class="screen">
        <div class="panel">
          <h2 class="section-title">${esc(t(app.lang, 'recapTitle'))}</h2>
          <p class="section-sub">${esc(t(app.lang, 'recapSubtitle'))}</p>
        </div>

        <div class="recap-list">
          ${log.map((entry) => {
            const disp = formatCardDisplay(entry.card, { uiLang: app.lang, audience, showHint: false });
            const nextStatus = entry.status === 'got_it' ? 'passed' : 'got_it';
            const isBuzzer = Boolean(entry.wasTimeout || entry.status === 'timeout');
            return `
              <button class="recap-item ${isBuzzer ? 'buzzer-beater' : ''}" data-action="game-recap-toggle" data-idx="${entry.index}" data-next="${nextStatus}">
                <div style="text-align:left;">
                  ${isBuzzer ? `<div class="buzzer-tag">${esc(t(app.lang, 'buzzerBeaterLabel'))}</div>` : ''}
                  <span class="recap-item-name">${esc(disp.primary)}</span>
                </div>
                <span class="recap-badge ${entry.status}">${esc(statusLabel(app.lang, entry.status))}</span>
              </button>
            `;
          }).join('')}
        </div>

        <div style="margin-top:auto;">
          <button class="btn btn-lg btn-sage btn-block" data-action="game-confirm-recap">
            ${esc(t(app.lang, 'confirmTurn'))}
          </button>
        </div>
      </main>
    `;
  }

  // --- ROUND COMPLETE ---
  if (view.phase === 'round_complete') {
    return `
      ${renderTopbar({ roundBadge: badge })}
      <main class="screen" style="justify-content:space-between;">
        <div class="panel" style="text-align:center;">
          <h1 class="section-title" style="font-size:1.7rem;">${esc(t(app.lang, 'roundCompleteTitle', { num: roundNum }))}</h1>
          ${renderScoreboardList(view)}
        </div>
        <button class="btn btn-lg btn-cobalt btn-block" data-action="game-next-round">
          ${esc(t(app.lang, 'nextRoundBtn', { num: roundNum + 1 }))}
        </button>
      </main>
    `;
  }

  // --- GAME OVER ---
  return `
    ${renderTopbar({ roundBadge: badge })}
    <main class="screen" style="justify-content:space-between;">
      <div class="panel" style="text-align:center;">
        <h1 class="section-title" style="font-size:1.85rem;">${esc(t(app.lang, 'gameOverTitle'))}</h1>
        ${renderScoreboardList(view)}
      </div>
      <button class="btn btn-lg btn-sage btn-block" data-action="play-again-same-players">${esc(t(app.lang, 'playAgain'))}</button>
    </main>
  `;
}

function renderGuest() {
  return `
    ${renderTopbar()}
    <main class="screen">
      <div class="panel" style="display:flex;justify-content:space-between;align-items:center;">
        <span class="room-code-chip">${esc(sync.getRoomId() || '')}</span>
        <span class="roster-count">${esc(t(app.lang, 'cardsInPot', { count: app.guestTotalCards }))}</span>
      </div>
      ${renderContributorPanel({ isHostSheet: false })}
    </main>
  `;
}

function render() {
  if (app.view === 'home') {
    rootEl.setAttribute('data-round', '1');
    rootEl.innerHTML = renderHome();
  } else if (app.view === 'setup') {
    rootEl.setAttribute('data-round', '1');
    rootEl.innerHTML = renderSetup();
  } else if (app.view === 'rules') {
    rootEl.setAttribute('data-round', '1');
    rootEl.innerHTML = renderRules();
  } else if (app.view === 'game' && app.engine) {
    rootEl.innerHTML = renderGameplay({
      view: app.engine.getActorView(),
      audience: app.setup.config.audience,
      showHint: app.setup.config.showHint
    });
  } else if (app.view === 'guest') {
    rootEl.innerHTML = renderGuest();
  }
}

// --- Settings & Confirm Modals ---
function openSettingsModal() {
  const wasOpen = modalRoot.innerHTML.trim().length > 0;
  const buildLabel = rootEl.getAttribute('data-build') || 'dev';
  modalRoot.innerHTML = `
    <div class="modal-backdrop" data-action="close-modal-backdrop">
      <div class="modal-sheet">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h2 class="section-title" style="margin:0;">${esc(t(app.lang, 'settings'))}</h2>
          <button class="pill-btn" data-action="close-modal" aria-label="Close">✕</button>
        </div>

        <div class="field">
          <span class="field-label">${esc(t(app.lang, 'language'))}</span>
          <div class="segmented">
            <button class="seg-btn ${app.lang === 'en' ? 'active' : ''}" data-action="set-lang" data-lang="en">English</button>
            <button class="seg-btn ${app.lang === 'fr' ? 'active' : ''}" data-action="set-lang" data-lang="fr">Français</button>
          </div>
        </div>

        <div class="panel panel-warm">
          <h3 class="section-title" style="font-size:1rem;">${esc(t(app.lang, 'installGuideTitle'))}</h3>
          <p class="small-note" style="margin:0 0 6px;">${esc(t(app.lang, 'installIos'))}</p>
          <p class="small-note" style="margin:0;">${esc(t(app.lang, 'installAndroid'))}</p>
          ${app.deferredInstallPrompt ? `<button class="btn btn-sm btn-sage btn-block" style="margin-top:8px;" data-action="trigger-install">${esc(t(app.lang, 'installBtn'))}</button>` : ''}
        </div>

        <div class="small-note" style="text-align:center;">
          ${esc(t(app.lang, 'buildLabel'))}: ${esc(buildLabel)} · DB: ${app.dbEntries.length}
        </div>
      </div>
    </div>
  `;
  if (!wasOpen) historySync.push('modal');
}

function openRemovePlayerModal(playerId, name) {
  const wasOpen = modalRoot.innerHTML.trim().length > 0;
  modalRoot.innerHTML = `
    <div class="modal-backdrop" data-action="close-modal-backdrop">
      <div class="modal-sheet">
        <h2 class="section-title">${esc(t(app.lang, 'removePlayerConfirm', { name }))}</h2>
        <div class="grid-2">
          <button class="btn btn-mustard" data-action="confirm-remove-player" data-id="${esc(playerId)}" data-keep="1">${esc(t(app.lang, 'keepCards'))}</button>
          <button class="btn btn-vermilion" data-action="confirm-remove-player" data-id="${esc(playerId)}" data-keep="0">${esc(t(app.lang, 'dropCards'))}</button>
        </div>
      </div>
    </div>
  `;
  if (!wasOpen) historySync.push('modal');
}

function closeModal({ popHistory = true } = {}) {
  const wasOpen = modalRoot.innerHTML.trim().length > 0;
  modalRoot.innerHTML = '';
  if (wasOpen && popHistory) {
    historySync.popSilently(1);
  }
}

const historySync = createHistorySync({
  onBack() {
    const action = resolveBackAction({
      modalOpen: modalRoot.innerHTML.trim().length > 0,
      hostContribOpen: app.hostContribOpen,
      view: app.view,
      gamePhase: app.engine ? app.engine.snapshot().phase : null
    });

    if (action.type === 'close_modal') {
      closeModal({ popHistory: false });
    } else if (action.type === 'close_host_contrib') {
      app.hostContribOpen = false;
      render();
    } else if (action.type === 'set_view') {
      stopTurnTimer();
      wakeLock.release();
      app.view = action.view;
      render();
    }
    return action;
  }
});

function navigateToView(nextView, { push = true } = {}) {
  const changed = app.view !== nextView;
  app.view = nextView;
  if (push && changed && nextView !== 'home') {
    historySync.push(nextView);
  }
  render();
}

window.addEventListener('popstate', (ev) => {
  historySync.handlePopState(ev);
});

window.addEventListener('pageshow', (ev) => {
  if (ev.persisted || !rootEl.hasChildNodes()) {
    render();
  }
});

function startFreshSetup({ keepFromPrev = null } = {}) {
  stopTurnTimer();
  clearSessionState();
  if (keepFromPrev) {
    app.setup = createNextGameSetup(keepFromPrev);
  } else {
    app.setup = createSetupState();
    const remembered = loadLastPlayers();
    for (const name of remembered) {
      addPlayer(app.setup, name);
    }
  }
  relabelDefaultTeams(app.setup, app.lang);
  app.engine = null;
  app.showQr = true;
  app.hostContribOpen = false;
  app.contribDraft = null;
  sync.startHost();
  navigateToView('setup');
  persistHostSession();
}

// --- Event Delegation ---
document.addEventListener('pointerdown', () => audio.unlock(), { passive: true });

document.addEventListener('click', (ev) => {
  const btn = ev.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;

  switch (action) {
    case 'go-home':
      if (app.view === 'game' && app.engine?.snapshot().phase === 'turn_active') return;
      stopTurnTimer();
      wakeLock.release();
      app.hostContribOpen = false;
      app.view = 'home';
      historySync.resetToHome();
      render();
      break;
    case 'toggle-lang':
      app.lang = app.lang === 'fr' ? 'en' : 'fr';
      relabelDefaultTeams(app.setup, app.lang);
      savePreferences({ lang: app.lang, muted: audio.isMuted() });
      render();
      break;
    case 'set-lang':
      app.lang = btn.dataset.lang === 'fr' ? 'fr' : 'en';
      relabelDefaultTeams(app.setup, app.lang);
      savePreferences({ lang: app.lang, muted: audio.isMuted() });
      openSettingsModal();
      render();
      break;
    case 'toggle-mute':
      audio.toggleMute();
      savePreferences({ lang: app.lang, muted: audio.isMuted() });
      render();
      break;
    case 'open-settings':
      openSettingsModal();
      break;
    case 'close-modal':
      closeModal();
      break;
    case 'close-modal-backdrop':
      if (shouldCloseModalBackdrop(ev.target, btn)) {
        closeModal();
      }
      break;
    case 'trigger-install':
      if (app.deferredInstallPrompt) {
        app.deferredInstallPrompt.prompt();
        app.deferredInstallPrompt = null;
        closeModal();
      }
      break;
    case 'start-new-setup':
      startFreshSetup();
      break;
    case 'play-again-same-players':
      startFreshSetup({ keepFromPrev: app.setup });
      break;
    case 'resume-saved': {
      const saved = loadSessionState();
      if (!saved) return;
      app.setup = saved.setup || createSetupState();
      app.engine = saved.engine ? restoreGameEngine(saved.engine) : null;
      sync.startHost(saved.roomId || null);
      navigateToView(app.engine ? 'game' : (saved.view || 'setup'));
      break;
    }
    case 'toggle-qr':
      app.showQr = !app.showQr;
      if (app.showQr) wakeLock.acquire();
      render();
      break;
    case 'copy-join-link': {
      const url = getJoinUrl(sync.getRoomId());
      navigator.clipboard?.writeText(url).then(() => showToast(t(app.lang, 'copied'))).catch(() => {});
      break;
    }
    case 'set-cfg': {
      const { key, val } = btn.dataset;
      app.setup.config[key] = key === 'turnDurationSec' ? Number(val) : val;
      if (key === 'age' || key === 'audience') {
        app.setup.config.showHint =
          app.setup.config.age !== 'adults' ||
          app.setup.config.audience === 'shared' ||
          app.setup.config.audience === 'mixed';
      }
      persistHostSession();
      sync.broadcastToContributors(buildRoomConfigForGuests());
      render();
      break;
    }
    case 'open-host-contrib':
      if (!app.hostContribOpen) {
        app.hostContribOpen = true;
        historySync.push('contrib');
      }
      if (!app.contribDraft) app.contribDraft = makeFreshContribDraft();
      render();
      break;
    case 'close-host-contrib':
      if (app.hostContribOpen) {
        app.hostContribOpen = false;
        historySync.popSilently(1);
      }
      render();
      break;
    case 'contrib-deal': {
      const cfg = app.view === 'guest' ? (app.guestRoomConfig || app.setup.config) : app.setup.config;
      const nameEl = document.getElementById('contrib-name');
      if (nameEl && app.contribDraft) app.contribDraft.playerName = nameEl.value;
      app.contribDraft.dealSuggestion = dealOneSuggestion(cfg, app.contribDraft);
      render();
      break;
    }
    case 'contrib-keep-deal': {
      const nameEl = document.getElementById('contrib-name');
      if (nameEl && app.contribDraft) app.contribDraft.playerName = nameEl.value;
      if (app.contribDraft?.dealSuggestion) {
        app.contribDraft.cards.push({ dbEntry: app.contribDraft.dealSuggestion });
        app.contribDraft.dealSuggestion = null;
        audio.playTap();
      }
      render();
      break;
    }
    case 'contrib-remove-card': {
      const idx = Number(btn.dataset.idx);
      const nameEl = document.getElementById('contrib-name');
      if (nameEl && app.contribDraft) app.contribDraft.playerName = nameEl.value;
      app.contribDraft?.cards.splice(idx, 1);
      render();
      break;
    }
    case 'contrib-submit': {
      const nameEl = document.getElementById('contrib-name');
      if (nameEl && app.contribDraft) app.contribDraft.playerName = nameEl.value;
      const draft = app.contribDraft;
      if (!draft?.playerName?.trim()) {
        nameEl?.focus();
        return;
      }
      if (app.view === 'guest') {
        sync.sendToHost({
          type: 'SUBMIT_BATCH',
          playerName: draft.playerName,
          batchId: draft.batchId,
          cards: draft.cards
        });
      } else {
        const res = submitContributionBatch(app.setup, {
          playerName: draft.playerName,
          batchId: draft.batchId,
          cards: draft.cards
        });
        if (res.ok) {
          draft.submitted = true;
          audio.playGotIt();
          persistHostSession();
          sync.broadcastToContributors(buildRoomConfigForGuests());
        }
      }
      render();
      break;
    }
    case 'contrib-edit':
      if (app.contribDraft) app.contribDraft.submitted = false;
      render();
      break;
    case 'contrib-another':
      app.contribDraft = makeFreshContribDraft('');
      render();
      break;
    case 'host-top-up': {
      const count = Number(btn.dataset.count || 5);
      const cfg = app.setup.config;
      const picks = sampleEntries(app.dbEntries, count, {
        audience: cfg.audience,
        age: cfg.age,
        difficulty: cfg.difficulty
      });
      const added = addHostDbTopUp(app.setup, picks);
      if (added > 0) {
        audio.playTap();
        persistHostSession();
        sync.broadcastToContributors(buildRoomConfigForGuests());
        showToast(t(app.lang, 'autoFilledToast', { count: added }));
        render();
      }
      break;
    }
    case 'clear-players': {
      const ids = app.setup.players.map((p) => p.id);
      for (const pid of ids) {
        removePlayer(app.setup, pid, { keepCards: true });
      }
      app.setup.teams = [];
      saveLastPlayers([]);
      persistHostSession();
      render();
      break;
    }
    case 'rename-player': {
      const pid = btn.dataset.id;
      const p = app.setup.players.find((x) => x.id === pid);
      if (!p) return;
      const next = window.prompt(t(app.lang, 'yourName'), p.name);
      if (next && next.trim()) {
        renamePlayer(app.setup, pid, next);
        persistHostSession();
        render();
      }
      break;
    }
    case 'remove-player': {
      const pid = btn.dataset.id;
      const count = Number(btn.dataset.count || 0);
      const p = app.setup.players.find((x) => x.id === pid);
      if (!p) return;
      if (count > 0) {
        openRemovePlayerModal(pid, p.name);
      } else {
        removePlayer(app.setup, pid, { keepCards: true });
        persistHostSession();
        render();
      }
      break;
    }
    case 'confirm-remove-player':
      removePlayer(app.setup, btn.dataset.id, { keepCards: btn.dataset.keep === '1' });
      closeModal();
      persistHostSession();
      render();
      break;
    case 'go-rules':
      if (app.setup.players.length >= 3 && app.setup.players.length % 2 === 1 && app.setup.teams.length === 0) {
        app.setup.config.mode = 'ring';
      } else if (app.setup.teams.length < 2) {
        autoBalanceTeams(app.setup, 2, app.lang);
      }
      relabelDefaultTeams(app.setup, app.lang);
      navigateToView('rules');
      persistHostSession();
      break;
    case 'back-to-setup':
      app.view = 'setup';
      historySync.popSilently(1);
      render();
      break;
    case 'set-team-count':
      autoBalanceTeams(app.setup, Number(btn.dataset.count || 2), app.lang);
      persistHostSession();
      render();
      break;
    case 'auto-balance-teams':
      autoBalanceTeams(app.setup, app.setup.teams.length || 2, app.lang);
      persistHostSession();
      render();
      break;
    case 'set-starting-team':
      app.setup.startingTeamId = btn.dataset.tid;
      audio.playTap();
      persistHostSession();
      render();
      break;
    case 'cycle-player-team': {
      const pid = btn.dataset.pid;
      const teams = app.setup.teams;
      const curIdx = teams.findIndex((tm) => tm.playerIds.includes(pid));
      if (curIdx !== -1 && teams.length >= 2) {
        const nextIdx = (curIdx + 1) % teams.length;
        const copy = teams.map((tm) => ({ ...tm, playerIds: tm.playerIds.filter((id) => id !== pid) }));
        copy[nextIdx].playerIds.push(pid);
        app.setup.teams = copy;
        persistHostSession();
        render();
      }
      break;
    }
    case 'move-player': {
      const idx = Number(btn.dataset.idx);
      const dir = Number(btn.dataset.dir);
      const next = idx + dir;
      if (next >= 0 && next < app.setup.players.length) {
        const arr = app.setup.players;
        [arr[idx], arr[next]] = [arr[next], arr[idx]];
        persistHostSession();
        render();
      }
      break;
    }
    case 'launch-game': {
      const cfg = app.setup.config;
      const bowl = finalizeBowl(app.setup);
      const rounds = cfg.rounds.map((r, i) => ({
        ...r,
        allowPass: i === 0 ? Boolean(cfg.allowPassInRound1) : true
      }));
      if (cfg.round4Mode === 'statue' || cfg.round4Mode === 'sound') {
        rounds.push({
          id: 'r4',
          key: cfg.round4Mode,
          points: cfg.round4Points || 4,
          allowPass: true
        });
      }
      app.engine = createGameEngine({
        bowl,
        mode: cfg.mode,
        teams: app.setup.teams,
        players: app.setup.players,
        startingTeamId: app.setup.startingTeamId,
        rounds,
        turnDurationSec: cfg.turnDurationSec
      });
      navigateToView('game');
      persistHostSession();
      break;
    }

    // --- GAMEPLAY ACTIONS ---
    case 'game-start-turn':
      startTurnOnHost();
      break;
    case 'game-got-it':
      if (app.engine?.markGotIt().ok) {
        audio.playGotIt();
        checkAutoRecapTimerStop();
        persistHostSession();
        render();
      }
      break;
    case 'game-pass':
      if (app.engine?.markPass({ override: btn.dataset.override === '1' }).ok) {
        audio.playPass();
        checkAutoRecapTimerStop();
        persistHostSession();
        render();
      }
      break;
    case 'game-foul':
      if (app.engine?.markFoul().ok) {
        stopTurnTimer();
        wakeLock.release();
        audio.playFoul();
        persistHostSession();
        render();
      }
      break;
    case 'game-recap-toggle': {
      const entryIndex = Number(btn.dataset.idx);
      const desiredStatus = btn.dataset.next;
      if (app.engine?.recapToggleCard(entryIndex, desiredStatus).ok) {
        audio.playTap();
        persistHostSession();
        render();
      }
      break;
    }
    case 'game-confirm-recap':
      if (app.engine) {
        const res = app.engine.confirmTurnRecap();
        if (res.ok) {
          if (res.phase === 'round_complete' || res.phase === 'game_over') audio.playFanfare();
          persistHostSession();
          render();
          checkPendingSwReload();
        }
      }
      break;
    case 'game-next-round':
      if (app.engine?.startNextRound().ok) {
        audio.playTap();
        persistHostSession();
        render();
      }
      break;
  }
});

document.addEventListener('submit', (ev) => {
  ev.preventDefault();
  if (ev.target.id === 'join-code-form') {
    const code = ev.target.elements.roomCode.value.trim().toLowerCase();
    if (!code) return;
    app.contribDraft = makeFreshContribDraft();
    sync.joinAsGuest(code);
    navigateToView('guest');
  } else if (ev.target.id === 'add-player-form') {
    const name = ev.target.elements.playerName.value.trim();
    if (!name) return;
    addPlayer(app.setup, name);
    ev.target.reset();
    persistHostSession();
    render();
  } else if (ev.target.id === 'contrib-custom-form') {
    const nameEl = document.getElementById('contrib-name');
    const cardEl = document.getElementById('contrib-custom-input');
    if (nameEl && app.contribDraft) app.contribDraft.playerName = nameEl.value;
    const text = cardEl?.value.trim();
    if (text && app.contribDraft) {
      app.contribDraft.cards.push({ customName: text });
      audio.playTap();
      render();
      document.getElementById('contrib-custom-input')?.focus();
    }
  }
});

document.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.dataset.inputCfg) {
    const key = el.dataset.inputCfg;
    const val = Number(el.value);
    app.setup.config[key] = key === 'bowlCap' ? (val > 0 ? val : null) : Math.max(1, Math.min(20, val || 5));
    persistHostSession();
    sync.broadcastToContributors(buildRoomConfigForGuests());
    render();
  } else if (el.dataset.checkCfg) {
    app.setup.config[el.dataset.checkCfg] = Boolean(el.checked);
    persistHostSession();
    sync.broadcastToContributors(buildRoomConfigForGuests());
    render();
  } else if (el.dataset.roundPts !== undefined) {
    const idx = Number(el.dataset.roundPts);
    const pts = Math.max(1, Math.min(10, Number(el.value) || 1));
    if (app.setup.config.rounds[idx]) {
      app.setup.config.rounds[idx].points = pts;
      persistHostSession();
    }
  }
});

// --- PWA Service Worker & Install Prompt ---
function registerPwa() {
  navigator.storage?.persist?.().catch(() => {});

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    app.deferredInstallPrompt = e;
  });

  if (!('serviceWorker' in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  let refreshing = false;

  navigator.serviceWorker
    .register('./sw.js', { scope: './', updateViaCache: 'none' })
    .then((reg) => {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
      window.addEventListener('online', () => reg.update().catch(() => {}));
    })
    .catch(() => {});

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || refreshing) return;
    refreshing = true;
    const isActiveTurn = Boolean(app.engine && app.engine.snapshot().phase === 'turn_active');
    if (isActiveTurn) {
      app.pendingUpdateReload = true;
    } else {
      window.location.reload();
    }
  });
}

// --- Bootstrap ---
async function boot() {
  historySync.init();
  registerPwa();
  try {
    const resp = await fetch('./data/names.json');
    if (resp.ok) {
      const json = await resp.json();
      app.dbEntries = Array.isArray(json.entries) ? json.entries : [];
    }
  } catch {
    app.dbEntries = [];
  }

  const joinCode = getJoinCodeFromUrl();
  if (joinCode) {
    app.view = 'guest';
    app.contribDraft = makeFreshContribDraft();
    sync.joinAsGuest(joinCode);
  }
  render();
}

boot();
