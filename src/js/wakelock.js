/**
 * Screen WakeLock controller so phones don't dim mid-turn or while displaying the QR code.
 */

export function createWakeLockController() {
  let sentinel = null;
  let wanted = false;

  async function acquire() {
    wanted = true;
    if (!globalThis.navigator?.wakeLock) return;
    if (sentinel && !sentinel.released) return;
    try {
      sentinel = await globalThis.navigator.wakeLock.request('screen');
      sentinel.addEventListener('release', () => {
        sentinel = null;
      });
    } catch {
      // Ignore WakeLock permission/battery errors
    }
  }

  async function release() {
    wanted = false;
    if (sentinel) {
      try {
        await sentinel.release();
      } catch {
        // Ignore
      }
      sentinel = null;
    }
  }

  if (globalThis.document) {
    globalThis.document.addEventListener('visibilitychange', () => {
      if (globalThis.document.visibilityState === 'visible' && wanted) {
        acquire();
      }
    });
  }

  return { acquire, release };
}
