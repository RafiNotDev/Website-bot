import "../Pengaturan.js";
import { smsg } from './Komponen/simple.js'
import { sticker } from './Komponen/sticker.js'
import { format } from 'util'
import { fileURLToPath } from 'url'
import path, { join } from 'path'
import { unwatchFile, watchFile, readFileSync } from 'fs'
import fs from 'fs'
import chalk from 'chalk'
import moment from "moment-timezone";
import fetch from 'node-fetch'
import axios from 'axios'
import sharp from 'sharp'
import yts from 'yt-search'
global.get_axios = axios
global.ytss = yts
global.get_fetch = fetch
/**
 * @type {import('#rafibaileys')}
 */
const { proto, prepareWAMessageMedia } = await import('#rafibaileys')
const isNumber = x => typeof x === 'number' && !isNaN(x)
const delay = ms => isNumber(ms) && new Promise(resolve => setTimeout(resolve, ms))


// Pengganti helper replygambarlink yang sebelumnya hanya tersedia lokal
// di _allfunction.js dan tidak dapat dipanggil langsung dari file ini.
const lidPnCache = new Map()

// Cache metadata grup supaya setiap pesan masuk tidak memicu query ke WhatsApp.
// Satu query per grup pada satu waktu; hasil lama tetap dipakai jika WhatsApp
// sedang membatasi permintaan (429 / rate-overlimit).
const groupMetadataCache = new Map()
const groupMetadataPending = new Map()
const GROUP_METADATA_TTL = 60 * 1000

function isRateLimitError(error) {
    const status = error?.output?.statusCode || error?.statusCode || error?.data || error?.status
    const message = String(error?.message || error || '').toLowerCase()
    return Number(status) === 429 || message.includes('rate-overlimit') || message.includes('too many requests')
}

async function getGroupMetadataCached(conn, groupJid, { force = false } = {}) {
    if (!groupJid || !groupJid.endsWith('@g.us')) return {}

    const now = Date.now()
    const cached = groupMetadataCache.get(groupJid)
    if (!force && cached?.metadata && now - cached.updatedAt < GROUP_METADATA_TTL) {
        return cached.metadata
    }

    // Pakai cache bawaan Baileys sebagai data awal bila tersedia.
    const socketMetadata = conn.chats?.[groupJid]?.metadata
    if (!cached?.metadata && socketMetadata) {
        groupMetadataCache.set(groupJid, { metadata: socketMetadata, updatedAt: now })
        if (!force) return socketMetadata
    }

    if (groupMetadataPending.has(groupJid)) return groupMetadataPending.get(groupJid)

    const request = (async () => {
        try {
            const metadata = await conn.groupMetadata(groupJid)
            if (metadata) groupMetadataCache.set(groupJid, { metadata, updatedAt: Date.now() })
            return metadata || cached?.metadata || socketMetadata || {}
        } catch (error) {
            const fallback = groupMetadataCache.get(groupJid)?.metadata || socketMetadata || {}
            if (isRateLimitError(error)) {
                console.warn(`[GROUP METADATA] Rate limit untuk ${groupJid}; memakai cache.`)
                return fallback
            }
            if (fallback) return fallback
            throw error
        } finally {
            groupMetadataPending.delete(groupJid)
        }
    })()

    groupMetadataPending.set(groupJid, request)
    return request
}

function invalidateGroupMetadata(groupJid) {
    if (groupJid) groupMetadataCache.delete(groupJid)
}

// Terapkan event promote/demote langsung ke semua metadata lokal.
// Jangan menunggu groupMetadata() mengambil ulang data dari server: cache socket
// bisa saja masih berisi role lama tepat setelah event diterima.
function applyParticipantRoleUpdate(conn, groupJid, participantIds = [], action) {
    if (!groupJid || !['promote', 'demote', 'add', 'remove'].includes(action)) return
    const ids = new Set(participantIds.flatMap(item => {
        if (typeof item === 'string') return [item, conn.decodeJid?.(item)].filter(Boolean)
        return [item?.id, item?.jid, item?.lid, item?.phoneNumber].filter(Boolean)
    }))
    const update = metadata => {
        if (!metadata || !Array.isArray(metadata.participants)) return metadata
        metadata.participants = metadata.participants.map(participant => {
            const keys = [participant?.id, participant?.jid, participant?.lid, participant?.phoneNumber]
                .filter(Boolean).flatMap(value => [value, conn.decodeJid?.(value)].filter(Boolean))
            if (!keys.some(key => ids.has(key))) return participant
            if (action === 'promote') return { ...participant, admin: 'admin' }
            if (action === 'demote') return { ...participant, admin: null }
            if (action === 'remove') return null
            return participant
        }).filter(Boolean)
        return metadata
    }
    const socketChat = conn.chats?.[groupJid]
    if (socketChat?.metadata) update(socketChat.metadata)
    const cached = groupMetadataCache.get(groupJid)
    if (cached?.metadata) update(cached.metadata)
    const metadata = socketChat?.metadata || cached?.metadata
    if (metadata) groupMetadataCache.set(groupJid, { metadata, updatedAt: Date.now() })
}

function getPnFromParticipants(identifier, participants = []) {
    if (typeof identifier !== 'string') return identifier
    if (identifier.endsWith('@s.whatsapp.net')) return identifier
    const entry = participants.find(p => p?.id === identifier || p?.jid === identifier)
    const pn = [entry?.phoneNumber, entry?.jid, entry?.id].find(value => typeof value === 'string' && value.endsWith('@s.whatsapp.net'))
    if (typeof pn === 'string' && pn.endsWith('@s.whatsapp.net')) {
        if (entry?.id?.endsWith('@lid')) lidPnCache.set(entry.id, pn)
        return pn
    }
    return lidPnCache.get(identifier) || identifier
}

async function getGroupParticipantsSafe(conn, groupJid) {
    try {
        const metadata = await getGroupMetadataCached(conn, groupJid)
        const participants = metadata?.participants || []
        for (const p of participants) {
            const lid = [p?.lid, p?.id, p?.jid]
                .find(value => typeof value === 'string' && value.endsWith('@lid'))
            const pn = [p?.phoneNumber, p?.jid, p?.id]
                .find(value => typeof value === 'string' && value.endsWith('@s.whatsapp.net'))
            if (lid && pn) {
                lidPnCache.set(lid, pn)
                conn.isLid?.set?.(lid, pn)
            }
        }
        return participants
    } catch {
        return conn.chats?.[groupJid]?.metadata?.participants || []
    }
}

/**
 * Handle messages upsert
 * @param {import('#rafibaileys').BaileysEventMap<unknown>['messages.upsert']} groupsUpdate 
 */

export async function handler(chatUpdate) {
    this.msgqueque = this.msgqueque || []
    if (!chatUpdate || !Array.isArray(chatUpdate.messages) || chatUpdate.messages.length === 0)
        return
    if (chatUpdate.messages.length > 1) {
        for (const message of chatUpdate.messages) {
            await handler.call(this, { ...chatUpdate, messages: [message] })
        }
        return
    }
    if (typeof this.pushMessage === 'function') {
        await this.pushMessage(chatUpdate.messages).catch(console.error)
    }
    // Pilih pesan terakhir yang benar-benar berisi konten; event upsert bisa
    // membawa placeholder/notification tanpa payload pesan yang bisa diproses.
    let m = [...chatUpdate.messages].reverse().find(item =>
        item?.key?.remoteJid && item?.message &&
        !item.message.protocolMessage
    )
    if (!m) return
    if (global.db.data == null)
        await global.loadDatabase()
        
const conn = this;

// Baileys modern menyediakan user.id; serializer biasanya membuat user.jid,
// tetapi tetapkan fallback di handler agar pesan private tidak dibuang saat startup.
if (conn?.user && !conn.user.jid && conn.user.id) {
    conn.user.jid = conn.decodeJid?.(conn.user.id) || conn.user.id
}
if (!conn?.user?.jid && !conn?.user?.id) {
    console.error('[CHIPSET] Koneksi WhatsApp belum siap: identitas akun belum tersedia.');
    return;
}

    try {
// Resolver mention LID -> PN/JID berdasarkan metadata participant grup.
// Gunakan remoteJid dari pesan mentah, karena m.chat belum tersedia sebelum smsg().
const lidToPn = new Map()

function resolveLidFromParticipants(lid, participants = []) {
    if (typeof lid !== 'string' || !lid.endsWith('@lid')) return lid
    const participant = participants.find(p => [p?.id, p?.jid, p?.lid].includes(lid))
    const pn = [participant?.phoneNumber, participant?.jid, participant?.id]
        .find(value => typeof value === 'string' && value.endsWith('@s.whatsapp.net'))
    if (typeof pn === 'string') {
        lidToPn.set(lid, pn)
        lidPnCache.set(lid, pn)
        conn.isLid?.set?.(lid, pn)
        return pn
    }
    return lid
}


async function resolveAllMentions(message, participants = []) {
    const visited = new WeakSet()
    async function walk(obj) {
        if (!obj || typeof obj !== 'object' || visited.has(obj)) return
        visited.add(obj)
        if (Array.isArray(obj.contextInfo?.mentionedJid)) {
            obj.contextInfo.mentionedJid = obj.contextInfo.mentionedJid.map(jid =>
                resolveLidFromParticipants(jid, participants)
            )
        }
        const quotedParticipant = obj.contextInfo?.participant
        if (typeof quotedParticipant === 'string' && quotedParticipant.endsWith('@lid')) {
            await conn.getJidAsync?.(quotedParticipant)
        }
        for (const participant of participants) {
            const lid = [participant?.lid, participant?.id, participant?.jid]
                .find(value => typeof value === 'string' && value.endsWith('@lid'))
            const pn = [participant?.phoneNumber, participant?.jid, participant?.id]
                .find(value => typeof value === 'string' && value.endsWith('@s.whatsapp.net'))
            if (lid && pn) {
                lidPnCache.set(lid, pn)
                conn.isLid?.set?.(lid, pn)
            }
        }
        for (const value of Object.values(obj)) await walk(value)
    }
    await walk(message)
}


const rawChatId = m.key?.remoteJid || m.chat
let rawSenderForMigration = m.key?.fromMe
    ? (conn.user?.jid || conn.user?.id)
    : (m.key?.participant || m.participant || rawChatId)
let groupParticipants = []
try {
    if (typeof rawChatId === 'string' && rawChatId.endsWith('@g.us') && typeof this.groupMetadata === 'function') {
        const metadata = await getGroupMetadataCached(this, rawChatId)
        groupParticipants = metadata?.participants || []
        if (metadata) {
            if (!conn.chats[rawChatId]) conn.chats[rawChatId] = { id: rawChatId }
            conn.chats[rawChatId].metadata = metadata
            conn.chats[rawChatId].subject = metadata.subject || conn.chats[rawChatId].subject || ''
        }
    }
} catch (e) {
    console.error('[CHIPSET GROUP METADATA]', e)
}
try {
    await resolveAllMentions(m.message, groupParticipants)
} catch (e) {
    console.error('[RESOLVE MENTIONS]', e)
}

// Resolusi async dilakukan sebelum serializer membaca m.sender. m.chat
// sengaja tetap memakai remoteJid asli agar balasan dikirim ke percakapan tepat.
try {
    if (typeof rawSenderForMigration === 'string' && rawSenderForMigration.endsWith('@lid')) {
        await conn.getJidAsync?.(rawSenderForMigration)
    }
    const quotedParticipant = m.message?.extendedTextMessage?.contextInfo?.participant ||
        m.message?.imageMessage?.contextInfo?.participant ||
        m.message?.videoMessage?.contextInfo?.participant ||
        m.message?.documentMessage?.contextInfo?.participant ||
        m.message?.audioMessage?.contextInfo?.participant
    if (typeof quotedParticipant === 'string' && quotedParticipant.endsWith('@lid')) {
        await conn.getJidAsync?.(quotedParticipant)
    }
} catch (e) {
    console.warn('[CHIPSET LID RESOLVE]', e.message)
}

m = smsg(this, m) || m

// Migrasikan data lama yang sebelumnya tersimpan memakai key LID ke key PN/JID
// setelah pemetaan berhasil, supaya status registered dan statistik tidak hilang.
try {
    const canonicalSender = m.sender
    const legacySender = rawSenderForMigration
    if (typeof legacySender === 'string' && legacySender.endsWith('@lid') &&
        typeof canonicalSender === 'string' && canonicalSender.endsWith('@s.whatsapp.net') &&
        legacySender !== canonicalSender) {
        const legacyUser = global.db.data.users[legacySender]
        if (legacyUser) {
            const currentUser = global.db.data.users[canonicalSender]
            if (!currentUser) {
                global.db.data.users[canonicalSender] = legacyUser
            } else {
                global.db.data.users[canonicalSender] = {
                    ...legacyUser,
                    ...currentUser,
                    registered: Boolean(currentUser.registered || legacyUser.registered),
                    name: currentUser.name || legacyUser.name || m.pushName,
                    age: Number(currentUser.age) || Number(legacyUser.age) || 0,
                    regTime: Number(currentUser.regTime) > 0 ? currentUser.regTime : (legacyUser.regTime || -1)
                }
            }
            delete global.db.data.users[legacySender]
        }
        if (m.isGroup) {
            const memberStore = global.db.data.chats[m.chat]?.member
            if (memberStore?.[legacySender]) {
                memberStore[canonicalSender] = {
                    ...(memberStore[legacySender] || {}),
                    ...(memberStore[canonicalSender] || {})
                }
                delete memberStore[legacySender]
            }
        }
    }
} catch (e) {
    console.warn('[LID DATABASE MIGRATION]', e.message)
}

// Simpan nama yang disediakan WhatsApp ke seluruh alias PN/LID yang diketahui.
try {
    const pushName = typeof m.pushName === 'string' ? m.pushName.trim() : ''
    if (pushName && !/^\+?\d+$/.test(pushName) && !pushName.includes('@')) {
        if (!conn.contactNames) conn.contactNames = new Map()
        const sender = m.sender
        conn.contactNames.set(sender, pushName)
        if (!conn.chats[sender]) conn.chats[sender] = { id: sender }
        conn.chats[sender].name = conn.chats[sender].notify = pushName
        for (const lid of conn.isLid?.keys?.() || []) {
            if (conn.isLid.get(lid) === sender) {
                conn.contactNames.set(lid, pushName)
                if (!conn.chats[lid]) conn.chats[lid] = { id: lid }
                conn.chats[lid].name = conn.chats[lid].notify = pushName
            }
        }
    }
} catch (e) {
    console.warn('[CHIPSET CONTACT NAME]', e.message)
}

// Perbarui teks @... hanya jika mapping LID->PN valid ditemukan.
if (typeof m.text === 'string') {
    let text = m.text
    for (const [lid, pn] of lidToPn) {
        text = text.replace(new RegExp(`@${lid.split('@')[0]}(?!\\d)`, 'g'), `@${pn.split('@')[0]}`)
    }
    if (text !== m.text) m.text = text
}
        m.exp = 0
        m.limit = false
        if (global.autotyping && typeof this.sendPresenceUpdate === 'function') {
  this.sendPresenceUpdate('composing', m.chat).catch(console.error)
}
if (global.autorecording && typeof this.sendPresenceUpdate === 'function') {
  this.sendPresenceUpdate('recording', m.chat).catch(console.error)
}
    // Pengambilan Database Pengguna Dan Bot
        try {
            let user = global.db.data.users[m.sender];
      if (typeof user !== "object") {
        global.db.data.users[m.sender] = {};
      }
      if (user) {
        if (!("afkReason" in user)) {
          user.afkReason = "";
        }
        if (!("autolevelup" in user)) {
          user.autolevelup = false;
        }
        if (!("warn" in user)) {
          user.warn = 0;
        }
        if (!("pasangan" in user)) {
          user.pasangan = "";
        }
        if (!("premium" in user)) {
          user.premium = false;
        }
        if (!("registered" in user)) {
          user.registered = false;
        }
        if (!("role" in user)) {
          user.role = "Beginner";
        }
        if (!("skill" in user)) {
          user.skill = "";
        }
        if (!isNumber(user.command)) {
          user.command = 0;
          }
        if (!isNumber(user.commandTotal)) {
          user.commandTotal = 0;
          }
        if (!('pacar' in user)) {
           user.pacar = "";
           }
        if (!('tembak' in user)) {
           user.tembak = "";
           }
        if (!('ditembak' in user)) {
           user.ditembak = false;
           }
        if (!('pacaranTime' in user)) {
           user.pacaranTime = 0;
           }
        if (!('invest' in user)) {
           user.invest = {};
           }
        if (!('saham' in user)) {
           user.saham = {};
           }
        if (!('task' in user)) {
           user.task = {};
           }
        if (!('historyTrx' in user)) {
           user.historyTrx = [];
           }
        if (!('rumah' in user)) {
           user.rumah = {};
           }
          if (!("name" in user)) {
            user.name = m.pushName
          }
          if (!isNumber(user.age)) {
            user.age = 0;
          }
          if (!isNumber(user.regTime)) {
            user.regTime = -1;
          }
        if (!isNumber(user.afk)) {
          user.afk = -1;
        }
        if (!isNumber(user.level)) {
          user.level = 0;
        }
        if (!isNumber(user.limit)) {
          user.limit = 50
        }
        if (!isNumber(user.money)) {
          user.money = 0
        }
        if (!user.job) {
          user.job = "Pengangguran";
        }
        if (!user.premium) {
          user.premium = false;
        }
        if (!user.premium) {
          user.premiumTime = 0;
        }
        if (!user.trofi) {
          user.trofi = "Perunggu";
        }
      } else {
        global.db.data.users[m.sender] = {
          afk: -1,
          afkReason: "",
          age: 0,
          warn: 0,
          autolevelup: false,
          job: "Pengangguran",
          level: 0,
          limit: 50,
          money: 0,
          name: m.pushName,
          pasangan: "",
          premium: false,
          premiumTime: 0,
          registered: false,
          regTime: -1,
          role: "Beginner",
          trofi: "perunggu",
          skill: "",
          command: 0,
          commandTotal: 0,
          pacar: "",
          tembak: "",
          ditembak: false,
          pacaranTime: 0,
          invest: {},
          saham: {},
          task: {},
          historyTrx: [],
          rumah: {}
        };
      }
            let chat = global.db.data.chats[m.chat];
      if (typeof chat !== "object") {
        global.db.data.chats[m.chat] = {};
      }
      if (chat) {
        // Pastikan struktur chat lama tetap kompatibel, termasuk chat pribadi.
        if (!chat.member || typeof chat.member !== 'object') chat.member = {};
        if (!("adminonly" in chat)) chat.adminonly = "off";
        if (!("isBanned" in chat)) {
          chat.isBanned = false;
        }
        if (!("welcome" in chat)) {
          chat.welcome = false;
        }
        if (!("detect" in chat)) {
          chat.detect = false;
        }
        if (!("sWelcome" in chat)) {
          chat.sWelcome = "";
        }
        if (!("sBye" in chat)) {
          chat.sBye = "";
        }
        if (!("sPromote" in chat)) {
          chat.sPromote = "";
        }
        if (!("sDemote" in chat)) {
          chat.sDemote = "";
        }
        if (!("openTime" in chat)) {
          chat.openTime = "";
        }
        if (!("closeTime" in chat)) {
          chat.closeTime = "";
        }
        if (!("listStr" in chat)) {
          chat.listStr = {};
        }
        if (!("antiAudio" in chat)) {
          chat.antiAudio = false;
        }
        if (!("antiAcara" in chat)) {
          chat.antiAcara = false;
        }
        if (!("antiDoc" in chat)) {
          chat.antiDoc = false;
        }
        if (!("pembatasan" in chat)) {
          chat.pembatasan = false;
        }
        if (!("antiSticker" in chat)) {
          chat.antiSticker = false;
        }
        if (!("antiFoto" in chat)) {
          chat.antiFoto = false;
        }
        if (!("antiPolling" in chat)) {
          chat.antiPolling = false;
        }
        if (!("antiVideo" in chat)) {
          chat.antiVideo = false;
        }
        if (!("antiPorn" in chat)) {
          chat.antiPorn = false;
        }
        if (!("viewonce" in chat)) {
          chat.viewonce = false;
        }
        if (!("antiVirtex" in chat)) {
          chat.antiVirtex = false;
        }
        if (!("antiToxic" in chat)) {
          chat.antiToxic = false;
        }
        if (!("antiBadword" in chat)) {
          chat.antiBadword = false;
        }
        if (!("rpg" in chat)) {
          chat.rpg = false;
        }
        if (!("game" in chat)) {
          chat.game = false;
        }
        if (!("teks" in chat)) {
          chat.teks = true;
        }
        if (!("antilinkTiktok" in chat)) {
          chat.antilinkTiktok = false;
        }
        if (!("antilinkYt" in chat)) {
          chat.antilinkYt = false;
        }
        if (!("antilinkTele" in chat)) {
          chat.antilinkTele = false;
        }
        if (!("antilinkFb" in chat)) {
          chat.antilinkFb = false;
        }
        if (!("antilinkIg" in chat)) {
          chat.antilinkIg = false;
        }
        if (!("antilinkGroup" in chat)) {
          chat.antilinkGroup = false;
        }
        if (!("antilinkHttp" in chat)) {
          chat.antilinkHttp = false;
        }
        if (!("antilinkWa" in chat)) {
          chat.antilinkWa = false;
        }
        if (!("antilinkCh" in chat)) {
          chat.antilinkCh = false;
        }
        if (!("autolevelup" in chat)) {
          chat.autolevelup = false;
        }
        if (!isNumber(chat.expired)) {
          chat.expired = 0;
        }
        if (!('member' in chat)) {
          chat.member = {};
        }
      } else {
        global.db.data.chats[m.chat] = {
          isBanned: false,
          welcome: false,
          adminonly: "off",
          detect: false,
          sWelcome: "",
          tWelcome: "gambar",
          sBye: "",
          sPromote: "",
          sDemote: "",
          openTime: "",
          closeTime: "",
          listStr: {},
          pembatasan: false,
          antilinkTiktok: false,
          antilinkYt: false,
          antilinkTele: false,
          antilinkFb: false,
          antilinkIg: false,
          antilinkGroup: false,
          antilinkHttp: false,
          antilinkWa: false,
          antilinkCh: false,
          antiFoto: false,
          antiVideo: false,
          antiPolling: false,
          antiAudio: false,
          antiAcara: false,
          antiDoc: false,
          antiPorn: false,
          antiSticker: false,
          viewonce: false,
          antiToxic: false,
          antiVirtex: false,
          antiBadword: false,
          rpg: false,
          game: false,
          teks: true,
          autolevelup: false,
          expired: 0,
          member: {}
        };
      }
            let member = global.db.data.chats[m.chat].member[m.sender]
            if (typeof member !== 'object') global.db.data.chats[m.chat].member[m.sender] = {}
            if (member) {
                if (!isNumber(member.warn)) {
                member.warn = 0;
                }
                if (!('blacklist' in member)) {
                member.blacklist = false;
                }
                if (!('banned' in member)) {
                member.banned = false;
                }
                if (!isNumber(member.bannedTime)) {
                member.bannedTime = 0;
                }
                if (!isNumber(member.chat)) {
                member.chat = 0;
                }
                if (!isNumber(member.chatTotal)) {
                member.chatTotal = 0;
                }
                if (!isNumber(member.command)) {
                member.command = 0;
                }
                if (!isNumber(member.commandTotal)) {
                member.commandTotal = 0;
                }
                if (!isNumber(member.lastseen)) {
                member.lastseen = 0;
                }
            } else {
               global.db.data.chats[m.chat].member[m.sender] = {
                warn: 0,
                blacklist: false,
                banned: false,
                bannedTime: 0,
                chat: 0,
                chatTotal: 0,
                command: 0,
                commandTotal: 0,
                lastseen: 0
            }
            }
            let bots = global.db.data.bots
            if (typeof bots !== 'object') global.db.data.bots = {}
            if (bots) {
                if (!('replyText' in bots)) {
                bots.replyText = {};
                }
                if (!('rating' in bots)) {
                bots.rating = {};
                }
                if (!('users' in bots)) {
                bots.users = {};
                }
                if (!('menfess' in bots)) {
                bots.menfess = {};
                }
                if (!('anonymous' in bots)) {
                bots.anonymous = {};
                }
                if (!('absen' in bots)) {
                bots.absen = {};
                }
                if (!('logs' in bots)) {
                bots.logs = {};
                }
                if (!('ultah' in bots)) {
                bots.ultah = {};
                }
                if (!('gempaDateTime' in bots)) {
                bots.gempaDateTime = "";
                }
                if (!('otakuNow' in bots)) {
                bots.otakuNow = "";
                }
                if (!('komikuNow' in bots)) {
                bots.komikuNow = "";
                }
                if (!('sellRumah' in bots)) {
                bots.sellRumah = {};
                }
                if (!('invest' in bots)) {
                bots.invest = JSON.parse(fs.readFileSync('./Storage/Json/crypto.json', 'utf-8'))
                }
                if (!('stock' in bots)) {
                bots.stock = JSON.parse(fs.readFileSync('./Storage/Json/stock.json', 'utf-8'))
                }
                if (!('rumah' in bots)) {
                bots.rumah = JSON.parse(fs.readFileSync('./Storage/Json/rumah.json', 'utf-8'))
                }
                if (!('saham' in bots)) {
                bots.saham = JSON.parse(fs.readFileSync('./Storage/Json/saham.json', 'utf-8'))
                }
                if (!('jadwalsholat' in bots)) {
                bots.jadwalsholat = JSON.parse(fs.readFileSync('./Storage/Json/jadwalsholat.json', 'utf-8'))
                }
            } else {
                global.db.data.bots = {
                replyText: {},
            	rating: {},
            	users: {},
                menfess: {},
                anonymous: {},
                absen: {},
                logs: {},
                ultah: {},
                gempaDateTime: "",
                otakuNow: "",
                komikuNow: "",
                sellRumah: {},
                invest: JSON.parse(fs.readFileSync('./Storage/Json/crypto.json', 'utf-8')),
                stock: JSON.parse(fs.readFileSync('./Storage/Json/stock.json', 'utf-8')),
                saham: JSON.parse(fs.readFileSync('./Storage/Json/saham.json', 'utf-8')),
                rumah: JSON.parse(fs.readFileSync('./Storage/Json/rumah.json', 'utf-8')),
                jadwalsholat: JSON.parse(fs.readFileSync('./Storage/Json/jadwalsholat.json', 'utf-8'))
            }
          }
            let settings = global.db.data.settings[this.user.jid || setting.bot + "@s.whatsapp.net"];
      if (typeof settings !== "object") {
        global.db.data.settings[this.user.jid] = {};
      }
      if (settings) {
        if (!("self" in settings)) {
          settings.self = false;
        }
        if (!("autoread" in settings)) {
          settings.autoread = false;
        }
        if (!("composing" in settings)) {
          settings.composing = false;
        }
        if (!("recording" in settings)) {
          settings.recording = false;
        }
        if (!("autorestart" in settings)) {
          settings.autorestart = true;
        }
        if (!("backup" in settings)) {
          settings.backup = false;
        }
        if (!("resetlimit" in settings)) {
          settings.resetlimit = true;
        }
        if (!("cleartmp" in settings)) {
          settings.cleartmp = true;
        }
        if (!("anticall" in settings)) {
          settings.anticall = false;
        }
        if (!("antivirus" in settings)) {
          settings.antivirus = true;
        }
        if (!("tampilan" in settings)) {
          settings.tampilan = 'adreply';
        }
        if (!("menu" in settings)) {
          settings.menu = 'adreply';
        }
        if (!("musik" in settings)) {
          settings.musik = 'fake saluran';
        }
      } else {
        global.db.data.settings[this.user.jid || setting.bot + "@s.whatsapp.net"] = {
          self: false,
          autoread: false,
          composing: false,
          recording: false,
          autorestart: true,
          backup: false,
          resetlimit: false,
          cleartmp: false,
          anticall: false,
          antivirus: true,
          tampilan: 'teks',
          menu: 'adreply',
          musik: 'fake saluran'
        }
      }
    } catch (e) {
      console.error(e); // Jika Ada Error Bakal Keluar Di Sini
    }
global.rafiganteng = global.rafi = global.fhi = global.fii = global.sock = conn

let imagepp = await conn.profilePictureUrl(m.sender, 'image').catch(_ => "https://files.catbox.moe/itl427.jpg")   
let anu = { key: {participant: `0@s.whatsapp.net`, ...(m.chat ? { remoteJid: `status@broadcast` } : {}) }, message: { 'contactMessage': { 'displayName': conn.getName(m.sender), 'vcard': `BEGIN:VCARD\nVERSION:3.0\nN:XL;${conn.getName(m.sender)},;;;\nFN:${conn.getName(m.sender)}\nitem1.TEL;waid=${m.sender}:${m.sender}\nitem1.X-ABLabel:Mobile\nEND:VCARD`, 'jpegThumbnail': imagepp, thumbnail: imagepp,sendEphemeral: true}}}

async function ReplyGambarLink(
  teks,
  jid = m.chat,
  foto = imagepp,
  title = `Nama Bot: ${setting.namabot}\nNama Owner: ${setting.namaowner}`,
  deskripsi = `Mau JadiBot?, Pencet Link Di Bawah`,
  quotedd = anu,
  link = "https://rafibukandeveloper-manajemen-bott.up.railway.app/"
) {
  try {
    const THUMBNAIL = foto

    if (!conn?.sendMessage) {
      throw new Error('Socket WhatsApp tidak tersedia')
    }

    if (!THUMBNAIL) {
      throw new Error('URL thumbnail tidak tersedia')
    }

    async function fetchBuffer(url, timeout = 20000) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeout)

      try {
        const res = await fetch(url, {
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0',
            Accept: 'image/*'
          }
        })

        if (!res.ok) {
          throw new Error(`Fetch gagal: ${res.status}`)
        }

        return Buffer.from(await res.arrayBuffer())
      } finally {
        clearTimeout(timer)
      }
    }

    // THUMBNAIL BIASA
    let thumbnailBuffer = await fetchBuffer(THUMBNAIL)

    thumbnailBuffer = await sharp(thumbnailBuffer)
      .resize(720, 720, {
        fit: 'cover',
        position: 'center'
      })
      .jpeg({ quality: 90 })
      .toBuffer()

    // THUMBNAIL KUALITAS TINGGI
    let highQualityThumbnail = null

    try {
      const { imageMessage } = await prepareWAMessageMedia(
        { image: thumbnailBuffer },
        {
          upload: conn.waUploadToServer,
          mediaTypeOverride: 'thumbnail-link'
        }
      )

      if (imageMessage) {
        imageMessage.width = 720
        imageMessage.height = 720
        highQualityThumbnail = imageMessage
      }
    } catch (e) {
      console.log('HQ Thumbnail Error:', e.message)
    }

    // KIRIM LINK PREVIEW
    const invisible = '\u200B'.repeat(10)

    return await conn.sendMessage(
      jid,
      {
        text: `${link}${invisible}\n\n${teks}`,
        contextInfo: {
                mentionedJid: conn.parseMention(teks),
                forwardingScore: 9999999,
                isForwarded: true,
                   forwardedNewsletterMessageInfo: {
                   newsletterJid: global.setting.idch,
                   serverMessageId: null,
                   newsletterName: global.setting.namach,
                   },
                },
        linkPreview: {
          'matched-text': link,
          title: title,
          description: deskripsi,
          canonicalUrl: link,
          previewType: 0,
          jpegThumbnail: thumbnailBuffer,

          ...(highQualityThumbnail
            ? { highQualityThumbnail }
            : {}),

          linkPreviewMetadata: {
            linkMediaDuration: 0,
            socialMediaPostType: 4
          }
        }
      },
      {
        quoted: quotedd
      }
    )

  } catch (e) {
    console.error('ReplyGambarLink Error:', e)

    return await conn.sendMessage(
      jid,
      {
        text: `${link}\n\n${teks}`
      },
      {
        quoted: quotedd
      }
    )
  }
}
global.replyad = await ReplyGambarLink
    const dbAkses = JSON.parse(fs.readFileSync("./Storage/Json/rafiowner.json"));
    const isBot = [conn.user?.jid || setting.bot + "@s.whatsapp.net"].map(v => v.replace(/[^0-9]/g, "") + "@s.whatsapp.net").includes(m.sender);
    const isOwner = dbAkses.map(v => v.replace(/[^0-9]/g, "") + "@s.whatsapp.net").includes(m.sender);
    const isOwnerUtama = [global.setting.owner].map(v => v.replace(/[^0-9]/g, "") + "@s.whatsapp.net").includes(m.sender);
    const isDeveloper = [global.developer.nomor].map(v => v.replace(/[^0-9]/g, "") + "@s.whatsapp.net").includes(m.sender);
    const isPremium = isBot || isOwner || isOwnerUtama || isDeveloper || db.data.users[m.sender].premiumTime > 0 || db.data.users[m.sender].premium;
        if (m.text && !(isPremium || isOwner || isDeveloper || isOwnerUtama)) {
            let queque = this.msgqueque, time = 1000 * 5
            const previousID = queque[queque.length - 1]
            queque.push(m.id || m.key.id)
            let intervalID = setInterval(async function () {
                if (queque.indexOf(previousID) === -1) clearInterval(intervalID)
                await delay(time)
            }, time)
        }
        m.exp += Math.ceil(Math.random() * 10)

        let usedPrefix
let _user = global.db.data?.users?.[m.sender]

            const groupMetadata = (m.isGroup ? (conn.chats[m.chat] || {}).metadata : {}) || {}
            const participants = m.isGroup ? (groupMetadata.participants || []) : []
            const sameParticipant = (p, jid) => {
                if (!p || !jid) return false
                const ids = [p.id, p.jid, p.lid, p.phoneNumber].filter(Boolean)
                return ids.some(id => conn.decodeJid?.(id) === conn.decodeJid?.(jid) ||
                    conn.getJid?.(id) === conn.getJid?.(jid))
            }
            const user = participants.find(p => sameParticipant(p, m.sender) ||
                sameParticipant(p, m.key?.participant)) || {}
            const botIds = [this.user?.jid, this.user?.id, this.user?.lid,
                this.user?.phoneNumber, conn.user?.jid, conn.user?.id, conn.user?.lid]
                .filter(Boolean)
            const bot = participants.find(p => botIds.some(id => sameParticipant(p, id))) || {}
            const isRAdmin = user?.admin === "superadmin" || false
            const isAdmin = isRAdmin || user?.admin === "admin" || false
            const isBotAdmin = bot?.admin === "admin" || bot?.admin === "superadmin" || false

    if (opts.nyimak) {
      return;
    }
    let setself = global.db.data.settings[this.user.jid || setting.bot + "@s.whatsapp.net"]
    if (setself.self && !( isBot || isOwner || isOwnerUtama || isDeveloper)) {
      return;
    }
    let rafigokil = global.db.data.chats[m.chat] || (global.db.data.chats[m.chat] = { adminonly: 'off' });
    if (rafigokil.adminonly === 'on' && !(isAdmin || isDeveloper || isOwner || isOwnerUtama)) {
      return;
    }
    if (opts.pconly && m.chat.endsWith("g.us")) {
      return;
    }
    if (opts.gconly && !m.chat.endsWith("g.us")) {
      return;
    }
    if (opts.swonly && m.chat !== "status@broadcast") {
      return;
    }
        const ___dirname = path.join(path.dirname(fileURLToPath(import.meta.url)), '../Perangkat_Lunak')
        for (let name in global.Tools) {
            let plugin = global.Tools[name]
            if (!plugin)
                continue
            if (plugin.disabled)
                continue
            const __filename = join(___dirname, name)
            if (typeof plugin.all === 'function') {
                try {
                    await plugin.all.call(this, m, {
                        chatUpdate,
                        __dirname: ___dirname,
                        __filename
                    })
                } catch (e) {
                    // if (typeof e === 'string') continue
                    console.error(e)
                    for (let [jid] of global.owner.filter(([number, _, isDeveloper]) => isDeveloper && number)) {
                        let data = (await conn.onWhatsApp(jid))[0] || {}
                        if (data.exists)
                            m.reply(`*Plugin:* ${name}\n*Sender:* ${m.sender}\n*Chat:* ${m.chat}\n*Command:* ${m.text}\n\n\`\`\`${format(e)}\`\`\``.trim(), data.jid)
                    }
                }
            }

            const str2Regex = str => str.replace(/[|\\{}()[\]^$+*?.]/g, '\\$&')
            let _prefix = plugin.customPrefix ? plugin.customPrefix : conn.prefix ? conn.prefix : global.prefix
            let match = (_prefix instanceof RegExp ? // RegExp Mode?
                [[_prefix.exec(m.text), _prefix]] :
                Array.isArray(_prefix) ? // Array?
                    _prefix.map(p => {
                        let re = p instanceof RegExp ? // RegExp in Array?
                            p :
                            new RegExp(str2Regex(p))
                        return [re.exec(m.text), re]
                    }) :
                    typeof _prefix === 'string' ? // String?
                        [[new RegExp(str2Regex(_prefix)).exec(m.text), new RegExp(str2Regex(_prefix))]] :
                        [[[], new RegExp]]
            ).find(p => p[1])
            if (typeof plugin.before === 'function') {
                if (await plugin.before.call(this, m, {
                    match,
                    conn: this,
                    participants,
                    groupMetadata,
                    user,
                    bot,
                    isOwner,
                    isDeveloper,
                    isOwnerUtama,
                    isRAdmin,
                    isAdmin,
                    isBotAdmin,
                    isPremium,
                    chatUpdate,
                    __dirname: ___dirname,
                    __filename
                }))
                    continue
            }
            if (typeof plugin !== 'function')
                continue
            if ((usedPrefix = (match[0] || '')[0])) {
                let noPrefix = m.text.replace(usedPrefix, '')
                let [command, ...args] = noPrefix.trim().split` `.filter(v => v)
                args = args || []
                let _args = noPrefix.trim().split` `.slice(1)
                let text = _args.join` `
                command = (command || '').toLowerCase()
                let fail = plugin.fail || global.dfail // When failed
                let isAccept = plugin.command instanceof RegExp ? // RegExp Mode?
                    plugin.command.test(command) :
                    Array.isArray(plugin.command) ? // Array?
                        plugin.command.some(cmd => cmd instanceof RegExp ? // RegExp in Array?
                            cmd.test(command) :
                            cmd === command
                        ) :
                        typeof plugin.command === 'string' ? // String?
                            plugin.command === command :
                            false

                if (!isAccept)
                    continue
                m.plugin = name
                if (m.chat in global.db.data.chats || m.sender in global.db.data.users) {
                    let chat = global.db.data.chats[m.chat]
                    let user = global.db.data.users[m.sender]
                    if (name != 'owner-unbanchat.js' && name != 'owner-exec.js' && name != 'owner-exec2.js' && name != 'tool-delete.js' && chat?.isBanned)
                        return // Except this
                    if (name != 'owner-unbanuser.js' && user?.banned)
                        return
                }
                if (plugin.owner && !(isOwner || isOwnerUtama || isDeveloper || isBot)) {
          await fail("Owner", m, this);
          continue;
        }
        if (plugin.developer && !isDeveloper) {
          await fail("Developer", m, this);
          continue;
        }
        if (plugin.rowner && !(isOwnerUtama || isDeveloper || isBot)) {
          await fail("rowner", m, this);
          continue;
        }
        if (plugin.premium && !(isPremium || isOwnerUtama || isOwner || isDeveloper || isBot)) {
          await fail("premium", m, this);
          continue;
        }
        if (plugin.group && !m.isGroup) {
          await fail("group", m, this);
          continue;
        }
        if (plugin.botAdmin && !isBotAdmin) {
          await fail("botAdmin", m, this);
          continue;
        }
        if (plugin.admin && !(isAdmin || isOwner || isOwnerUtama || isDeveloper || isBot)) {
          await fail("admin", m, this);
          continue;
        }
        if (plugin.private && m.isGroup) {
          await fail("private", m, this);
          continue;
        }
        const wajibDaftar = typeof global.setting?.wajibDaftar === 'boolean'
            ? global.setting.wajibDaftar
            : (global.setting?.handler?.daftar === true || plugin.daftar === true)
        const commandRegistrasi = /^(daftar|verify|register|unreg)$/i.test(command)
        if (wajibDaftar && !_user?.registered && !commandRegistrasi) {
          await conn.sendMessage(m.chat, {
     text: `Nomor Kakak Belum Terdaftar Di Dalam Database Bot Ini, Untuk Menggunakan Bot Ini Kakak Harus Daftar Dulu Dengan Menekan Tombol Di Bawah`,
     footer: global.setting.namabot,
     buttons: [
     {
     buttonId: `.daftar`, 
     buttonText: {
     displayText: 'DAFTAR'
     },
     type: 1 
     }
     ],
     headerType: 1,
     viewOnce: true
 },{ quoted: m })
          continue;
        }
        if (plugin.rpg && m.isGroup && !global.db.data.chats[m.chat].rpg) {
          conn.sendMessage(m.chat, {
     text: `Group Ini Belum Di Kasih Akses Buat Fitur Ini.\n\n> Berikan Akses fitur ini dengan Menekan Tombol Di Bawah Ini`,
     footer: global.setting.namabot,
     buttons: [
     {
     buttonId: `.hidupkan rpg`, 
     buttonText: {
     displayText: 'BERIKAN AKSES FITUR RPG KETUAAA'
     },
     type: 1 
     }
     ],
     headerType: 1,
     viewOnce: true
 },{ quoted: m })
          continue;
        }
        if (plugin.game && m.isGroup && !global.db.data.chats[m.chat].game) {
          conn.sendMessage(m.chat, {
     text: `Group Ini Belum Di Kasih Akses Buat Fitur Ini.\n\n> Berikan Akses fitur ini dengan Menekan Tombol Di Bawah Ini`,
     footer: global.setting.namabot,
     buttons: [
     {
     buttonId: `.hidupkan game`, 
     buttonText: {
     displayText: 'BERIKAN AKSES FITUR GAME KETUAAA'
     },
     type: 1 
     }
     ],
     headerType: 1,
     viewOnce: true
 },{ quoted: m })
          continue;
        }
                m.isCommand = true
                let xp = 'exp' in plugin ? parseInt(plugin.exp) : 50 // XP Earning per command
                let using = global.db.data.users[m.sender]
                let useng = global.db.data.chats[m.chat]
                if (xp > 200)
                    // m.reply('Ngecit -_-') // Hehehe
                    console.log("ngecit -_-");
                else
                    m.exp += xp
                if (m.text && m.sender && m.isGroup) {
                    if (!global.db.data.chats[m.chat].member) global.db.data.chats[m.chat].member = {}
                    const members = global.db.data.chats[m.chat].member
                    if (!members[m.sender]) members[m.sender] = { warn: 0, blacklist: false, banned: false, bannedTime: 0, chat: 0, chatTotal: 0, command: 0, commandTotal: 0, lastseen: 0 }
                    const memberStats = members[m.sender]
                    memberStats.chatTotal = (Number(memberStats.chatTotal) || 0) + 1
                }
                if (!isPremium && plugin.limit && global.db.data.users[m.sender].limit < plugin.limit * 1) {
                    this.reply(m.chat, `[❗] Limit Harian Kamu Telah Habis, Limit Akan Di reset Ulang Dari Jam 2 Pagi`, m)
                    continue // Limit habis
                }
                if (plugin.level > _user.level) {
                    this.reply(m.chat, `[💬] Diperlukan level ${plugin.level} untuk menggunakan perintah ini\n*Level mu:* ${_user.level} 📊`, m)
                    continue // If the level has not been reached
                }
                let extra = {
                    match,
                    usedPrefix,
                    noPrefix,
                    _args,
                    args,
                    command,
                    text,
                    conn: this,
                    participants,
                    groupMetadata,
                    user,
                    isDeveloper,
                    isBot,
                    isOwner,
                    isOwnerUtama,
                    isRAdmin,
                    isAdmin,
                    isBotAdmin,
                    isPremium,
                    chatUpdate,
                    __dirname: ___dirname,
                    __filename
                }
                try {
                    await plugin.call(this, m, extra)
                    if (!isPremium)
                        m.limit = m.limit || plugin.limit || false
                } catch (e) {
                    // Error occured
                    m.error = e
                    console.error(e)
                    if (e) {
                        let text = format(e)
                        
                        if (e.name)
                            for (let [jid] of global.owner.filter(([number, _, isDeveloper]) => isDeveloper && number)) {
                                let data = (await conn.onWhatsApp(jid))[0] || {}
                                if (data.exists)
                                    m.reply(`*🗂️ Plugin:* ${m.plugin}\n*👤 Sender:* ${m.sender}\n*💬 Chat:* ${m.chat}\n*💻 Command:* ${usedPrefix}${command} ${args.join(' ')}\n📄 *Error Logs:*\n\n\`\`\`${text}\`\`\``.trim(), data.jid)
                            }
                        m.reply(text)
                    }
                } finally {
                    // m.reply(util.format(_user))
                    if (typeof plugin.after === 'function') {
                        try {
                            await plugin.after.call(this, m, extra)
                        } catch (e) {
                            console.error(e)
                        }
                    }
                    let player = db.data.users[m.sender]
                    if (m.limit)
                        m.reply(m.limit + ` Limit kamu terpakai\nLimit Tinggal: ${player.limit - m.limit}`)
                }
                break
            }
        }
    } catch (e) {
        console.error(e)
    } finally {
        if (m.text) {
            const quequeIndex = this.msgqueque.indexOf(m.id || m.key.id)
            if (quequeIndex !== -1)
                this.msgqueque.splice(quequeIndex, 1)
        }
        //console.log(global.db.data.users[m.sender])
        let user, stats = global.db.data.stats
        if (m) {
            if (m.sender && (user = global.db.data.users[m.sender])) {
                user.exp += m.exp
                user.limit -= m.limit * 1
            }
            let stat
            if (m.plugin) {
                let now = +new Date
                if (m.plugin in stats) {
                    stat = stats[m.plugin]
                    if (!isNumber(stat.total))
                        stat.total = 1
                    if (!isNumber(stat.success))
                        stat.success = m.error != null ? 0 : 1
                    if (!isNumber(stat.last))
                        stat.last = now
                    if (!isNumber(stat.lastSuccess))
                        stat.lastSuccess = m.error != null ? 0 : now
                } else
                    stat = stats[m.plugin] = {
                        total: 1,
                        success: m.error != null ? 0 : 1,
                        last: now,
                        lastSuccess: m.error != null ? 0 : now
                    }
                stat.total += 1
                stat.last = now
                if (m.error == null) {
                    stat.success += 1
                    stat.lastSuccess = now
                }
            }
        }
        try {
            if (!opts['noprint']) await (await import(`./Komponen/print.js`)).default(m, this)
        } catch (e) {
            console.log(m, m.quoted, e)
        }
        if (opts['autoread'])
            await conn.readMessages([m.key]).catch(() => {});
            
    if (global.db.data.settings[global.conn?.user?.jid || setting.bot + "@s.whatsapp.net"].composing) {
      await this.sendPresenceUpdate("composing", m.chat).catch(() => {});
    }
    if (global.db.data.settings[global.conn?.user?.jid || setting.bot + "@s.whatsapp.net"].recording) {
      await this.sendPresenceUpdate("recording", m.chat).catch(() => {});
    }
    }
}
/**
 * Handle groups participants update
 * @param {import('#rafibaileys').BaileysEventMap<unknown>['group-participants.update']} groupsUpdate 
 */




export async function participantsUpdate({ id, participants = [], action }) {
    if (global.isInit || !participants.length) return

    const socket = this
    const jid = socket.decodeJid?.(id) || id
    const chat = global.db?.data?.chats?.[jid] || {}
    const DEFAULT_PP = 'https://files.catbox.moe/itl427.jpg'

    applyParticipantRoleUpdate(socket, jid, participants, action)
    // Event promote/demote adalah sumber perubahan role tercepat; simpan segera.
    // Untuk add/remove, handler berikutnya tetap boleh refresh metadata.
    if (action === 'promote' || action === 'demote' || action === 'add' || action === 'remove') {
        const current = socket.chats?.[jid]?.metadata
        if (current) groupMetadataCache.set(jid, { metadata: current, updatedAt: Date.now() })
    }

    // Refresh metadata grup agar mapping peserta tidak memakai cache lama.
    

    switch (action) {
        case 'add': {
        invalidateGroupMetadata(jid)
    await delay(700)

    let metadata = {}
    for (let i = 0; i < 3; i++) {
        try {
            metadata = await getGroupMetadataCached(socket, jid, { force: true }) || {}
            if (metadata?.participants?.length) break
        } catch (e) {
            console.error('[LID METADATA]', e.message)
        }
        await delay(1000)
    }

    const participantEvent = participants[0]
    const rawParticipantValue = typeof participantEvent === 'string'
        ? participantEvent
        : (participantEvent?.phoneNumber || participantEvent?.jid || participantEvent?.id || participantEvent?.lid)
    const rawParticipant = socket.decodeJid?.(rawParticipantValue) || rawParticipantValue
    let user = rawParticipant
    let resolved = typeof rawParticipant === 'string' && rawParticipant.endsWith('@s.whatsapp.net')

    // Metadata Baileys dapat menyimpan PN di id/jid dan LID di lid.
    const participantData = (metadata?.participants || []).find(p => {
        const ids = [p?.id, p?.lid, p?.jid, p?.phoneNumber]
        return ids.some(value => typeof value === 'string' && socket.decodeJid?.(value) === rawParticipant)
    }) || {}

    if (typeof rawParticipant === 'string' && rawParticipant.endsWith('@lid')) {
        let pn = participantData?.phoneNumber || participantData?.jid ||
            (participantData?.id?.endsWith('@s.whatsapp.net') ? participantData.id : null)

        // NodeCache API memakai get()/keys(), bukan entries().
        if (!pn) pn = socket.isLid?.get?.(rawParticipant)
        if (!pn) pn = lidPnCache.get(rawParticipant)

        if (!pn) {
            try {
                pn = await socket.signalRepository?.lidMapping?.getPNForLID(rawParticipant)
            } catch (e) {
                console.log('[LID REPOSITORY]', e.message)
            }
        }

        if (typeof pn === 'string' && pn) {
            pn = pn.split(':')[0]
            if (/^\d+$/.test(pn)) pn += '@s.whatsapp.net'

            if (pn.endsWith('@s.whatsapp.net')) {
                user = pn
                resolved = true
                lidPnCache.set(rawParticipant, pn)
                socket.isLid?.set?.(rawParticipant, pn)
                console.log(`[LID RESOLVED] ${rawParticipant} => ${pn}`)
            }
        }
    }

    const mention = resolved
        ? '@' + user.split('@')[0].split(':')[0]
        : 'member baru'

    // Cari nama berdasarkan PN dan LID. Beri waktu untuk event contacts.upsert.
    const getContactName = async () => {
        if (!resolved) return 'Nama belum tersedia'

        const aliases = new Set([user, rawParticipant])

        // Reverse lookup dari Map lokal.
        for (const [lid, pn] of lidPnCache.entries()) {
            if (pn === user || lid === rawParticipant) {
                aliases.add(lid)
                aliases.add(pn)
            }
        }

        // Reverse lookup NodeCache dengan API keys()/get().
        try {
            for (const lid of socket.isLid?.keys?.() || []) {
                const pn = socket.isLid.get(lid)
                if (pn === user || lid === rawParticipant) {
                    aliases.add(lid)
                    if (typeof pn === 'string') aliases.add(pn)
                }
            }
        } catch (e) {
            console.log('[LID CACHE LOOKUP]', e.message)
        }

        const validName = (...values) => values.find(value =>
            typeof value === 'string' &&
            value.trim() &&
            !/^\+?\d+$/.test(value.trim()) &&
            !value.includes('@')
        )

        for (let attempt = 0; attempt < 4; attempt++) {
            // Utamakan getName() untuk setiap alias yang dikenal.
            for (const contactId of aliases) {
                try {
                    const name = await socket.getName?.(contactId)
                    const valid = validName(name)
                    if (valid) return valid.trim()
                } catch (e) {
                    console.log('[GETNAME ERROR]', e.message)
                }
            }

            // Periksa cache kontak/chat; simple.js menyimpan pushName ke chats[id].name.
            for (const contactId of aliases) {
                const contact = socket.contacts?.[contactId] || socket.chats?.[contactId] || {}
                const name = validName(
                    contact.notify,
                    contact.name,
                    contact.pushName,
                    contact.verifiedName,
                    socket.contactNames?.get?.(contactId)
                )
                if (name) return name.trim()
            }

            // Beberapa versi Baileys menaruh informasi tambahan pada participant metadata.
            const metadataName = validName(
                participantData?.notify,
                participantData?.pushName,
                participantData?.name,
                participantData?.verifiedName
            )
            if (metadataName) return metadataName.trim()

            if (attempt < 3) await delay(1000)
        }

        return 'Nama belum tersedia'
    }
    
            if (!chat.welcome) return

            const groupName = await socket.getName(jid)
            const text = (
                action === 'add'
                    ? chat.sWelcome || socket.welcome || 'Welcome, @user!'
                    : chat.sBye || socket.bye || 'Bye, @user!'
            )
                .replace(/@subject/g, groupName)
                .replace(/@desc/g, metadata?.desc || '')
                .replace(/@user/g, mention)

            const pp = resolved
                ? await socket.profilePictureUrl(user, 'image').catch(() => DEFAULT_PP)
                : DEFAULT_PP

            const namaMember = await getContactName()
            console.log(`[WELCOME NAME] ${rawParticipant} => ${user} => ${namaMember}`)

            return await replyad(
                text,
                jid,
                pp,
                `Selamat ${action === 'add' ? 'Datang Member Baru 🤝' : 'Pergi Member Lama 🤝'}`,
                `Nama Member: ${namaMember}`,
                null
            )
        }
        case 'remove': {
            if (!chat.welcome) return

            const participantEvent = participants[0]
    const rawParticipantValue = typeof participantEvent === 'string'
        ? participantEvent
        : (participantEvent?.phoneNumber || participantEvent?.jid || participantEvent?.id || participantEvent?.lid)
    const rawParticipant = socket.decodeJid?.(rawParticipantValue) || rawParticipantValue
            let user = rawParticipant
            if (typeof rawParticipant === 'string' && rawParticipant.endsWith('@lid')) {
                user = await socket.getJidAsync?.(rawParticipant) || socket.getJid?.(rawParticipant) || rawParticipant
            }
            const resolved = typeof user === 'string' && user.endsWith('@s.whatsapp.net')
            const mention = resolved ? '@' + user.split('@')[0].split(':')[0] : 'member'
            const metadata = await getGroupMetadataCached(socket, jid, { force: true }).catch(() => socket.chats?.[jid]?.metadata || {})
            const groupName = await socket.getName(jid)
            const text = (chat.sBye || socket.bye || 'Bye, @user!')
                .replace(/@subject/g, groupName)
                .replace(/@desc/g, metadata?.desc || '')
                .replace(/@user/g, mention)
            const pp = resolved
                ? await socket.profilePictureUrl(user, 'image').catch(() => DEFAULT_PP)
                : DEFAULT_PP
            const memberName = resolved
                ? socket.getName(user) || 'Nama belum tersedia'
                : 'Nama belum tersedia'

            return await replyad(
                text,
                jid,
                pp,
                'Selamat Pergi Member Lama 🤝',
                `Nama Member: ${memberName}`,
                null
            )
        }

        case 'promote':
        case 'demote': {
            if (!chat.detect) return
            const rawTarget = participants[0]
            const targetId = typeof rawTarget === 'string'
                ? rawTarget
                : rawTarget?.id || rawTarget?.jid || rawTarget?.lid || rawTarget?.phoneNumber
            const target = socket.decodeJid?.(targetId) || targetId || ''
            const mention = target ? '@' + target.split('@')[0].split(':')[0] : 'member'

            const text = (
                action === 'promote'
                    ? chat.sPromote || socket.spromote || '@user sekarang admin!'
                    : chat.sDemote || socket.sdemote || '@user sekarang bukan admin!'
            ).replace(/@user/g, mention)

            return replyad(text, jid)
        }
    }
}

export async function groupsUpdate(groupsUpdate) {
  if (opts.self) {
    return;
  }
  for (const groupUpdate of groupsUpdate) {
    const id = groupUpdate.id;
    if (!id) {
      continue;
    }
    // Metadata akan diperbarui pada permintaan berikutnya, bukan diambil berulang.
    invalidateGroupMetadata(id)
    let chats = global.db.data.chats[id];
    let text = "";
    if (!chats?.detect) {
      continue;
    }
    if (groupUpdate.desc) {
      text = (chats.sDesc || this.sDesc || conn.sDesc || "```Deskripsi Udah Di Ubah Menjadi```\n@desc").replace("@desc", groupUpdate.desc);
    }
    if (groupUpdate.subject) {
      text = (chats.sSubject || this.sSubject || conn.sSubject || "```Nama Group Sudah Di Ubah Menjadi```\n@subject").replace("@subject", groupUpdate.subject);
    }
    if (groupUpdate.icon) {
      text = (chats.sIcon || this.sIcon || conn.sIcon || "```Foto PP Group Di Ubah Menjadi```").replace("@icon", groupUpdate.icon);
    }
    if (groupUpdate.revoke) {
      text = (chats.sRevoke || this.sRevoke || conn.sRevoke || "```Link Group Ini Di Ubah Menjadi```\n@revoke").replace("@revoke", groupUpdate.revoke);
    }
    if (!text) {
      continue;
    }
    const groupParticipants = await getGroupParticipantsSafe(this, id)
    const groupMetadataForMentions = this.chats?.[id]?.metadata || {}
    const parsedMentions = this.parseMention(text) || []
    const mentions = [...new Set(parsedMentions.map(jid => {
        const pn = getPnFromParticipants(jid, groupParticipants)
        if (groupMetadataForMentions.addressingMode === 'lid') {
            const participant = groupParticipants.find(p => p?.phoneNumber === pn || p?.jid === pn || p?.id === pn)
            if (participant?.id?.endsWith('@lid')) return participant.id
        }
        return pn
    }))]
    await this.sendMessage(id, {
      text,
      mentions
    });
  }
}

export async function deleteUpdate(message) {
    try {
        const { fromMe, id, participant } = message
        if (fromMe)
            return
        let msg = this.serializeM(this.loadMessage(id))
        if (!msg)
            return
        let chat = global.db.data.chats[msg.chat] || {}
        if (chat.delete === true)
            return
        /*this.reply(msg.chat, `
Terdeteksi @${participant.split`@`[0]} telah menghapus pesan. 
Untuk mematikan fitur ini, ketik
*.enable delete*

Untuk menghapus pesan yang dikirim oleh Bot, reply pesan dengan perintah
*.delete*`, msg)
        this.copyNForward(msg.chat, msg).catch(e => console.log(e, msg))*/
    } catch (e) {
        console.error(e)
    }
}

global.dfail = async (type, m, conn) => {
    const key = String(type || '').toLowerCase()
    const messages = {
        rowner: 'Perintah ini hanya dapat digunakan oleh OWNER UTAMA.',
        owner: 'Perintah ini hanya dapat digunakan oleh OWNER.',
        premium: 'Perintah ini hanya dapat digunakan oleh pengguna PREMIUM.',
        group: 'Perintah ini hanya dapat digunakan di dalam grup.',
        developer: 'Perintah ini hanya dapat digunakan oleh DEVELOPER.',
        private: 'Perintah ini hanya dapat digunakan melalui chat pribadi.',
        admin: 'Perintah ini hanya dapat digunakan oleh ADMIN grup.',
        botadmin: 'Bot belum menjadi admin grup. Jadikan bot sebagai admin terlebih dahulu.'
    }
    const message = messages[key]
    if (!message || !conn?.sendMessage || !m?.chat) return false

    let quoted = m
    try {
        const name = conn.getName?.(m.sender) || 'Pengguna'
        const sender = String(m.sender || '').replace(/@.+$/, '')
        quoted = {
            key: {
                remoteJid: m.chat,
                fromMe: false,
                id: `DFAIL-${Date.now()}`,
                participant: m.sender
            },
            message: {
                contactMessage: {
                    displayName: String(name).slice(0, 64),
                    vcard: `BEGIN:VCARD\nVERSION:3.0\nN:;${String(name).replace(/[;\\,]/g, ' ')};;;\nFN:${String(name).replace(/[\\r\\n]/g, ' ')}\nTEL;type=CELL;type=VOICE;waid=${sender}:${sender}\nEND:VCARD`
                }
            }
        }
    } catch {
        quoted = m
    }

    try {
        // Kirim teks langsung agar penolakan akses tidak bergantung pada thumbnail,
        // profilePictureUrl, Catbox, atau helper preview eksternal.
        return await replyt(`⛔ *AKSES DITOLAK*\n\n${message}`, m.chat, m)
    } catch (error) {
        console.error('[DFAIL] Gagal mengirim peringatan:', error)
        return false
    }
}


let file = global.__filename(import.meta.url, true)
watchFile(file, async () => {
    unwatchFile(file)
    console.log(chalk.redBright("Memperbarui 'Chipset.js'"))
    if (global.reloadHandler) await global.reloadHandler()
})
function ucapan() {
  const time = moment.tz("Asia/Jakarta").format("HH");
  let res = "Selamat Menjelang Pagi";
  if (time >= 4) {
    res = "Selamat Pagi";
  }
  if (time >= 10) {
    res = "Selamat Siang";
  }
  if (time >= 15) {
    res = "Selamat Sore";
  }
  if (time >= 18) {
    res = "Selamat Malam";
  }
  return res;
}
function sleep(ms) {
return new Promise(resolve => setTimeout(resolve, ms))
}