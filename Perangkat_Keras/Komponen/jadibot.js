import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import pino from 'pino'
import {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  DisconnectReason
} from '#rafibaileys'
import { makeWASocket } from './simple.js'

const SESSIONS_DIR = './Cache/Jadibot'
const RECONNECT_DELAY = 4000
const PAIRING_DELAY = 1800
const PAIRING_RETRIES = 30

global.jadibotConns ||= new Map()
global.jadibotStates ||= new Map()

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function normalizeNumber(raw) {
  let number = String(raw || '').replace(/\D/g, '')
  if (number.startsWith('0')) number = `62${number.slice(1)}`
  return number
}

function isSocketOpen(sock) {
  // #rafibaileys exposes a WebSocketClient wrapper:
  // its public state is `isOpen`, not `readyState`.
  return sock?.ws?.isOpen === true || sock?.ws?.readyState === 1
}

function setSocketTemplates(sock) {
  sock.welcome = "_*Selamat Datang @user Di GROUP @subject*_\n*SEBELUM MEMULAI OBROLAN SILAHKAN INTRO DULU DI BAWAH*\n\nƙαɾƚυ іᥒ𝗍r᥆\n 𝐰𝐞𝐥𝐜𝐨𝐦𝐞 𝐭𝐨\n\nଓ 𝐧𝐚𝐦𝐚:\nଓ 𝐚𝐬𝐤σт:\nଓ 𝐠𝐞𝐧𝐝𝐞r:\nଓ 𝐤𝐞𝐥𝐚𝐬:\nଓ 𝐮𝐦𝐮𝐫:\n\n\nѕємσgα вєтαн' уαଓ\n\n> Semoga Betah"
  sock.bye = "*😢 Selamat Tinggal, Kak @user 👋*\n\n_Terima kasih sudah menjadi bagian dari grup ini. Semoga kita bisa bertemu lagi di lain kesempatan. Hati-hati di perjalanan ya~ 💐_"
  sock.spromote = '@user Sekarang jadi admin!'
  sock.sdemote = '@user Sekarang bukan lagi admin!'
  sock.sDesc = 'Deskripsi telah diubah menjadi \n@desc'
  sock.sSubject = 'Judul grup telah diubah menjadi \n@subject'
  sock.sIcon = 'Icon grup telah diubah!'
  sock.sRevoke = 'Link group telah diubah ke \n@revoke'
  sock.sAnnounceOn = 'Group telah di tutup!\nsekarang hanya admin yang dapat mengirim pesan.'
  sock.sAnnounceOff = 'Group telah di buka!\nsekarang semua peserta dapat mengirim pesan.'
  sock.sRestrictOn = 'Edit Info Grup di ubah ke hanya admin!'
  sock.sRestrictOff = 'Edit Info Grup di ubah ke semua peserta!'
}

async function notify(mainConn, chat, text) {
  if (!mainConn || !chat || !text) return
  try {
    await mainConn.sendMessage(chat, { text })
  } catch (error) {
    console.warn('[JADIBOT] Gagal mengirim notifikasi:', error?.message || error)
  }
}

async function buildSubConn(sessionPath) {
  mkdirSync(sessionPath, { recursive: true })
  const { state, saveCreds } = await useMultiFileAuthState(sessionPath)
  const { version } = await fetchLatestBaileysVersion()
  const chipset = await import('../Chipset.js')

  const sock = makeWASocket({
    version,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['Mac OS', 'safari', '5.1.10'],
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(
        state.keys,
        pino({ level: 'silent' }).child({ level: 'silent' })
      )
    },
    generateHighQualityLinkPreview: true,
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 60000,
    syncFullHistory: false,
    shouldSyncHistoryMessage: () => false,
    markOnlineOnConnect: true,
    keepAliveIntervalMs: 30000,
    retryRequestDelayMs: 250,
    maxMsgRetryCount: 5,
    shouldIgnoreJid: () => false,
    getMessage: async key => {
      const cached = sock.loadMessage?.(key.id, key.remoteJid)
      return cached?.message || undefined
    }
  })

  sock.authState = state
  sock.saveCreds = saveCreds
  setSocketTemplates(sock)

  sock.ev.on('creds.update', saveCreds)

  // Gunakan handler utama yang sama; jangan menyalin alur command jadibot.
  sock.handler = chipset.handler.bind(sock)
  sock.participantsUpdate = chipset.participantsUpdate.bind(sock)
  sock.groupsUpdate = chipset.groupsUpdate.bind(sock)
  sock.onDelete = chipset.deleteUpdate.bind(sock)

  sock.ev.on('messages.upsert', sock.handler)
  sock.ev.on('group-participants.update', sock.participantsUpdate)
  sock.ev.on('groups.update', sock.groupsUpdate)
  sock.ev.on('message.delete', sock.onDelete)

  sock.ev.on('call', async calls => {
    for (const call of calls || []) {
      if (call.status === 'ringing') {
        try { await sock.rejectCall(call.id) } catch (error) {
          console.warn('[JADIBOT] Gagal menolak panggilan:', error?.message || error)
        }
      }
    }
  })

  return sock
}

async function requestPairing(sock, number, state, mainConn, notifyChat) {
  if (state.pairingStarted || sock.authState?.creds?.registered) return
  state.pairingStarted = true

  await sleep(PAIRING_DELAY)

  for (let attempt = 1; attempt <= PAIRING_RETRIES; attempt++) {
    if (state.stopped || state.socket !== sock || sock.authState?.creds?.registered) return

    if (!isSocketOpen(sock)) {
      console.log(`[JADIBOT] ${number}: WebSocket belum OPEN, menunggu pairing (${attempt}/${PAIRING_RETRIES})`)
      await sleep(1500)
      continue
    }

    try {
      let code = await sock.requestPairingCode(number, 'RAFIBAIL')
      code = code?.match(/.{1,4}/g)?.join('-') || code
      console.log(`[JADIBOT] Pairing ${number}: ${code}`)
      await notify(mainConn, notifyChat,
        `🔑 *KODE PAIRING JADIBOT*\n\nNomor: *${number}*\n\nKode:\n*${code}*\n\nBuka WhatsApp > Perangkat Tertaut > Tautkan dengan nomor telepon, lalu masukkan kode di atas.`)
      state.pairingDelivered = true
      return
    } catch (error) {
      console.error(`[JADIBOT] Pairing ${number} percobaan ${attempt} gagal:`, error?.message || error)
      if (/connection closed|socket|timed? ?out/i.test(String(error?.message || error))) {
        await sleep(1800)
        continue
      }
      break
    }
  }

  state.pairingStarted = false
  await notify(mainConn, notifyChat,
    `⚠️ Pairing untuk *${number}* belum berhasil dibuat karena koneksi belum stabil. Jadibot akan mencoba kembali otomatis.`
  )
}

async function connectSubBot({ number, sessionPath, mainConn, notifyChat = null, state }) {
  if (state.stopped) return null

  const previous = state.socket
  if (previous) {
    try { previous.ev.removeAllListeners() } catch {}
    try { previous.ws?.close() } catch {}
  }

  const sock = await buildSubConn(sessionPath)
  if (state.stopped) {
    try { sock.ws?.close() } catch {}
    return null
  }

  state.socket = sock
  state.pairingStarted = false
  global.jadibotConns.set(number, sock)

  sock.ev.on('connection.update', async update => {
    const { connection, lastDisconnect } = update || {}

    if (connection === 'connecting') {
      console.log(`[JADIBOT] ${number} menghubungkan socket...`)
      if (!sock.authState.creds.registered && state.needsPairing && !state.pairingDelivered) {
        requestPairing(sock, number, state, mainConn, notifyChat).catch(error =>
          console.error(`[JADIBOT] Pairing worker ${number}:`, error)
        )
      }
    }

    if (connection === 'open') {
      if (sock.user?.id) sock.user.jid = sock.decodeJid(sock.user.id)
      console.log(`[JADIBOT] ${number} berhasil terhubung sebagai ${sock.user?.jid || sock.user?.id || 'unknown'}`)
      state.needsPairing = false
      state.pairingStarted = false
      state.reconnectAttempt = 0
      await notify(mainConn, notifyChat,
        `✅ *JADIBOT BERHASIL TERHUBUNG!*\n\nNomor *${number}* sekarang aktif sebagai sub-bot 🎉`
      )
    }

    if (connection === 'close') {
      if (state.stopped || state.socket !== sock) return

      const statusCode = lastDisconnect?.error?.output?.statusCode
      const reason = lastDisconnect?.error?.message || 'unknown'
      console.warn(`[JADIBOT] ${number} terputus. Status: ${statusCode || 'unknown'}; alasan: ${reason}`)

      if (global.jadibotConns.get(number) === sock) global.jadibotConns.delete(number)
      // Jika pairing code sudah dikirim tetapi belum ditautkan, minta kode baru
      // setelah socket pengganti siap.
      if (!sock.authState?.creds?.registered) {
        state.pairingDelivered = false
        state.pairingStarted = false
      }

      if (statusCode === DisconnectReason.loggedOut) {
        state.stopped = true
        global.jadibotStates.delete(number)
        rmSync(sessionPath, { recursive: true, force: true })
        await notify(mainConn, notifyChat,
          `🔌 Sub-bot *${number}* logout dari WhatsApp. Sesi dihapus; jalankan .jadibot lagi untuk menautkan ulang.`
        )
        return
      }

      // Pairing gagal sementara bukan alasan menghapus creds/session.
      state.reconnectAttempt = (state.reconnectAttempt || 0) + 1
      clearTimeout(state.reconnectTimer)
      const wait = Math.min(RECONNECT_DELAY * state.reconnectAttempt, 20000)
      state.reconnectTimer = setTimeout(async () => {
        if (state.stopped || state.socket !== sock) return
        try {
          await connectSubBot({
            number, sessionPath, mainConn,
            notifyChat: state.needsPairing && !state.pairingDelivered ? notifyChat : null,
            state
          })
        } catch (error) {
          console.error(`[JADIBOT] Reconnect ${number} gagal:`, error)
        }
      }, wait)
    }
  })

  return sock
}

export async function startSubBot(m, mainConn, rawNumber) {
  const number = normalizeNumber(rawNumber)
  if (!number || number.length < 7 || number.length > 15) {
    return m.reply('❌ *Format nomor salah!*\n\nContoh:\n*.jadibot 628123456789*')
  }
  if (global.jadibotStates.has(number) || global.jadibotConns.has(number)) {
    return m.reply(`⚠️ Nomor *${number}* sudah terdaftar sebagai sub-bot atau sedang menghubungkan.`)
  }

  await global.loadDatabase?.()
  mkdirSync(SESSIONS_DIR, { recursive: true })
  const sessionPath = join(SESSIONS_DIR, number)
  const state = {
    socket: null,
    stopped: false,
    needsPairing: true,
    pairingStarted: false,
    pairingDelivered: false,
    reconnectAttempt: 0,
    reconnectTimer: null
  }
  global.jadibotStates.set(number, state)

  await m.reply(
    `⏳ *Membuat sesi jadibot...*\n\nNomor: *${number}*\n\nKode pairing akan dikirim setelah koneksi WhatsApp siap.`
  )

  try {
    await connectSubBot({ number, sessionPath, mainConn, notifyChat: m.chat, state })
  } catch (error) {
    state.stopped = true
    global.jadibotStates.delete(number)
    global.jadibotConns.delete(number)
    console.error(`[JADIBOT] Start ${number} gagal:`, error)
    return m.reply(`❌ Gagal membuat sesi jadibot.\n\nError: ${error?.message || error}`)
  }
}

export async function stopSubBot(rawNumber) {
  const number = normalizeNumber(rawNumber)
  const state = global.jadibotStates.get(number)
  const sock = state?.socket || global.jadibotConns.get(number)
  if (!sock && !state) return false

  if (state) {
    state.stopped = true
    clearTimeout(state.reconnectTimer)
    global.jadibotStates.delete(number)
  }

  if (sock) {
    try { sock.ev.removeAllListeners() } catch {}
    try { sock.ws?.close() } catch {}
    try { sock.end?.(new Error('Sub-bot dihentikan oleh owner')) } catch {}
  }
  global.jadibotConns.delete(number)
  rmSync(join(SESSIONS_DIR, number), { recursive: true, force: true })
  console.log(`[JADIBOT] ${number} dihentikan dan sesi dihapus.`)
  return true
}

export async function restoreSubBots(mainConn) {
  if (!existsSync(SESSIONS_DIR)) return
  const folders = readdirSync(SESSIONS_DIR, { withFileTypes: true }).filter(item => item.isDirectory())
  if (!folders.length) {
    console.log('[JADIBOT] Tidak ada session untuk direstore.')
    return
  }

  console.log(`[JADIBOT] Memulihkan ${folders.length} sesi sub-bot...`)
  for (const folder of folders) {
    const number = normalizeNumber(folder.name)
    const sessionPath = join(SESSIONS_DIR, folder.name)
    if (!existsSync(join(sessionPath, 'creds.json'))) {
      console.warn(`[JADIBOT] Session ${number} dilewati karena creds.json tidak ditemukan.`)
      continue
    }
    if (global.jadibotStates.has(number)) continue

    const state = {
      socket: null,
      stopped: false,
      needsPairing: false,
      pairingStarted: false,
      pairingDelivered: true,
      reconnectAttempt: 0,
      reconnectTimer: null
    }
    global.jadibotStates.set(number, state)
    try {
      await connectSubBot({ number, sessionPath, mainConn, notifyChat: null, state })
      console.log(`[JADIBOT] Restore ${number} dimulai.`)
    } catch (error) {
      console.error(`[JADIBOT] Restore ${number} gagal:`, error)
      global.jadibotStates.delete(number)
    }
    await sleep(1200)
  }
}

export function getSubBot(rawNumber) {
  return global.jadibotConns.get(normalizeNumber(rawNumber))
}

export function hasSubBot(rawNumber) {
  return global.jadibotStates.has(normalizeNumber(rawNumber)) || global.jadibotConns.has(normalizeNumber(rawNumber))
}

export function getSubBots() {
  return Array.from(global.jadibotConns.entries())
}

export function getSubBotCount() {
  return global.jadibotStates.size || global.jadibotConns.size
}
