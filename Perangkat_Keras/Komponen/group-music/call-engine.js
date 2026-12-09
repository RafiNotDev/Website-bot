/**
 * Group Call bridge for #rafibaileys.
 *
 * VoIP is initialized lazily against the already-authenticated main socket.
 * It never creates a second WhatsApp connection or auth session. Initialization
 * is intentionally called from the Group Music background task so a native
 * WebRTC/VoIP startup failure cannot block the bot's message handler.
 */
const voipClients = new WeakMap();
const voipInitErrors = new WeakMap();

function isSocketLike(conn) {
  return !!conn && typeof conn === 'object' && !!conn.ev && !!conn.ws &&
    typeof conn.groupMetadata === 'function' && typeof conn.sendMessage === 'function';
}

export function inspectGroupCallTransport(conn) {
  const client = conn?.groupVoip;
  const available = typeof client?.callGroup === 'function';
  const error = conn && voipInitErrors.get(conn);
  return {
    available,
    initializing: !!(conn && voipClients.get(conn) instanceof Promise),
    mode: available ? 'yudzxml-voip' : 'yudzxml-voip-not-ready',
    message: available
      ? 'Mesin VoIP #rafibaileys siap menggunakan socket WhatsApp utama.'
      : error
        ? `Inisialisasi VoIP gagal: ${error.message || error}`
        : 'Mesin VoIP akan diinisialisasi pada socket utama saat Group Music dimulai.'
  };
}

export async function initializeGroupVoip(conn) {
  if (!isSocketLike(conn)) {
    throw new Error('Socket WhatsApp utama belum siap untuk Group Call.');
  }

  const existing = voipClients.get(conn);
  if (existing instanceof Promise) return existing;
  if (existing && typeof existing.callGroup === 'function') return existing;

  const initPromise = (async () => {
    const { makeVoipClient } = await import('#rafibaileys/lib/VoIP/index.js');
    if (typeof makeVoipClient !== 'function') {
      throw new Error('Modul VoIP tidak tersedia pada versi GitHub #rafibaileys yang terpasang.');
    }

    const client = await makeVoipClient(conn, {
      debug: process.env.GROUPMUSIC_VOIP_DEBUG === '1'
    });

    if (typeof client?.callGroup !== 'function') {
      try { client?.disconnect?.(); } catch {}
      throw new Error('Mesin VoIP berhasil dimuat tetapi API callGroup tidak tersedia.');
    }

    conn.groupVoip = client;
    conn.groupVoipReady = true;
    conn.ev.on('connection.update', update => {
      if (update?.connection === 'close') {
        try { client.disconnect?.(); } catch {}
        if (conn.groupVoip === client) {
          conn.groupVoip = null;
          conn.groupVoipReady = false;
        }
        voipClients.delete(conn);
      }
    });
    return client;
  })();

  voipClients.set(conn, initPromise);
  try {
    const client = await initPromise;
    voipClients.set(conn, client);
    voipInitErrors.delete(conn);
    return client;
  } catch (error) {
    voipClients.delete(conn);
    voipInitErrors.set(conn, error);
    throw error;
  }
}

export async function startGroupAudio(conn, groupJid, audioSource, options = {}) {
  if (typeof groupJid !== 'string' || !groupJid.endsWith('@g.us')) {
    throw new TypeError('Tujuan audio harus berupa JID grup WhatsApp.');
  }
  if (!audioSource) throw new Error('Sumber audio tidak tersedia.');

  const voip = await initializeGroupVoip(conn);
  const durationMs = Number.isFinite(options.durationMs)
    ? Math.max(30_000, Math.min(options.durationMs, 30 * 60 * 1000))
    : 30 * 60 * 1000;

  const call = await voip.callGroup(groupJid, {
    audioSource,
    video: false,
    durationMs,
    endWhenQueueEmpty: true,
    idleGraceMs: 3000
  });

  if (!call || (typeof call.waitForEnd !== 'function' && typeof call.on !== 'function')) {
    throw new Error('API callGroup tidak mengembalikan sesi panggilan yang bisa dipantau.');
  }
  return { call, voip };
}

export async function waitForGroupAudioEnd(call) {
  if (typeof call?.waitForEnd === 'function') return call.waitForEnd();
  if (typeof call?.once !== 'function' && typeof call?.on !== 'function') {
    throw new Error('Objek Group Call tidak menyediakan waitForEnd/event.');
  }
  return new Promise((resolve, reject) => {
    const done = value => { cleanup(); resolve(value); };
    const fail = error => { cleanup(); reject(error instanceof Error ? error : new Error(String(error || 'Group Call gagal.'))); };
    const cleanup = () => {
      call.off?.('ended', done);
      call.removeListener?.('ended', done);
      call.off?.('error', fail);
      call.removeListener?.('error', fail);
    };
    call.once?.('ended', done);
    call.once?.('error', fail);
    if (typeof call.once !== 'function') {
      call.on('ended', done);
      call.on('error', fail);
    }
  });
}

export async function skipGroupAudio(session) {
  const call = session?.activeCall;
  if (typeof call?.skip === 'function') return call.skip();
  const end = call?.end || call?.hangup || call?.stop;
  if (typeof end === 'function') return end.call(call);
  throw new Error('Tidak ada sesi Group Call aktif yang mendukung skip.');
}

export async function leaveGroupAudio(session) {
  const call = session?.activeCall;
  const end = call?.end || call?.hangup || call?.stop;
  if (typeof end !== 'function') {
    throw new Error('Tidak ada kontrol keluar Group Call yang tersedia pada sesi ini.');
  }
  await end.call(call);
}
