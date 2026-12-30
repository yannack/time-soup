/**
 * Time Soup — PeerJS WebRTC Setup Sync Manager
 * Zero-backend QR code room joining for multi-phone name contributions during Setup.
 */

const METERED_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:global.relay.metered.ca:80' },
  {
    urls: [
      'turn:global.relay.metered.ca:80',
      'turn:global.relay.metered.ca:443',
      'turn:global.relay.metered.ca:443?transport=tcp',
      'turns:global.relay.metered.ca:443?transport=tcp'
    ],
    username: 'c96a333c4802cdcb08bd3bae',
    credential: 'eqwBVhVN4iNG9rlw'
  }
];

function randomRoomCode() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 5; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return `ts-${out}`;
}

export function renderQrSvg(text, { margin = 2 } = {}) {
  const qrFactory = globalThis.qrcode;
  if (typeof qrFactory !== 'function') {
    return `<div class="qr-fallback">${text}</div>`;
  }
  const qr = qrFactory(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 6, margin, scalable: true });
}

export function getJoinUrl(roomId) {
  const loc = globalThis.location;
  const base = `${loc.origin}${loc.pathname}`;
  return `${base}?join=${encodeURIComponent(roomId)}`;
}

export function getJoinCodeFromUrl() {
  try {
    const params = new URLSearchParams(globalThis.location.search);
    return params.get('join') || null;
  } catch {
    return null;
  }
}

export function createSyncManager({ onStatus, onHostMessage, onGuestMessage }) {
  let peer = null;
  let roomId = null;
  let isHost = false;

  const guestConns = new Map();
  let hostConn = null;
  let guestTargetRoom = null;
  let reconnectTimer = null;
  let destroyed = false;

  function emitStatus(status, detail = '') {
    if (onStatus) onStatus({ status, detail, roomId, isHost });
  }

  function startHost(existingRoomId = null) {
    cleanup();
    destroyed = false;
    isHost = true;
    roomId = existingRoomId || randomRoomCode();

    const PeerCtor = globalThis.Peer;
    if (typeof PeerCtor !== 'function') {
      emitStatus('offline', 'PeerJS unavailable');
      return roomId;
    }

    emitStatus('connecting');
    try {
      peer = new PeerCtor(roomId, {
        debug: 0,
        config: { iceServers: METERED_ICE_SERVERS }
      });

      peer.on('open', (id) => {
        roomId = id;
        emitStatus('ready');
      });

      peer.on('connection', (conn) => {
        handleIncomingGuest(conn);
      });

      peer.on('disconnected', () => {
        if (!destroyed && peer && !peer.destroyed) {
          emitStatus('reconnecting');
          try {
            peer.reconnect();
          } catch {
            // Ignore reconnect failure
          }
        }
      });

      peer.on('error', (err) => {
        if (err?.type === 'unavailable-id' && !existingRoomId) {
          roomId = randomRoomCode();
          startHost(roomId);
          return;
        }
        emitStatus('error', err?.type || String(err));
      });
    } catch (err) {
      emitStatus('error', String(err));
    }

    return roomId;
  }

  function handleIncomingGuest(conn) {
    const connId = conn.connectionId || `c-${Date.now()}-${Math.random()}`;
    guestConns.set(connId, conn);

    conn.on('open', () => {
      if (onHostMessage) onHostMessage({ type: '__GUEST_OPEN__', connId });
    });

    conn.on('data', (msg) => {
      if (msg && typeof msg === 'object' && onHostMessage) {
        onHostMessage({ ...msg, connId });
      }
    });

    conn.on('close', () => {
      guestConns.delete(connId);
      emitStatus('ready');
    });

    conn.on('error', () => {
      guestConns.delete(connId);
    });
  }

  function sendToGuest(connId, payload) {
    const conn = guestConns.get(connId);
    if (conn && conn.open) {
      try {
        conn.send(payload);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  function broadcastToContributors(payload) {
    for (const conn of guestConns.values()) {
      if (conn && conn.open) {
        try {
          conn.send(payload);
        } catch {
          // Ignore
        }
      }
    }
  }

  function joinAsGuest(targetRoomId) {
    cleanup();
    destroyed = false;
    isHost = false;
    guestTargetRoom = String(targetRoomId || '').trim();
    roomId = guestTargetRoom;

    const PeerCtor = globalThis.Peer;
    if (typeof PeerCtor !== 'function') {
      emitStatus('offline', 'PeerJS unavailable');
      return;
    }

    emitStatus('connecting');
    try {
      peer = new PeerCtor(undefined, {
        debug: 0,
        config: { iceServers: METERED_ICE_SERVERS }
      });

      peer.on('open', () => connectToHost());
      peer.on('disconnected', () => {
        if (!destroyed) scheduleReconnect();
      });
      peer.on('error', (err) => {
        emitStatus('error', err?.type || String(err));
        if (!destroyed) scheduleReconnect();
      });
    } catch (err) {
      emitStatus('error', String(err));
    }
  }

  function connectToHost() {
    if (!peer || peer.destroyed || !guestTargetRoom) return;
    try {
      hostConn = peer.connect(guestTargetRoom, { reliable: true });
      hostConn.on('open', () => {
        clearTimeout(reconnectTimer);
        emitStatus('connected');
        if (onGuestMessage) onGuestMessage({ type: '__HOST_OPEN__' });
      });
      hostConn.on('data', (msg) => {
        if (msg && typeof msg === 'object' && onGuestMessage) {
          onGuestMessage(msg);
        }
      });
      hostConn.on('close', () => {
        emitStatus('reconnecting');
        if (!destroyed) scheduleReconnect();
      });
      hostConn.on('error', () => {
        emitStatus('reconnecting');
        if (!destroyed) scheduleReconnect();
      });
    } catch {
      scheduleReconnect();
    }
  }

  function scheduleReconnect() {
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      if (destroyed || isHost || !guestTargetRoom) return;
      if (peer && !peer.destroyed) {
        if (peer.disconnected) {
          try {
            peer.reconnect();
          } catch {
            // Fall through
          }
        }
        connectToHost();
      } else {
        joinAsGuest(guestTargetRoom);
      }
    }, 2200);
  }

  function sendToHost(payload) {
    if (!hostConn || !hostConn.open) return false;
    try {
      hostConn.send(payload);
      return true;
    } catch {
      return false;
    }
  }

  function cleanup() {
    destroyed = true;
    clearTimeout(reconnectTimer);
    guestConns.clear();
    hostConn = null;
    if (peer) {
      try {
        peer.destroy();
      } catch {
        // Ignore
      }
      peer = null;
    }
  }

  return {
    startHost,
    joinAsGuest,
    sendToGuest,
    broadcastToContributors,
    sendToHost,
    getRoomId: () => roomId,
    isHost: () => isHost,
    cleanup
  };
}
