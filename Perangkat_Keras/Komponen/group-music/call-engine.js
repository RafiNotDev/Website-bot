/**
 * Group Call bridge for #rafibaileys.
 *
 * VoIP is initialized lazily against the already-authenticated main socket.
 * It never creates a second WhatsApp connection or auth session. Initialization
 * is intentionally called from the Group Music background task so a native
 * WebRTC/VoIP startup failure cannot block the bot's message handler.
 */
// Pengaturan Group Music ditulis langsung di script (tanpa Environment Variables).
// Ubah GROUPMUSIC_VOIP_DEBUG ke false jika log VoIP sudah tidak diperlukan.
const GROUPMUSIC_VOIP_DEBUG = true;
const GROUPMUSIC_CALL_START_TIMEOUT_MS = 25_000;
const GROUPMUSIC_DIAGNOSTIC_LIMIT = 40;
const voipDiagnostics = new WeakMap();
const voipRuntimeSnapshots = new WeakMap();

function formatDiagnosticValue(value) {
  try {
    if (value instanceof Error) return value.stack || value.message;
    if (Buffer.isBuffer(value) || value instanceof Uint8Array) return `<binary ${value.byteLength} bytes>`;
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return String(text ?? value).slice(0, 1400);
  } catch {
    return String(value).slice(0, 1400);
  }
}

function recordVoipDiagnostic(conn, args) {
  const history = voipDiagnostics.get(conn) || [];
  history.push({ at: new Date().toISOString(), message: args.map(formatDiagnosticValue).join(' ') });
  if (history.length > GROUPMUSIC_DIAGNOSTIC_LIMIT) history.splice(0, history.length - GROUPMUSIC_DIAGNOSTIC_LIMIT);
  voipDiagnostics.set(conn, history);
}

export function getGroupCallDiagnostics(conn, limit = 15) {
  const history = conn && voipDiagnostics.get(conn) || [];
  return history.slice(-Math.max(1, Math.min(Number(limit) || 15, GROUPMUSIC_DIAGNOSTIC_LIMIT)));
}

export function getGroupCallRuntimeSnapshot(conn) {
  return conn && voipRuntimeSnapshots.get(conn) || {
    socket: { status: 'unknown' },
    lastDisconnect: null,
    lastCall: null
  };
}

function getSocketSnapshot(conn) {
  const ws = conn?.ws;
  return {
    status: ws?.isOpen ? 'open' : ws?.isClosed ? 'closed' : ws?.isClosing ? 'closing' : 'not-open',
    readyState: ws?.readyState ?? null,
    isOpen: ws?.isOpen ?? null,
    isClosed: ws?.isClosed ?? null,
    isClosing: ws?.isClosing ?? null
  };
}

function getErrorSnapshot(error) {
  if (!error) return null;
  return {
    name: error.name || null,
    message: error.message || String(error),
    statusCode: error.output?.statusCode ?? error.statusCode ?? null,
    payload: error.output?.payload ?? null,
    data: error.data ?? null,
    stack: error.stack ? String(error.stack).split('\n').slice(0, 5).join('\n') : null
  };
}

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
    mode: available ? 'direct-group-call' : 'yudzxml-voip-not-ready',
    message: available
      ? 'Direct Group Call #rafibaileys siap menggunakan voip.callGroup() pada socket WhatsApp utama.'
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
      debug: GROUPMUSIC_VOIP_DEBUG,
      logger: (...args) => {
        recordVoipDiagnostic(conn, args);
        if (GROUPMUSIC_VOIP_DEBUG) console.info(...args);
      }
    });

    if (typeof client?.callGroup !== 'function' || typeof client?.joinGroupCall !== 'function') {
      try { client?.disconnect?.(); } catch {}
      throw new Error('Mesin VoIP berhasil dimuat tetapi API callGroup/joinGroupCall tidak tersedia.');
    }

    conn.groupVoip = client;
    conn.groupVoipReady = true;
    const initialSnapshot = voipRuntimeSnapshots.get(conn) || {};
    voipRuntimeSnapshots.set(conn, {
      ...initialSnapshot,
      socket: getSocketSnapshot(conn),
      lastDisconnect: initialSnapshot.lastDisconnect || null,
      lastCall: initialSnapshot.lastCall || null
    });
    conn.ev.on('connection.update', update => {
      const previous = voipRuntimeSnapshots.get(conn) || {};
      const socket = getSocketSnapshot(conn);
      const lastDisconnect = update?.connection === 'close'
        ? {
            at: new Date().toISOString(),
            error: getErrorSnapshot(update?.lastDisconnect?.error),
            date: update?.lastDisconnect?.date || null
          }
        : previous.lastDisconnect || null;
      voipRuntimeSnapshots.set(conn, { ...previous, socket, lastDisconnect, lastConnectionUpdate: update?.connection || null });
      recordVoipDiagnostic(conn, ['[GROUPMUSIC SOCKET UPDATE]', {
        connection: update?.connection || null,
        socket,
        lastDisconnect
      }]);
      if (update?.connection === 'close') {
        try { client.disconnect?.(); } catch (error) {
          recordVoipDiagnostic(conn, ['[GROUPMUSIC VOIP DISCONNECT ERROR]', getErrorSnapshot(error)]);
        }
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


/**
 * Buat tautan WhatsApp Call dan tunggu sampai seseorang membuka tautan itu.
 * Bot baru dapat bergabung setelah WhatsApp mengirim event offer untuk room tersebut.
 */
export async function startLinkedGroupAudio(conn, groupJid, audioSource, options = {}) {
  if (!isSocketLike(conn)) throw new Error('Socket WhatsApp utama belum siap untuk Group Call.');
  if (typeof conn.createCallLink !== 'function') {
    throw new Error('Versi #rafibaileys ini tidak menyediakan createCallLink().');
  }
  if (typeof groupJid !== 'string' || !groupJid.endsWith('@g.us')) {
    throw new TypeError('Tujuan Call Link harus berupa JID grup WhatsApp.');
  }
  if (!audioSource) throw new Error('Sumber audio untuk Group Call tidak tersedia.');

  // API createCallLink mengembalikan token (string), bukan URL.
  const token = await conn.createCallLink('audio');
  if (typeof token !== 'string' || !token.trim()) {
    throw new Error('WhatsApp tidak mengembalikan token Call Link yang valid.');
  }
  // Format link resmi yang dicontohkan pada README #rafibaileys.
  const { CALL_AUDIO_PREFIX } = await import('#rafibaileys/lib/Defaults/index.js');
  const link = `${CALL_AUDIO_PREFIX}${token.trim()}`;
  options.onLink?.(link);

  const timeoutMs = Math.max(30_000, Math.min(Number(options.joinTimeoutMs) || 5 * 60_000, 15 * 60_000));
  let voip;
  try {
    voip = await initializeGroupVoip(conn);
  } catch (error) {
    // Jangan sampai link hilang hanya karena adapter VoIP gagal diinisialisasi.
    await conn.sendMessage(groupJid, {
      text: `📞 *RAFI BOT GROUP MUSIC — CALL LINK*\n\nTautan panggilan audio berhasil dibuat:\n${link}\n\nCatatan: adapter VoIP bot gagal disiapkan, jadi bot belum bisa bergabung otomatis.\nError: ${error?.message || error}`
    });
    throw new Error(`Call Link sudah dibagikan, tetapi adapter VoIP gagal: ${error?.message || error}`);
  }

  let cancelPending;
  const pendingCall = new Promise((resolve, reject) => {
    let settled = false;
    let timer;
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      conn.ev.off?.('call', onCall);
      options.signal?.removeEventListener?.('abort', onAbort);
    };
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      error ? reject(error) : resolve(value);
    };
    cancelPending = error => finish(error);
    const onAbort = () => finish(new Error('Menunggu peserta dibatalkan.'));
    const onCall = async calls => {
      for (const invite of Array.isArray(calls) ? calls : [calls]) {
        // Baileys emits the group call offer as an array. Keep compatibility
        // with forks that expose groupJid but omit the isGroup boolean.
        const inviteGroup = invite?.groupJid || (invite?.isGroup ? invite?.from : null);
        const callId = invite?.id || invite?.callId;
        const creatorJid = invite?.from || invite?.callCreatorJid;
        const isGroupInvite = invite?.isGroup === true || Boolean(invite?.groupJid);
        if (invite?.status !== 'offer' || !isGroupInvite || !callId || !creatorJid) continue;
        if (inviteGroup && inviteGroup !== groupJid) continue;
        try {
          const joined = await voip.joinGroupCall({
            callId,
            callCreatorJid: creatorJid,
            groupJid: inviteGroup || groupJid,
            initialPeerJid: invite?.initialPeerJid,
            pnUserJids: invite?.pnUserJids,
            lidUserJids: invite?.lidUserJids,
            deviceJidsCsv: invite?.deviceJidsCsv
          }, {
            audioSource,
            video: false,
            durationMs: options.durationMs || 30 * 60_000,
            endWhenQueueEmpty: true,
            idleGraceMs: 3000
          });
          finish(null, joined);
        } catch (error) {
          finish(error);
        }
        return;
      }
    };
    timer = setTimeout(() => finish(new Error('Belum ada peserta yang bergabung ke Call Link dalam batas waktu yang ditentukan.')), timeoutMs);
    conn.ev.on('call', onCall);
    options.signal?.addEventListener?.('abort', onAbort, { once: true });
    if (options.signal?.aborted) onAbort();
  });

  // Listener dipasang sebelum link dikirim agar offer yang cepat tidak terlewat.
  try {
    await conn.sendMessage(groupJid, {
      text: `📞 *RAFI BOT GROUP MUSIC — CALL LINK*\n\nBuka tautan berikut untuk masuk ke panggilan audio. Setelah panggilan terdeteksi, bot akan mencoba bergabung dan memutar musik.\n\n${link}\n\n_Tautan mengikuti kebijakan WhatsApp._`
    });
  } catch (error) {
    cancelPending?.(error);
    throw new Error(`Call Link dibuat (${link}), tetapi gagal dikirim ke grup: ${error?.message || error}`);
  }

  return { callPromise: pendingCall, voip, link };
}

export async function startGroupAudio(conn, groupJid, audioSource, options = {}) {
  if (typeof groupJid !== 'string' || !groupJid.endsWith('@g.us')) {
    throw new TypeError('Tujuan audio harus berupa JID grup WhatsApp.');
  }
  if (!audioSource) throw new Error('Sumber audio tidak tersedia.');

  const voip = await initializeGroupVoip(conn);
  if (typeof voip.callGroup !== 'function') {
    throw new Error('API voip.callGroup() tidak tersedia pada #rafibaileys.');
  }

  const durationMs = Number.isFinite(options.durationMs)
    ? Math.max(30_000, Math.min(options.durationMs, 30 * 60 * 1000))
    : 30 * 60 * 1000;

  // Direct Group Call: tidak membuat Call Link dan tidak menunggu peserta
  // membuka tautan. callGroup() mengundang anggota berdasarkan groupMetadata.
  const metadata = await conn.groupMetadata(groupJid);
  const participantCount = Array.isArray(metadata?.participants) ? metadata.participants.length : 0;
  if (!participantCount) {
    throw new Error('Metadata grup tidak memiliki daftar peserta; Group Call tidak dikirim.');
  }
  recordVoipDiagnostic(conn, ['[GROUPMUSIC] Memanggil voip.callGroup()', {
    groupJid,
    participantCount,
    audioSource: String(audioSource).split('/').pop(),
    debug: GROUPMUSIC_VOIP_DEBUG
  }]);
  console.info('[GROUPMUSIC] Memanggil voip.callGroup()', {
    groupJid, participantCount, audioSource: String(audioSource).split('/').pop()
  });

  recordVoipDiagnostic(conn, ['[GROUPMUSIC SOCKET BEFORE CALL]', getSocketSnapshot(conn)]);
  if (!conn.ws?.isOpen) {
    throw new Error(`Socket WhatsApp tidak terbuka sebelum Group Call (status=${getSocketSnapshot(conn).status}, readyState=${conn.ws?.readyState ?? 'unknown'}). Periksa connection.update/lastDisconnect.`);
  }

  const call = await voip.callGroup(groupJid, {
    metadata,
    audioSource,
    playlist: Array.isArray(options.playlist) ? options.playlist : [],
    participants: Array.isArray(options.participants) ? options.participants : undefined,
    useVideo: false,
    video: false,
    durationMs,
    endWhenQueueEmpty: options.endWhenQueueEmpty ?? true,
    idleGraceMs: options.idleGraceMs ?? 5000
  });
  recordVoipDiagnostic(conn, ['[GROUPMUSIC] voip.callGroup() returned ActiveCall', {
    groupJid, callId: call?.callId || null, state: call?.state ?? null
  }]);
  console.info('[GROUPMUSIC] voip.callGroup() returned ActiveCall', {
    groupJid, callId: call?.callId || null, state: call?.state ?? null
  });
  for (const eventName of ['ringing', 'connected', 'ended', 'error']) {
    call?.on?.(eventName, detail => {
      const previous = voipRuntimeSnapshots.get(conn) || {};
      const lastCall = {
        ...(previous.lastCall || {}),
        callId: call?.callId || previous.lastCall?.callId || null,
        state: call?.state ?? null,
        ended: call?._ended === true,
        lastEvent: eventName,
        lastEventAt: new Date().toISOString(),
        detail: formatDiagnosticValue(detail)
      };
      voipRuntimeSnapshots.set(conn, { ...previous, socket: getSocketSnapshot(conn), lastCall });
      recordVoipDiagnostic(conn, [`[GROUPMUSIC ACTIVE CALL ${eventName.toUpperCase()}]`, {
        callId: lastCall.callId, state: lastCall.state, ended: lastCall.ended, detail
      }]);
    });
  }

  if (!call || (typeof call.waitForEnd !== 'function' && typeof call.on !== 'function')) {
    throw new Error('voip.callGroup() tidak mengembalikan sesi panggilan yang bisa dipantau.');
  }
  return { call, voip };
}

/**
 * Pastikan startGroupCall benar-benar mendapat respons dari stack VoIP.
 * callGroup() mengembalikan ActiveCall segera setelah WASM menerima perintah,
 * bukan bukti bahwa panggilan sudah berdering/tersambung.
 */
export async function waitForGroupCallProgress(call, timeoutMs = GROUPMUSIC_CALL_START_TIMEOUT_MS) {
  if (!call) throw new Error('Objek ActiveCall tidak tersedia.');

  // CallState.Idle (0) juga merupakan nilai awal constructor ActiveCall.
  // State 0 baru dianggap terminal jika library benar-benar menandai sesi ended.
  const isProgressed = () => [2, 6, 7].includes(Number(call.state));
  const isEnded = () => call._ended === true || Number(call.state) === 13;

  if (isProgressed()) {
    return Number(call.state) === 2 ? 'ringing' : 'connected';
  }
  if (isEnded()) {
    throw new Error(`VoIP mengakhiri panggilan sebelum berdering (state=${call.state}, ended=${call._ended === true}).`);
  }

  return new Promise((resolve, reject) => {
    let timer;
    let settled = false;
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      call.off?.('ringing', onRinging);
      call.off?.('connected', onConnected);
      call.off?.('ended', onEnded);
      call.off?.('error', onError);
    };
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      err ? reject(err) : resolve(value);
    };
    const onRinging = () => finish(null, 'ringing');
    const onConnected = () => finish(null, 'connected');
    const onEnded = reason => finish(new Error(
      `Panggilan benar-benar berakhir sebelum ringing/connected (state=${call.state}, reason=${typeof reason === 'string' ? reason : JSON.stringify(reason) || 'ended'}).`
    ));
    const onError = error => finish(error instanceof Error ? error : new Error(String(error || 'VoIP call error')));

    call.once?.('ringing', onRinging);
    call.once?.('connected', onConnected);
    call.once?.('ended', onEnded);
    call.once?.('error', onError);

    timer = setTimeout(() => {
      finish(new Error(
        `Tidak ada respons ringing/connected dari Group Call dalam ${Math.round(timeoutMs / 1000)} detik (state=${call.state}, ended=${call._ended === true}). State 0 sendiri adalah state awal, bukan bukti panggilan gagal. Periksa log [RTC START GROUP CALL]; debug sudah diaktifkan langsung di call-engine.js.`
      ));
    }, Math.max(1000, Number(timeoutMs) || 25000));

    // Periksa ulang setelah listener terpasang untuk menghindari race event.
    if (isProgressed()) {
      finish(null, Number(call.state) === 2 ? 'ringing' : 'connected');
    } else if (isEnded()) {
      onEnded('ended_before_listener');
    }
  });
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
