import yts from "yt-search";
import { getGroupSession } from "../Perangkat_Keras/Komponen/group-music/manager.js";
import {
  inspectGroupCallTransport,
  getGroupCallDiagnostics,
  getGroupCallRuntimeSnapshot,
  startGroupAudio,
  waitForGroupAudioEnd,
  waitForGroupCallProgress,
  skipGroupAudio,
  leaveGroupAudio
} from "../Perangkat_Keras/Komponen/group-music/call-engine.js";
import { downloadAudioSource } from "../Perangkat_Keras/Komponen/group-music/audio-source.js";

const REST_ENDPOINT = "https://api-cloud.my.id/downloader/play";

async function resolveTrack(query) {
  const input = String(query || "").trim();
  if (!input) throw new Error("Masukkan judul lagu atau link YouTube.");

  let videoUrl = input;
  let fallbackTitle = input;
  if (!/youtube\.com|youtu\.be/i.test(input)) {
    const search = await yts(input);
    const video = search?.videos?.[0];
    if (!video?.url) throw new Error("Lagu tidak ditemukan di YouTube.");
    videoUrl = video.url;
    fallbackTitle = video.title || input;
  }

  const endpoint = new URL(REST_ENDPOINT);
  endpoint.searchParams.set("query", videoUrl);
  const response = await fetch(endpoint, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(30_000)
  });
  if (!response.ok) throw new Error(`REST API musik gagal (HTTP ${response.status}).`);

  const payload = await response.json();
  const result = payload?.result;
  if (!result?.download) throw new Error("REST API tidak mengembalikan URL audio.");

  return {
    title: String(result.title || fallbackTitle).slice(0, 180),
    sourceUrl: videoUrl,
    audioUrl: result.download
  };
}

async function runPlayback(conn, session) {
  if (session.playbackPromise) return session.playbackPromise;

  session.stopRequested = false;
  session.lastError = null;
  session.playbackPromise = (async () => {
    while (!session.stopRequested && session.queue.size > 0) {
      // Ambil satu batch agar semua lagu yang sudah antre diputar dalam SATU
      // Group Call, bukan membuat panggilan baru untuk setiap lagu.
      const batch = [];
      while (session.queue.size > 0) {
        const item = session.queue.shift();
        if (item) batch.push(item);
      }
      if (!batch.length) break;

      const downloadedFiles = [];
      let activeTrack = batch[0];
      try {
        session.state = 'initializing-voip';
        const voip = await (await import('../Perangkat_Keras/Komponen/group-music/call-engine.js'))
          .initializeGroupVoip(conn);
        if (typeof voip.callGroup !== 'function') {
          throw new Error('API voip.callGroup() tidak tersedia pada socket utama.');
        }

        const playlist = [];
        for (let i = 0; i < batch.length; i++) {
          if (session.stopRequested) throw new Error('Pemutaran dibatalkan.');
          activeTrack = batch[i];
          session.queue.setCurrent(activeTrack);
          session.state = 'downloading';
          const downloaded = await downloadAudioSource(activeTrack.audioUrl);
          downloadedFiles.push(downloaded);
          if (i > 0) playlist.push(downloaded.filePath);
        }

        if (session.stopRequested) throw new Error('Pemutaran dibatalkan.');
        session.state = 'starting-group-call';
        const { call } = await startGroupAudio(
          conn,
          session.groupJid,
          downloadedFiles[0].filePath,
          {
            playlist,
            durationMs: 30 * 60_000,
            endWhenQueueEmpty: true,
            idleGraceMs: 5000
          }
        );
        session.activeCall = call;
        session.state = 'waiting-call-response';
        call.on?.('ringing', () => {
          session.state = 'ringing';
          console.info('[GROUPMUSIC] Group Call ringing:', call.callId);
        });
        call.on?.('connected', () => {
          session.state = 'playing';
          console.info('[GROUPMUSIC] Group Call connected:', call.callId);
        });
        call.on?.('error', error => {
          session.lastError = error?.message || String(error);
          console.error('[GROUPMUSIC] ActiveCall error:', error);
        });
        await waitForGroupCallProgress(call);
        call.on?.('track', track => {
          session.state = 'playing';
          if (track && typeof track === 'object' && track.title) {
            session.queue.setCurrent({ ...activeTrack, title: track.title });
          }
        });
        call.on?.('ended', reason => {
          if (!session.stopRequested && reason) session.lastCallEnd = String(reason);
        });
        if (call.state === 'active' || call.state === 'connected') session.state = 'playing';
        await waitForGroupAudioEnd(call);
        session.queue.setCurrent(null);
      } catch (error) {
        session.lastError = error?.message || String(error);
        session.state = 'error';
        // Tutup sesi yang sempat dibuat tetapi tidak menerima respons signaling.
        // Ini mencegah ActiveCall yatim tertinggal di socket utama setelah timeout.
        if (session.activeCall && !session.activeCall._ended) {
          try { session.activeCall.end?.(); } catch (endError) {
            console.error('[GROUP MUSIC] Gagal membersihkan sesi VoIP:', endError?.message || endError);
          }
        }
        // Pulihkan semua lagu batch di depan antrean, dalam urutan aslinya.
        for (let i = batch.length - 1; i >= 0; i--) session.queue.restoreFront(batch[i]);
        break;
      } finally {
        session.activeCall = null;
        session.queue.setCurrent(null);
        for (const downloaded of downloadedFiles) {
          if (downloaded?.cleanup) await downloaded.cleanup().catch(() => {});
        }
      }
    }
  })().finally(() => {
    session.activeCall = null;
    session.abortController = null;
    session.playbackPromise = null;
    session.queue.setCurrent(null);
    if (session.stopRequested) session.state = 'idle';
    else if (session.state !== 'error') session.state = 'idle';
  });

  session.playbackPromise.catch(error => {
    session.lastError = error?.message || String(error);
    session.state = 'error';
  });
  return session.playbackPromise;
}

const handler = async (m, { conn, text = "", usedPrefix = ".", command = "gmusic" }) => {
  if (!m.isGroup || !String(m.chat || "").endsWith("@g.us")) {
    return m.reply("Fitur Group Music hanya dapat digunakan di dalam grup WhatsApp.");
  }

  const [subcommand = "status", ...rest] = String(text).trim().split(/\s+/);
  const session = getGroupSession(m.chat);
  const transport = inspectGroupCallTransport(conn);
  const argText = rest.join(" ").trim();

  if (/^(debug|diagnostic|diagnostik)$/i.test(subcommand)) {
    const lines = getGroupCallDiagnostics(conn, 40);
    const call = session.activeCall;
    const runtime = getGroupCallRuntimeSnapshot(conn);
    const socket = runtime.socket || {};
    const lastCall = runtime.lastCall || {};
    const disconnect = runtime.lastDisconnect || {};
    const disconnectError = disconnect.error || {};
    const header = `*RAFI BOT GROUP MUSIC — DEBUG*\n\n` +
      `Status: ${session.state}\n` +
      `Adapter: ${transport.available ? 'siap' : 'belum siap'}\n` +
      `Socket: ${socket.status || 'unknown'} (readyState=${socket.readyState ?? '-'})\n` +
      `Call ID aktif: ${call?.callId || '-'}\n` +
      `Call state aktif: ${call?.state ?? '-'}\n` +
      `Panggilan terakhir: ${lastCall.callId || '-'} / state=${lastCall.state ?? '-'} / event=${lastCall.lastEvent || '-'}\n` +
      `Disconnect: ${disconnect.at || '-'}\n` +
      `Disconnect error: ${disconnectError.message || '-'} (code=${disconnectError.statusCode ?? '-'})\n` +
      `Error Group Music: ${session.lastError || '-'}\n` +
      `Timeout: ${25} detik\n\n`;
    const body = lines.length
      ? lines.map((entry, index) => `${index + 1}. [${entry.at}] ${entry.message}`).join('\n')
      : 'Belum ada catatan VoIP. Jalankan .gmusic play terlebih dahulu, lalu .gmusic debug.';
    return m.reply((header + body).slice(0, 8500));
  }

  if (/^(status|info)$/i.test(subcommand)) {
    const queue = session.queue.list();
    return m.reply(
      `*RAFIBOT GROUP MUSIC*\n\n` +
      `Status: ${session.state}\n` +
      `Group Call adapter: ${transport.available ? "siap" : transport.initializing ? "sedang diinisialisasi" : "belum diinisialisasi"}\n` +
      `Mode: Direct Group Call (voip.callGroup)\n` +
      `Antrean: ${queue.items.length}/30 (menunggu)\n` +
      `Sedang diputar: ${queue.current?.title || "-"}\n` +
      (session.lastError ? `Error terakhir: ${session.lastError}\nLagu gagal dikembalikan ke antrean agar tidak hilang.\n` : "") +
      `\n${transport.message}\n` +
      `Sumber audio: REST API yang sama dengan Perangkat_Lunak/play.js.\n` +
      `Gunakan ${usedPrefix + command} help untuk daftar perintah.`
    );
  }

  if (/^(help|menu)$/i.test(subcommand)) {
    return m.reply(
      `*GROUP MUSIC — PERINTAH*\n\n` +
      `• ${usedPrefix + command} add <judul/link YouTube> — tambah lagu\n` +
      `• ${usedPrefix + command} play <judul> — cari lagu lalu mulai Direct Group Call\n` +
      `• ${usedPrefix + command} play — mulai Direct Group Call dari antrean\n` +
      `• ${usedPrefix + command} call — mulai Group Call langsung dengan callGroup()\n` +
      `• ${usedPrefix + command} queue — lihat antrean\n` +
      `• ${usedPrefix + command} skip — lewati lagu\n` +
      `• ${usedPrefix + command} stop — hentikan pemutaran (jika didukung sesi)\n` +
      `• ${usedPrefix + command} remove <nomor> — hapus antrean\n` +
      `• ${usedPrefix + command} clear — kosongkan antrean berikutnya\n` +
      `• ${usedPrefix + command} status — cek status pemutaran\n` +
      `• ${usedPrefix + command} debug — tampilkan catatan signaling langsung di WhatsApp\n\n` +
      `Group Music membuat Call Link audio. Salah satu anggota perlu membuka link terlebih dahulu; setelah event panggilan diterima, bot bergabung memakai socket utama dan memutar lagu.`
    );
  }

  if (/^(add|request)$/i.test(subcommand)) {
    if (!argText) return m.reply(`Contoh: ${usedPrefix + command} add chase atlantic`);
    await m.reply("Permintaan diterima. Pencarian lagu berjalan di latar belakang agar fitur bot lain tetap merespons...");
    setImmediate(() => {
      resolveTrack(argText).then(track => {
        const item = session.queue.add(track, m.sender);
        return m.reply(
          `Lagu ditambahkan ke antrean.\n` +
          `Judul: ${item.title}\n` +
          `Nomor antrean: ${session.queue.size}\n` +
          `Sumber: REST API play.js\n\n` +
          `Ketik ${usedPrefix + command} play untuk mulai memutar di Group Call.`
        );
      }).catch(error => m.reply(`Gagal menambahkan lagu: ${error.message}`)).catch(console.error);
    });
    return;
  }

  if (/^(play|start)$/i.test(subcommand)) {
    if (session.playbackPromise) return m.reply("Group Music sedang berjalan atau sedang menyiapkan lagu. Gunakan .gmusic add <judul> untuk menambahkan lagu berikutnya.");
    // Mode praktis: .gmusic play <judul> langsung mencari lagu, memasukkannya
    // ke antrean, lalu memulai panggilan grup dan audio tanpa perintah add terpisah.
    if (argText) {
      await m.reply("Permintaan diterima. Lagu sedang dicari di latar belakang; pesan bot lain tetap bisa diproses.");
      setImmediate(() => {
        resolveTrack(argText).then(track => {
          const item = session.queue.add(track, m.sender);
          runPlayback(conn, session).then(() => {
            if (session.state === "error" && session.lastError) {
              return m.reply(`Group Music gagal: ${session.lastError}\nLagu tetap disimpan di antrean. Perbaiki error lalu jalankan ${usedPrefix + command} play lagi.`);
            }
          }).catch(error => console.error("[GROUP MUSIC]", error));
          return m.reply(`Lagu ditemukan: *${item.title}*\nMeminta WhatsApp memulai Direct Group Call. Cek ${usedPrefix + command} status untuk melihat respons sebenarnya.`);
        }).catch(error => m.reply(`Gagal menyiapkan lagu: ${error.message}`)).catch(console.error);
      });
      return;
    }

    if (!session.queue.size) return m.reply(`Antrean kosong. Gunakan ${usedPrefix + command} play <judul lagu>.`);
    runPlayback(conn, session).then(() => {
      if (session.state === "error" && session.lastError) {
        return m.reply(`Group Music gagal: ${session.lastError}\nLagu tidak dihapus dan dikembalikan ke antrean. Jalankan ${usedPrefix + command} status untuk detail.`);
      }
    }).catch(error => console.error("[GROUP MUSIC]", error));
    return m.reply("Menyiapkan audio lalu meminta WhatsApp memulai Direct Group Call. Bot akan memverifikasi respons panggilan sebelum menandai sesi berjalan.");
  }

  if (/^(call|direct)$/i.test(subcommand)) {
    if (session.playbackPromise) return m.reply("Group Music sedang berjalan. Gunakan .gmusic status untuk melihat prosesnya.");
    if (!session.queue.size) return m.reply(`Antrean kosong. Gunakan ${usedPrefix + command} add <judul lagu> terlebih dahulu.`);
    runPlayback(conn, session).catch(error => console.error('[GROUP MUSIC]', error));
    return m.reply('Meminta WhatsApp memulai Direct Group Call menggunakan socket utama.');
  }

  if (/^skip$/i.test(subcommand)) {
    try {
      await skipGroupAudio(session);
      return m.reply("Perintah skip dikirim ke sesi Group Call.");
    } catch (error) {
      return m.reply(error.message);
    }
  }

  if (/^(stop|leave)$/i.test(subcommand)) {
    if (!session.playbackPromise) return m.reply("Tidak ada pemutaran Group Music yang sedang berjalan.");
    try {
      session.stopRequested = true;
      session.abortController?.abort();
      if (session.activeCall) await leaveGroupAudio(session);
      return m.reply("Perintah berhenti dikirim. Antrean berikutnya tidak akan diputar.");
    } catch (error) {
      session.stopRequested = false;
      return m.reply(error.message);
    }
  }

  if (/^queue$/i.test(subcommand)) {
    const { current, items } = session.queue.list();
    if (!current && !items.length) return m.reply("Antrean Group Music masih kosong.");
    const lines = items.map((item, index) => `${index + 1}. ${item.title}`);
    return m.reply(
      `*ANTREAN GROUP MUSIC*\n` +
      (current ? `Sedang diputar: ${current.title}\n` : "Belum ada lagu yang diputar.\n") +
      (lines.length ? `\n${lines.join("\n")}` : "\nTidak ada permintaan berikutnya.")
    );
  }

  if (/^remove$/i.test(subcommand)) {
    const index = Number.parseInt(argText, 10) - 1;
    if (!Number.isInteger(index) || index < 0) return m.reply(`Contoh: ${usedPrefix + command} remove 2`);
    const removed = session.queue.removeAt(index);
    return m.reply(removed ? `Permintaan "${removed.title}" dihapus.` : "Nomor antrean tidak ditemukan.");
  }

  if (/^(clear|empty)$/i.test(subcommand)) {
    const count = session.queue.clearPending();
    if (!session.playbackPromise) session.state = "idle";
    return m.reply(`Antrean berikutnya dikosongkan. ${count} permintaan dihapus. Lagu yang sedang berjalan tidak dihentikan.`);
  }

  return m.reply(`Subperintah tidak dikenal. Gunakan ${usedPrefix + command} help.`);
};

handler.help = ["gmusic"];
handler.tags = ["group"];
handler.command = /^gmusic$/i;
handler.group = true;

export default handler;
