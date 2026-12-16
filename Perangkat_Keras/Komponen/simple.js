/*===============================*/
// Script Rafibot Metasploit
// creator by Rafi hacker
// scriptnya mau yang no enc??
// Bisa bisa!!, chat aja nih developernya
// wa.me/6282286315998

/*===============================*/

// List harga
// NO ENC: 35K NO UPDATE
//           45K FREE UPDATE

/*===============================*/

import path from 'path'
import { toAudio } from './converter.js'
import chalk from 'chalk'
import fetch from 'node-fetch'
import PhoneNumber from 'awesome-phonenumber'
import fs from 'fs'
import util from 'util'
import { watchFile, unwatchFile } from 'fs'
import { fileTypeFromBuffer } from 'file-type'
import { format } from 'util'
import { fileURLToPath } from 'url'
import store from './store.js'
import jimp from 'jimp';
import crypto from 'crypto'
import NodeCache from 'node-cache';

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Hindari query metadata grup berulang dari event Baileys dan serializer pesan.
const groupMetadataMemo = new Map()
const groupMetadataInFlight = new Map()
const GROUP_METADATA_MEMO_TTL = 60 * 1000
async function getCachedGroupMetadata(conn, jid) {
    if (!jid || !jid.endsWith('@g.us')) return null
    const now = Date.now()
    const cached = groupMetadataMemo.get(jid)
    if (cached && now - cached.time < GROUP_METADATA_MEMO_TTL) return cached.value
    const socketMetadata = conn.chats?.[jid]?.metadata
    if (!cached && socketMetadata) {
        groupMetadataMemo.set(jid, { value: socketMetadata, time: now })
        return socketMetadata
    }
    if (groupMetadataInFlight.has(jid)) return groupMetadataInFlight.get(jid)
    const task = (async () => {
        try {
            const metadata = typeof conn.groupMetadata === 'function' ? await conn.groupMetadata(jid) : socketMetadata
            const value = metadata || socketMetadata || null
            if (value) groupMetadataMemo.set(jid, { value, time: Date.now() })
            return value
        } catch (error) {
            const fallback = groupMetadataMemo.get(jid)?.value || conn.chats?.[jid]?.metadata || null
            const status = error?.output?.statusCode || error?.statusCode || error?.data
            const message = String(error?.message || '').toLowerCase()
            if (Number(status) === 429 || message.includes('rate-overlimit')) {
                console.warn(`[SIMPLE] Metadata grup ${jid} terkena rate limit; memakai cache.`)
                return fallback
            }
            if (fallback) return fallback
            throw error
        } finally {
            groupMetadataInFlight.delete(jid)
        }
    })()
    groupMetadataInFlight.set(jid, task)
    return task
}
function invalidateCachedGroupMetadata(jid) {
    if (jid) groupMetadataMemo.delete(jid)
}

function applyGroupParticipantUpdate(conn, jid, participants = [], action) {
    if (!jid || !jid.endsWith('@g.us') || !['promote', 'demote', 'add', 'remove'].includes(action)) return
    if (!Array.isArray(participants)) participants = [participants]

    const normalize = value => {
        if (typeof value !== 'string' || !value) return null
        return conn.decodeJid?.(value) || value
    }
    const getValues = item => {
        if (typeof item === 'string') return [item]
        if (!item || typeof item !== 'object') return []
        return [item.id, item.jid, item.lid, item.phoneNumber].filter(value => typeof value === 'string' && value)
    }
    const ids = new Set(participants.flatMap(item => getValues(item).flatMap(value => [value, normalize(value)])))
    let metadata = conn.chats?.[jid]?.metadata || groupMetadataMemo.get(jid)?.value
    if (!metadata) metadata = { id: jid, participants: [] }
    if (!Array.isArray(metadata.participants)) metadata.participants = []

    const matches = participant => getValues(participant).some(value => ids.has(value) || ids.has(normalize(value)))
    if (action === 'add') {
        for (const item of participants) {
            const values = getValues(item)
            if (!values.length) continue
            const exists = metadata.participants.some(existing => matches(existing) && getValues(existing).some(value => values.includes(value)))
            if (!exists) {
                const id = normalize(values.find(value => value.includes('@')) || values[0])
                metadata.participants.push(typeof item === 'object'
                    ? { ...item, id: normalize(item.id || item.jid || item.phoneNumber || item.lid) }
                    : { id })
            }
        }
    } else if (action === 'remove') {
        metadata.participants = metadata.participants.filter(participant => !matches(participant))
    } else {
        metadata.participants = metadata.participants.map(participant => {
            if (!matches(participant)) return participant
            return { ...participant, admin: action === 'promote' ? 'admin' : null }
        })
    }

    if (conn.chats?.[jid]) conn.chats[jid].metadata = metadata
    groupMetadataMemo.set(jid, { value: metadata, time: Date.now() })
}

/**
 * @type {import('#rafibaileys')}
 */
 function toSHA256(str) {
    return crypto.createHash('sha256').update(str).digest('hex')
}

const baileysModule = await import('#rafibaileys')
const {
    proto,
    downloadContentFromMessage,
    jidDecode,
    areJidsSameUser,
    generateForwardMessageContent,
    generateWAMessageFromContent,
    generateWAMessage,
    getDevice,
    WAMessageStubType,
    prepareWAMessageMedia,
    extractMessageContent
} = baileysModule
const _makeWaSocket = baileysModule.default


const ephemeral = { ephemeralExpiration: 8600 }

export function makeWASocket(connectionOptions, options = {}) {
    /**
     * @type {import('#rafibaileys').WASocket | import('#rafibaileys').WALegacySocket}
     */
    let conn = _makeWaSocket(connectionOptions)
    if (global.opts?.legacy) console.warn('[BAILEYS] Mode legacy tidak tersedia pada #rafibaileys; menggunakan socket multi-device modern.')

    conn.isLid = new NodeCache({
		stdTTL: 60 * 60,
	});
	
	conn.decodeJid = (jid) => {
    if (!jid || typeof jid !== 'string') return (!nullish(jid) && jid) || null
    if (/:\d+@/gi.test(jid)) {
        const decode = jidDecode(jid) || {}
        return (decode.user && decode.server && decode.user + '@' + decode.server) || jid
    } else return jid
}
	async function resolveLidToPn(conn, lidJid) {
    try {
        let pn = await conn.signalRepository.lidMapping.getPNForLID(lidJid);
        if (!pn || typeof pn !== 'string') return null;

        if (pn.includes(':')) {
            pn = pn.split(':')[0];
        }
        if (!pn.endsWith('@s.whatsapp.net')) {
            pn += '@s.whatsapp.net';
        }

        conn.isLid.set(lidJid, pn);
        return pn;
    } catch {
        return null;
    }
}

conn.getJid = (sender) => {
    if (!sender) return sender;

    let jid = conn.decodeJid(sender);

    if (typeof jid !== 'string') return String(sender || '');

    if (!jid.endsWith('@lid')) return jid;

    if (conn.isLid?.has(jid)) {
        const cached = conn.isLid.get(jid);
        if (typeof cached === 'string' && cached.endsWith('@s.whatsapp.net')) {
            return cached;
        }
    }

    resolveLidToPn(conn, jid).catch(() => {});

    for (const chat of Object.values(conn.chats || {})) {
        if (!chat?.metadata?.participants) continue;

        const participant = chat.metadata.participants.find(p =>
            [p.lid, p.id, p.jid, p.phoneNumber].some(value =>
                typeof value === 'string' && conn.decodeJid(value) === jid
            )
        );

        if (participant) {
            let resolved = [participant.phoneNumber, participant.jid, participant.id]
                .find(value => typeof value === 'string' && conn.decodeJid(value).endsWith('@s.whatsapp.net')) ||
                (participant.lid && conn.isLid.get(participant.lid)) ||
                (participant.id?.endsWith('@lid') && conn.isLid.get(participant.id));
            if (typeof resolved !== 'string' || !resolved) continue;
            if (resolved.includes(':')) resolved = resolved.split(':')[0];
            if (resolved.endsWith('@lid') || resolved.endsWith('@g.us')) continue;
            if (!resolved.includes('@')) resolved += '@s.whatsapp.net';
            if (!resolved.endsWith('@s.whatsapp.net')) continue;

            conn.isLid.set(jid, resolved);
            return resolved;
        }
    }

    return jid;
};

conn.getJidAsync = async (sender) => {
    if (!sender) return sender;

    const jid = conn.decodeJid(sender);
    if (typeof jid !== 'string' || !jid.endsWith('@lid')) return jid;

    const cached = conn.isLid?.get(jid);
    if (typeof cached === 'string' && cached.endsWith('@s.whatsapp.net')) {
        return cached;
    }

    return await resolveLidToPn(conn, jid) || jid;
};

global.jidToLid = resolveLidToPn
    if (conn.user && conn.user.id) conn.user.jid = conn.decodeJid(conn.user?.id || conn.user?.jid || '')
    if (!conn.chats) conn.chats = {}
    if (!conn.contacts) conn.contacts = {}
    if (!(conn.contactNames instanceof Map)) conn.contactNames = new Map()

    // Simpan nama kontak secara konsisten dari event Baileys.
    // Jangan menimpa nama valid dengan nomor/JID kosong.
    function updateNameToDb(contacts = []) {
        if (!Array.isArray(contacts)) contacts = [contacts]

        for (const contact of contacts) {
            if (!contact?.id) continue
            const id = conn.decodeJid(contact.id)
            if (!id) continue
            const lidAlias = [contact.lid, contact.id, contact.jid]
                .find(value => typeof value === 'string' && value.endsWith('@lid'))
            const mappedPn = [contact.phoneNumber, contact.jid, contact.id]
                .find(value => typeof value === 'string' && value.endsWith('@s.whatsapp.net'))
            if (lidAlias && mappedPn) conn.isLid.set(conn.decodeJid(lidAlias), conn.decodeJid(mappedPn))

            const previousContact = conn.contacts[id] || {}
            const previousChat = conn.chats[id] || { id }
            const merged = { ...previousContact, ...contact, id }
            conn.contacts[id] = merged

            const isGroup = id.endsWith('@g.us')
            const incomingName = isGroup
                ? (contact.subject || contact.name)
                : (contact.notify || contact.pushName || contact.name || contact.verifiedName)

            conn.chats[id] = {
                ...previousChat,
                ...merged,
                id,
                ...(isGroup
                    ? { subject: incomingName || previousChat.subject || '' }
                    : { name: incomingName || previousChat.name || previousChat.notify || '' })
            }

            if (!isGroup && typeof incomingName === 'string') {
                const cleanName = incomingName.trim()
                if (cleanName && !/^\+?\d+$/.test(cleanName) && !cleanName.includes('@')) {
                    conn.contactNames.set(id, cleanName)
                }
            }
        }
    }

    conn.ev.on('contacts.upsert', updateNameToDb)
    conn.ev.on('contacts.update', updateNameToDb)
    conn.ev.on('groups.update', updateNameToDb)
    conn.ev.on('chats.set', async ({ chats = [] } = {}) => {
        for (const item of chats) {
            let { id, name, readOnly } = item || {}
            id = conn.decodeJid(id)
            if (!id) continue
            const isGroup = id.endsWith('@g.us')
            let chats = conn.chats[id]
            if (!chats) chats = conn.chats[id] = { id }
            chats.isChats = !readOnly
            if (name) chats[isGroup ? 'subject' : 'name'] = name
            if (isGroup) {
                const metadata = await getCachedGroupMetadata(conn, id).catch(_ => null)
                if (!metadata) continue
                chats.subject = name || metadata.subject
                chats.metadata = metadata
            }
        }
    })
    conn.ev.on('group-participants.update', async ({ id, participants = [], action } = {}) => {
        try {
            id = conn.decodeJid(id)
            if (!id || !id.endsWith('@g.us')) return
            if (!(id in conn.chats)) conn.chats[id] = { id }
            if (!Array.isArray(participants)) participants = [participants]

            // Event participant dapat berupa string JID atau object berisi id/lid/phoneNumber.
            // Cache nama/alias yang memang disediakan event; jangan jadikan nomor sebagai nama.
            for (const item of participants) {
                if (!item || typeof item !== 'object') continue
                const values = [item.id, item.jid, item.lid, item.phoneNumber].filter(value => typeof value === 'string' && value)
                const lid = values.find(value => value.endsWith('@lid'))
                const pn = values.find(value => value.endsWith('@s.whatsapp.net'))
                if (lid && pn) conn.isLid.set(conn.decodeJid(lid), conn.decodeJid(pn))
                const name = [item.notify, item.pushName, item.name, item.verifiedName].find(value =>
                    typeof value === 'string' && value.trim() && !/^\+?\d+$/.test(value.trim()) && !value.includes('@')
                )?.trim()
                if (name) {
                    for (const value of values) {
                        const normalized = conn.decodeJid(value)
                        conn.contactNames.set(normalized, name)
                        const contact = conn.chats[normalized] || (conn.chats[normalized] = { id: normalized })
                        contact.name = contact.notify = name
                    }
                }
            }

            // Terapkan perubahan ke cache terlebih dahulu, termasuk participant baru.
            applyGroupParticipantUpdate(conn, id, participants, action)
            invalidateCachedGroupMetadata(id)
            await new Promise(resolve => setTimeout(resolve, 250))

            conn.chats[id].isChats = true
            const groupMetadata = await getCachedGroupMetadata(conn, id).catch(() => null)
            if (groupMetadata) {
                for (const participant of groupMetadata.participants || []) {
                    const values = [participant?.id, participant?.jid, participant?.lid, participant?.phoneNumber]
                        .filter(value => typeof value === 'string' && value)
                    const lid = values.find(value => value.endsWith('@lid'))
                    const pn = values.find(value => value.endsWith('@s.whatsapp.net'))
                    if (lid && pn) conn.isLid.set(conn.decodeJid(lid), conn.decodeJid(pn))
                    const name = [participant?.notify, participant?.pushName, participant?.name, participant?.verifiedName]
                        .find(value => typeof value === 'string' && value.trim() && !/^\+?\d+$/.test(value.trim()) && !value.includes('@'))
                        ?.trim()
                    if (name) {
                        for (const value of values) {
                            const normalized = conn.decodeJid(value)
                            conn.contactNames.set(normalized, name)
                            const contact = conn.chats[normalized] || (conn.chats[normalized] = { id: normalized })
                            contact.name = contact.notify = name
                        }
                    }
                }
                conn.chats[id] = { ...conn.chats[id], subject: groupMetadata.subject, metadata: groupMetadata }
                groupMetadataMemo.set(id, { value: groupMetadata, time: Date.now() })
            }
        } catch (err) {
            console.error('[SIMPLE] group-participants.update:', err)
        }
    })

    conn.ev.on('groups.update', async function groupUpdatePushToDb(groupsUpdates) {
        for (const update of groupsUpdates) {
            const id = conn.decodeJid(update.id)
            if (!id) continue
            invalidateCachedGroupMetadata(id)
            const isGroup = id.endsWith('@g.us')
            if (!isGroup) continue
            let chats = conn.chats[id]
            if (!chats) chats = conn.chats[id] = { id }
            chats.isChats = true
            const metadata = await getCachedGroupMetadata(conn, id).catch(_ => null)
            if (!metadata) continue
            chats.subject = metadata.subject
            chats.metadata = metadata
        }
    })
    conn.ev.on('chats.upsert', async function chatsUpsertPushToDb(chatsUpsert = []) {
        if (!Array.isArray(chatsUpsert)) chatsUpsert = [chatsUpsert]
        for (const item of chatsUpsert) {
            if (!item?.id) continue
            const id = conn.decodeJid(item.id)
            if (!id) continue
            const name = item.name
            const chats = conn.chats[id] = { ...(conn.chats[id] || {}), ...item, id, isChats: true }
            if (id?.endsWith('@g.us')) {
                const metadata = await getCachedGroupMetadata(conn, id).catch(() => null)
                if (metadata) {
                    chats.subject = name || metadata.subject || ''
                    chats.metadata = metadata
                }
            }
        }
    })
    conn.ev.on('presence.update', async function presenceUpdatePushToDb({ id, presences = {} } = {}) {
        const sender = Object.keys(presences)[0] || id
        if (!sender) return
        const _sender = conn.decodeJid(sender)
        const presence = presences[sender]?.lastKnownPresence || 'composing'
        let chats = conn.chats[_sender]
        if (!chats) chats = conn.chats[_sender] = { id: sender }
        chats.presences = presence
        if (id?.endsWith('@g.us')) {
            let groupChat = conn.chats[id] ||= { id }
            const metadata = await getCachedGroupMetadata(conn, id).catch(_ => null)
            if (metadata) {
                groupChat.subject = metadata.subject || groupChat.subject || ''
                groupChat.metadata = metadata
            }
            groupChat.isChats = true
        }
    })


conn.ev.on('lid-mapping.update', (updates = []) => {
    if (!Array.isArray(updates)) updates = [updates]
    for (const { lid, pn } of updates) {
        if (lid?.endsWith('@lid') && pn?.endsWith('@s.whatsapp.net')) {
            conn.isLid.set(lid, pn)
            console.log(`[LID Event] ${lid} → ${pn}`)
        }
    }
})	
	
    let sock = Object.defineProperties(conn, {
        chats: {
            value: { ...(options.chats || {}) },
            writable: true
        },
        logger: {
            get() {
                return {
                    info(...args) {
                        console.log(
                            chalk.bold.bgRgb(51, 204, 51)('INFO '),
                            `[${chalk.rgb(255, 255, 255)(new Date().toUTCString())}]:`,
                            chalk.cyan(format(...args))
                        )
                    },
                    error(...args) {
                        console.log(
                            chalk.bold.bgRgb(247, 38, 33)('ERROR '),
                            `[${chalk.rgb(255, 255, 255)(new Date().toUTCString())}]:`,
                            chalk.rgb(255, 38, 0)(format(...args))
                        )
                    },
                    warn(...args) {
                        console.log(
                            chalk.bold.bgRgb(255, 153, 0)('WARNING '),
                            `[${chalk.rgb(255, 255, 255)(new Date().toUTCString())}]:`,
                            chalk.redBright(format(...args))
                        )
                    },
                    trace(...args) {
                        console.log(
                            chalk.grey('TRACE '),
                            `[${chalk.rgb(255, 255, 255)(new Date().toUTCString())}]:`,
                            chalk.white(format(...args))
                        )
                    },
                    debug(...args) {
                        console.log(
                            chalk.bold.bgRgb(66, 167, 245)('DEBUG '),
                            `[${chalk.rgb(255, 255, 255)(new Date().toUTCString())}]:`,
                            chalk.white(format(...args))
                        )
                    }
                }
            },
            enumerable: true
        },
        getFile: {
            /**
             * getBuffer hehe
             * @param {fs.PathLike} PATH 
             * @param {Boolean} saveToFile
             */
            async value(PATH, saveToFile = false) {
                let res, filename
                let data = Buffer.alloc(0)
                if (Buffer.isBuffer(PATH)) data = PATH
                else if (PATH instanceof ArrayBuffer) data = Buffer.from(PATH)
                else if (ArrayBuffer.isView(PATH)) data = Buffer.from(PATH.buffer, PATH.byteOffset, PATH.byteLength)
                else if (typeof PATH === 'string' && /^data:.*?\/.*?;base64,/i.test(PATH)) data = Buffer.from(PATH.split(',')[1], 'base64')
                else if (typeof PATH === 'string' && /^https?:\/\//i.test(PATH)) {
                    res = await fetch(PATH)
                    if (!res.ok) throw new Error(`Gagal mengambil file: HTTP ${res.status}`)
                    data = await res.buffer()
                } else if (typeof PATH === 'string' && fs.existsSync(PATH)) {
                    filename = PATH
                    data = fs.readFileSync(PATH)
                } else if (typeof PATH === 'string') data = Buffer.from(PATH)
                else if (PATH && typeof PATH === 'object' && typeof PATH.url === 'string') {
                    res = await fetch(PATH.url)
                    if (!res.ok) throw new Error(`Gagal mengambil file: HTTP ${res.status}`)
                    data = await res.buffer()
                }
                if (!Buffer.isBuffer(data)) throw new TypeError('Result is not a buffer')
                const type = await fileTypeFromBuffer(data) || {
                    mime: 'application/octet-stream',
                    ext: 'bin'
                }
                if (data?.length && saveToFile && !filename) {
                    const cacheDir = path.join(__dirname, '../../Cache/Sampah')
                    await fs.promises.mkdir(cacheDir, { recursive: true })
                    filename = path.join(cacheDir, `${Date.now()}.${type.ext || 'bin'}`)
                    await fs.promises.writeFile(filename, data)
                }
                return {
                    res,
                    filename,
                    ...type,
                    data,
                    deleteFile() {
                        return filename && fs.promises.unlink(filename)
                    }
                }
            },
            enumerable: true
        },
        waitEvent: {
            /**
             * waitEvent
             * @param {String} eventName 
             * @param {Boolean} is 
             * @param {Number} maxTries 
             */
            value(eventName, is = () => true, maxTries = 25) { //Idk why this exist?
                return new Promise((resolve, reject) => {
                    let tries = 0
                    let on = (...args) => {
                        if (++tries > maxTries) { conn.ev.off(eventName, on); reject(new Error('Max tries reached')) }
                        else if (is()) {
                            conn.ev.off(eventName, on)
                            resolve(...args)
                        }
                    }
                    conn.ev.on(eventName, on)
                })
            }
        },
        resize: {
            /**
             * Resize By Fokus ID
             * @param {Buffer} buffer 
             * @param {String|Number} uk1 
             * @param {String|Number} uk2 
             * @returns 
             */
            value(buffer, uk1, uk2) {
                return new Promise(async(resolve, reject) => {
                    let baper = await jimp.read(buffer);
                    let result = await baper.resize(uk1, uk2).getBufferAsync(jimp.MIME_JPEG)
                    resolve(result)
                })
            },
            enumerable: true
        },
        sendFile: {
            /**
             * Send Media/File with Automatic Type Specifier
             * @param {String} jid
             * @param {String|Buffer} path
             * @param {String} filename
             * @param {String} caption
             * @param {import('#rafibaileys').proto.WebMessageInfo} quoted
             * @param {Boolean} ptt
             * @param {Object} options
             */
            async value(jid, path, filename = '', caption = '', quoted, ptt = false, options = {}) {
                const type = await conn.getFile(path, true)
                if (!type?.data?.length) throw new Error('File kosong atau tidak dapat dibaca')
                let { res, data: file, filename: pathFile } = type
                if (res && !res.ok || file.length <= 65536) {
                    try { throw { json: JSON.parse(file.toString()) } }
                    catch (e) { if (e.json) throw e.json }
                }
                const fileSize = pathFile && fs.existsSync(pathFile) ? fs.statSync(pathFile).size / 1024 / 1024 : file.length / 1024 / 1024
                if (fileSize >= 100) throw new Error('File size is too big!')
                let opt = {}
                if (quoted) opt.quoted = quoted
                options = { ...(options || {}) }
                let mtype = '', mimetype = options.mimetype || type.mime, convert
                if (/webp/.test(type.mime) || (/image/.test(type.mime) && options.asSticker)) mtype = 'sticker'
                else if (/image/.test(type.mime) || (/webp/.test(type.mime) && options.asImage)) mtype = 'image'
                else if (/video/.test(type.mime)) mtype = 'video'
                else if (/audio/.test(type.mime)) (
                    convert = await toAudio(file, type.ext),
                    file = convert.data,
                    pathFile = convert.filename,
                    mtype = 'audio',
                    mimetype = options.mimetype || 'audio/ogg; codecs=opus'
                )
                else mtype = 'document'
                if (options.asDocument) mtype = 'document'

                delete options.asSticker
                delete options.asLocation
                delete options.asVideo
                delete options.asDocument
                delete options.asImage

                let message = {
                    ...options,
                    caption,
                    ptt,
                    [mtype]: { url: pathFile },
                    mimetype,
                    fileName: filename || pathFile.split('/').pop()
                }
                /**
                 * @type {import('#rafibaileys').proto.WebMessageInfo}
                 */
                let m
                try {
                    try {
                        m = await conn.sendMessage(jid, message, { ...opt, ...options, ...ephemeral })
                    } catch (e) {
                        console.error(e)
                        m = null
                    }
                    if (!m) {
                        m = await conn.sendMessage(jid, { ...message, [mtype]: file }, { ...opt, ...options, ...ephemeral })
                    }
                    return m
                } finally {
                    file = null
                    if (convert?.delete) await convert.delete().catch(() => {})
                }
            },
            enumerable: true
        },
        kirimListWoy: {
async value(jid, text, body, footer, list, quoted, options) {
let msgs = generateWAMessageFromContent(jid, {
  viewOnceMessage: {
    message: {
        "messageContextInfo": {
          "deviceListMetadata": {},
          "deviceListMetadataVersion": 2
        },
        interactiveMessage: proto.Message.InteractiveMessage.create({
          body: proto.Message.InteractiveMessage.Body.create({
            text: body
          }),
          footer: proto.Message.InteractiveMessage.Footer.create({
            text: footer
          }),
          header: proto.Message.InteractiveMessage.Header.create({
            title: text,
            subtitle: "",
            hasMediaAttachment: false
          }),
          contextInfo: {
          forwardingScore: 9999,
          isForwarded: false,
          mentionedJid: conn.parseMention(text, jid)
          },
          externalAdReply: { 
          showAdAttribution: true, 
          thumbnailUrl: global.setting?.tampilan || global.tampilan || '',
          renderLargerThumbnail: false, 
          mediaType: 1
          },
          nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
            buttons: [{
                "name": "single_select",
                "buttonParamsJson": JSON.stringify(list)
              }],
          })
        })
    }
  }
}, { quoted, ...options })

return await conn.relayMessage(jid, msgs.message, {})
}
},
        textList: {
            async value(jid, text, image, list = [], m, options = {}, smlcap = { smlcap: true }) {
                if (!Array.isArray(list)) list = []
                options = options || {}
                image = options?.contextInfo?.externalAdReply?.thumbnail || image
                let caption = `
${text}

Silahkan Reply/Balas pesan ini dengan Angka ${list.length ? list[0]?.[1] : '-'} - ${list.length} 
${options.noList || list.length == 0 ? "" : `
${list.map((item, index) => {
    let [command, number, title] = item
    return `*${number}.* ${title}`.trim()
}).join("\n\n")}`}
`.trim()
                let metadata = toSHA256(caption)
                if (image) {
                    await conn.sendFile(jid, image, null, caption, m, false, smlcap)
                } else {
                    await conn.reply(jid, caption, m, options, smlcap)
                }
                global.db ||= {}
                global.db.data ||= {}
                global.db.data.bots ||= {}
                global.db.data.bots.replyText ||= {}
                global.db.data.bots.replyText[metadata] = {
                    text: caption,
                    list: list,
                    command: false
                }
            },
            enumerable: true
        },
        textOptions: {
            async value(jid, text, image, list = [], m, options = {}, smlcap = { smlcap: true }) {
                if (!Array.isArray(list)) list = []
                options = options || {}
                image = options?.contextInfo?.externalAdReply?.thumbnail || image
                let caption = `
${text}

Silahkan Reply/Balas pesan ini dengan *${list.length > 0 ? list[0][1] : ""}*${list.length > 1 ? ` atau *${list[1][1]}*` : ""}
`.trim()
                let metadata = toSHA256(caption)
                if (image) {
                    await conn.sendFile(jid, image, null, caption, m, false, smlcap)
                } else {
                    await conn.reply(jid, caption, m, options, smlcap)
                }
                global.db ||= {}
                global.db.data ||= {}
                global.db.data.bots ||= {}
                global.db.data.bots.replyText ||= {}
                global.db.data.bots.replyText[metadata] = {
                    text: caption,
                    list: list,
                    command: false
                }
            },
            enumerable: true
        },
        sendKontak: {
            async value(jid, data, quoted, options) {
                if (!Array.isArray(data) || !data.length) throw new TypeError('Data kontak harus berupa array yang tidak kosong')
                if (!Array.isArray(data[0]) && typeof data[0] === 'string') data = [data]
                let contacts = []
                for (let [number, nama, ponsel, email] of data) {
                    number = String(number || '').replace(/[^0-9]/g, '')
                    if (!number) continue
                    const njid = number + '@s.whatsapp.net'
                    const userName = global.db?.data?.users?.[njid]?.name
                    const name = String(userName || nama || await conn.getName(njid) || number)
                    const biz = await conn.getBusinessProfile(njid).catch(_ => null) || {}
                    let vcard = `
BEGIN:VCARD
VERSION:3.0
FN:${name.replace(/\n/g, '\\n')}
ORG:
item1.TEL;waid=${number}:${PhoneNumber('+' + number).getNumber('international')}
item1.X-ABLabel:📌 ${ponsel}
item2.EMAIL;type=INTERNET:${email}
item2.X-ABLabel:✉️ Email
X-WA-BIZ-DESCRIPTION:${(biz.description || '').replace(/\n/g, '\\n')}
X-WA-BIZ-NAME:${name.replace(/\n/g, '\\n')}
END:VCARD
`.trim()
                    contacts.push({ vcard, displayName: name })
                }
                if (!contacts.length) throw new Error('Tidak ada nomor kontak yang valid')
                return await conn.sendMessage(jid, { contacts: { ...options, displayName: (contacts.length > 1 ? `${contacts.length} kontak` : contacts[0]?.displayName) || null, contacts }}, { quoted, ...options, ...ephemeral })
            }
        },
        sendGroupV4Invite: {
            /**
             * sendGroupV4Invite
             * @param {String} jid 
             * @param {*} participant 
             * @param {String} inviteCode 
             * @param {Number} inviteExpiration 
             * @param {String} groupName 
             * @param {String} caption 
             * @param {Buffer} jpegThumbnail
             * @param {*} options 
             */
            async value(jid, participant, inviteCode, inviteExpiration, groupName = 'unknown subject', caption = 'Invitation to join my WhatsApp group', options = {}) {
                let msg = proto.Message.fromObject({
                     groupInviteMessage: proto.GroupInviteMessage.fromObject({
                     inviteCode,
                     inviteExpiration: Number(inviteExpiration) || Math.floor(Date.now() / 1000) + 3 * 86400,
                     groupJid: jid,
                     groupName: groupName ? groupName : this.getName(jid),
                     caption
            })
        })
        const message = generateWAMessageFromContent(participant, msg, {
            ...options,
            userJid: conn.user?.jid,
            ephemeralExpiration: options.ephemeralExpiration ?? ephemeral.ephemeralExpiration
        })
        await conn.relayMessage(participant, message.message, { messageId: message.key.id })
        return message
            },
            enumerable: true
        },
        sendButton: {
			/**
			 * send Button
			 * @param {String} jid
			 * @param {String} text
			 * @param {String} footer
			 * @param {Buffer} buffer
			 * @param {String[] | String[][]} buttons
			 * @param {import('#rafibaileys').proto.WebMessageInfo} quoted
			 * @param {Object} options
			 */
			async value(jid, text = '', footer = '', buffer, buttons, quoted, copy, urls, options = {}) {
				let file, isAndroid = false
				if (quoted?.key?.id) { try { isAndroid = await getDevice(quoted.key.id) === 'android' } catch {} }
				buttons = Array.isArray(buttons) ? buttons : []
				if (buffer) {
					try {
						file = await conn.getFile(buffer)
						// if not android, send normal message instead of button
						if (!isAndroid) return await conn.sendFile(jid, buffer, '', text, quoted, false, options)
						else buffer = await prepareWAMessageMedia({ [/image/.test(file.mime) ? 'image'
						: 'video']: file.data }, { upload: conn.waUploadToServer })
					} catch (e) {
						console.error(e)
						file = buffer = null
					}
				} else { if (!isAndroid) return await conn.reply(jid, text, quoted) }
				if (!buttons.length) return await conn.reply(jid, text, quoted)
                if (!Array.isArray(buttons[0])) buttons = [buttons]
				if (!options) options = {}
				const newbtns = buttons.map(btn => btn[2] == 'cta_copy' ? {
					name: 'cta_copy',
					buttonParamsJson: JSON.stringify({
						display_text: btn[0],
						copy_code: btn[1]
					})
				} : isURL(btn[1]) ? {
					name: 'cta_url',
					buttonParamsJson: JSON.stringify({
						display_text: btn[0],
						url: btn[1],
						merchant_url: btn[1]
					})
				} : {
					name: 'quick_reply',
					buttonParamsJson: JSON.stringify({
						display_text: btn[0],
						id: btn[1]
					}),
				});
				const mime = /image/.test(file?.mime || '') ? 'imageMessage' : 'videoMessage'
				const interactiveMessage = {
					body: { text: text },
					footer: { text: footer },
					header: {
						hasMediaAttachment: Boolean(buffer),
						[mime]: buffer ? buffer[mime] : null
					},
					nativeFlowMessage: {
						buttons: newbtns,
						messageParamsJson: ''
					}
				}
				let msgL = generateWAMessageFromContent(jid, {
					viewOnceMessage: {
						message: {
							interactiveMessage } } }, { ephemeralExpiration: 86400, userJid: conn.user.jid, quoted })
				return await conn.relayMessage(jid, msgL.message, { messageId: msgL.key.id, ...options })
			},
			enumerable: true,
			writable: true,
		},
		sendButtonSlide: {
			/**
			 * send Carousel Message
			 * @param {String} jid
			 * @param {String} text
			 * @param {String} footer
			 * @param {Array} slides
			 * @param {Object} options
			 */
			async value(jid, text = '', footer = '', slides, quoted, options = {}) {
				let isAndroid = false
				if (quoted?.key?.id) { try { isAndroid = await getDevice(quoted.key.id) === 'android' } catch {} }
				if (!Array.isArray(slides) || !slides.length) return await conn.reply(jid, text, quoted)
				const pr = proto.Message.InteractiveMessage
				const array = []
				for (let [txt, ftr, header, thumbnailUrl, buttons] of (Array.isArray(slides) ? slides : []).slice(0, 7)) {
					if (!isAndroid) return await conn.sendButton(jid, txt, footer, thumbnailUrl, buttons, quoted)
					try {
						const mediaMessage = await prepareWAMessageMedia({
							[/\.mp4/i.test(thumbnailUrl) ? 'video' : 'image']: { url: thumbnailUrl }
						}, { upload: conn.waUploadToServer });
						await array.push({
							body: pr.Body.fromObject({
								text: txt
							}),
							footer: pr.Footer.fromObject({
								text: ftr
							}),
							header: pr.Header.create({
								title: header,
								subtitle: '',
								hasMediaAttachment: true,
								...mediaMessage
							}),
							nativeFlowMessage: pr.NativeFlowMessage.fromObject({
								buttons: (Array.isArray(buttons) ? buttons : []).map(([display_text, btn, name]) => name == 'cta_copy' ? {
									name, buttonParamsJson: JSON.stringify({
										display_text,
										copy_code: btn
									})
								} : name == 'cta_url' ? {
									name, buttonParamsJson: JSON.stringify({
										display_text,
										url: btn,
										merchant_url: btn
									})
								} : { // 'quick_reply'
									name, buttonParamsJson: JSON.stringify({
										display_text,
										id: btn
									}),
								})
							})
						});
					} catch (e) {
						console.error('Error preparing media message for :'+txt, e);
					}
				}
				const msg = generateWAMessageFromContent(jid, {
					viewOnceMessage: {
						message: {
							messageContextInfo: {
								deviceListMetadata: {},
								deviceListMetadataVersion: 2
							},
							interactiveMessage: pr.fromObject({
								body: pr.Body.create({
									text
								}),
								footer: pr.Footer.create({
									text: footer
								}),
								header: pr.Header.create({
									hasMediaAttachment: false
								}),
								carouselMessage: pr.CarouselMessage.fromObject({
									cards: array
								})
							})
						}
					}
				}, { quoted, ephemeralExpiration: 86400 });
				await conn.relayMessage(jid, msg.message, { messageId: msg.key.id });
			},
			enumerable: true,
			writable: true,
		},
        sendButtonList: {
			async value(jid, title, text, footer, buttonText, buffer, listSections, quoted, options = {}) {
				let file
				if (buffer) {
					try {
						file = await conn.getFile(buffer)
						buffer = await prepareWAMessageMedia({ [/image/.test(file.mime) ? 'image'
						: 'video']: file.data }, { upload: conn.waUploadToServer })
					} catch (e) {
						console.error(e)
						file = buffer = null
					}
				}
				if (!/image|video/.test(file?.mime || '')) file = buffer = null
				// send a list message!
				const sections = (Array.isArray(listSections) ? listSections : []).map(([title, rows]) => ({
					title: title || '',
					highlight_label: '',
					rows: (Array.isArray(rows) ? rows : []).map(([rowTitle, rowId, description]) => ({
						header: '',
						title: !nullish(rowTitle) && rowTitle || !nullish(rowId) && rowId || '',
						id: !nullish(rowId) && rowId || !nullish(rowTitle) && rowTitle || '',
						description: !nullish(description) && description || ''
					}))
				}))
				if (!sections.some(section => section.rows.length)) return await conn.reply(jid, text, quoted)
				const mime = /image/.test(file?.mime || '') ? 'imageMessage' : 'videoMessage'
				const message = {
					interactiveMessage: {
						header: {
							title: title,
							hasMediaAttachment: Boolean(buffer),
							[mime]: buffer ? buffer[mime] : null
						},
						body: { text },
						footer: { text: footer },
						nativeFlowMessage: {
							buttons: [{
								name: 'single_select',
								buttonParamsJson: JSON.stringify({
									title: buttonText,
									sections
								})
							}],
							messageParamsJson: ''
						},
						contextInfo: {
                          mentionedJid: conn.parseMention(text, jid),
                          forwardingScore: 999,
                          isForwarded: true,
                           forwardedNewsletterMessageInfo: {
                             newsletterJid: global.info?.channel || '',
                             newsletterName: global.info?.namechannel || '',
                             serverMessageId: 143
                           }
                        }
					}
				};
				let msgs = generateWAMessageFromContent(jid, {
					viewOnceMessage: { message }
				}, { userJid: conn.user.jid, quoted })
				return await conn.relayMessage(jid, msgs.message, { messageId: msgs.key.id, ...options })
			}
		},
        sendContact: {
            /**
             * Send Contact
             * @param {String} jid 
             * @param {String[][]|String[]} data
             * @param {import('#rafibaileys').proto.WebMessageInfo} quoted 
             * @param {Object} options 
             */
            async value(jid, data, quoted, options) {
                if (!Array.isArray(data) || !data.length) throw new TypeError('Data kontak harus berupa array yang tidak kosong')
                if (!Array.isArray(data[0]) && typeof data[0] === 'string') data = [data]
                let contacts = []
                for (let [number, name] of data) {
                    number = String(number || '').replace(/[^0-9]/g, '')
                    name = String(name || number || 'Kontak')
                    if (!number) continue
                    let njid = number + '@s.whatsapp.net'
                    let biz = await conn.getBusinessProfile(njid).catch(_ => null) || {}
                    const businessName = biz.description
                        ? String(conn.chats[njid]?.vname || await conn.getName(njid) || name)
                        : name
                    let vcard = `
BEGIN:VCARD
VERSION:3.0
N:;${name.replace(/\n/g, '\\n')};;;
FN:${name.replace(/\n/g, '\\n')}
TEL;type=CELL;type=VOICE;waid=${number}:${PhoneNumber('+' + number).getNumber('international')}${biz.description ? `
X-WA-BIZ-NAME:${businessName.replace(/\n/g, '\\n')}
X-WA-BIZ-DESCRIPTION:${biz.description.replace(/\n/g, '\\n')}
`.trim() : ''}
END:VCARD
`.trim()
                    contacts.push({ vcard, displayName: name })
                }
                if (!contacts.length) throw new Error('Tidak ada nomor kontak yang valid')
                return await conn.sendMessage(jid, { ...options, contacts: (contacts.length >= 2 ? `${contacts.length} kontak` : contacts[0]?.displayName) || null, contacts }, { quoted, ...options, ...ephemeral })
            },
            enumerable: true
        },
        reply: {
            /**
             * Reply to a message
             * @param {String} jid
             * @param {String|Buffer} text
             * @param {import('#rafibaileys').proto.WebMessageInfo} quoted
             * @param {Object} options
             */
            value(jid, text = '', quoted, options) {
                return Buffer.isBuffer(text) ? conn.sendFile(jid, text, 'file', '', quoted, false, options) : conn.sendMessage(jid, { ...options, text }, { quoted, ...options, ...ephemeral })
            }
        },
        adReply: {
            async value(jid, text, title = '', body = '', buffer, source = '', quoted, options) {
                const file = buffer ? await conn.getFile(buffer, true) : { data: undefined }
                const data = file.data
                return conn.sendMessage(jid, { text: text, 
                    contextInfo: {
                        mentionedJid: await conn.parseMention(text, jid),
                        externalAdReply: {
                            showAdAttribution: true,
                            mediaType: 1,
                            title: title,
                            body: body,
                            thumbnail: data,
                            renderLargerThumbnail: true,
                            mediaUrl: global.hwaifu,
                            sourceUrl: source
                        }
                    }
                }, { quoted: quoted, ...options, ...ephemeral })
            },
            enumerable: true
        },
        preSudo: {
            async value(text, who, m, chatupdate = {}) {
                if (!m?.chat || !who) throw new TypeError('Parameter preSudo tidak lengkap')
                let messages = await generateWAMessage( m.chat, { text, mentions: await conn.parseMention(text, m.chat) }, { userJid: who, quoted: m.quoted && m.quoted.fakeObj })
                messages.key.fromMe = areJidsSameUser(who, conn.user.jid)
                messages.key.id = m.key?.id || messages.key.id
                messages.pushName = m.name
                if (m.isGroup) messages.key.participant = messages.participant = who
                    let msg = { ...chatupdate, messages: [proto.WebMessageInfo.fromObject(messages)].map((v) => ((v.conn = this), v)), type: "append" }
                return msg
            }
        },
        sendReact: {
            async value(jid, text, key) {
                return conn.sendMessage(jid, { react: { text: text, key: key } });
            }
        },
        delay: {
           async value (ms) {
                return new Promise((resolve, reject) => setTimeout(resolve, ms)
     ) }
           },
        cMod: {
            /**
             * cMod
             * @param {String} jid 
             * @param {import('#rafibaileys').proto.WebMessageInfo} message 
             * @param {String} text 
             * @param {String} sender 
             * @param {*} options 
             * @returns 
             */
            value(jid, message, text = '', sender = conn.user?.jid, options = {}) {
                options = { ...(options || {}) }
                if (options.mentions && !Array.isArray(options.mentions)) options.mentions = [options.mentions]
                let copy = typeof message?.toJSON === 'function' ? message.toJSON() : JSON.parse(JSON.stringify(message || {}))
                if (!copy.message || !copy.key) throw new TypeError('Pesan tidak valid untuk cMod')
                delete copy.message.messageContextInfo
                delete copy.message.senderKeyDistributionMessage
                let mtype = Object.keys(copy.message).find(type => !['messageContextInfo', 'senderKeyDistributionMessage'].includes(type))
                if (!mtype) throw new Error('Pesan tidak memiliki tipe konten')
                let msg = copy.message
                let content = msg[mtype]
                if (typeof content === 'string') msg[mtype] = text || content
                else if (content && content.caption) content.caption = text || content.caption
                else if (content && content.text) content.text = text || content.text
                if (typeof content !== 'string') {
                    msg[mtype] = { ...content, ...options, ...ephemeral }
                    msg[mtype].contextInfo = {
                        ...(content.contextInfo || {}),
                        mentionedJid: options.mentions || content.contextInfo?.mentionedJid || []
                    }
                }
                if (copy.participant) sender = copy.participant = sender || copy.participant
                else if (copy.key.participant) sender = copy.key.participant = sender || copy.key.participant
                if (copy.key.remoteJid?.includes('@s.whatsapp.net')) sender = sender || copy.key.remoteJid
                else if (copy.key.remoteJid?.includes('@broadcast')) sender = sender || copy.key.remoteJid
                copy.key.remoteJid = jid
                copy.key.fromMe = areJidsSameUser(sender, conn.user?.jid) || false
                return proto.WebMessageInfo.fromObject(copy)
            },
            enumerable: true
        },
        copyNForward: {
            /**
             * Exact Copy Forward
             * @param {String} jid
             * @param {import('#rafibaileys').proto.WebMessageInfo} message
             * @param {Boolean|Number} forwardingScore
             * @param {Object} options
             */
            async value(jid, message, forwardingScore = true, options = {}) {
                message = proto.WebMessageInfo.fromObject(JSON.parse(JSON.stringify(message)))
                let vtype
                if (options.readViewOnce && message.message?.viewOnceMessage?.message) {
                    const viewOnce = message.message.viewOnceMessage
                    vtype = Object.keys(viewOnce.message)[0]
                    const viewContext = viewOnce.message[vtype]?.contextInfo || viewOnce.message.contextInfo || {}
                    const unwrapped = JSON.parse(JSON.stringify(viewOnce.message))
                    if (unwrapped[vtype]) {
                        delete unwrapped[vtype].viewOnce
                        unwrapped[vtype].contextInfo = { ...viewContext }
                    }
                    message.message = proto.Message.fromObject(unwrapped)
                }
                let mtype = Object.keys(message.message || {}).find(type => !['messageContextInfo', 'senderKeyDistributionMessage'].includes(type))
                if (!mtype) throw new Error('Pesan tidak memiliki konten yang dapat diteruskan')
                let m = generateForwardMessageContent(message, !!forwardingScore)
                let ctype = Object.keys(m)[0]
                if (forwardingScore && typeof forwardingScore === 'number' && forwardingScore > 1) m[ctype].contextInfo.forwardingScore += forwardingScore
                m[ctype].contextInfo = {
                    ...(message.message[mtype].contextInfo || {}),
                    ...(m[ctype].contextInfo || {})
                }
                m = generateWAMessageFromContent(jid, m, {
                    ...options,
                    userJid: conn.user.jid
                })
                await conn.relayMessage(jid, m.message, { messageId: m.key.id, additionalAttributes: { ...options } })
                return m
            },
            enumerable: true
        },
        fakeReply: {
            /**
             * Fake Replies
             * @param {String} jid
             * @param {String|Object} text
             * @param {String} fakeJid
             * @param {String} fakeText
             * @param {String} fakeGroupJid
             * @param {String} options
             */
            value(jid, text = '', fakeJid = this.user?.jid, fakeText = '', fakeGroupJid, options = {}) {
                return conn.reply(jid, text, { key: { fromMe: areJidsSameUser(fakeJid, conn.user.id), participant: fakeJid, ...(fakeGroupJid ? { remoteJid: fakeGroupJid } : {}) }, message: { conversation: fakeText }, ...options })
            }
        },
        downloadM: {
            /**
             * Download media message
             * @param {Object} m
             * @param {String} type
             * @param {fs.PathLike | fs.promises.FileHandle} saveToFile
             * @returns {Promise<fs.PathLike | fs.promises.FileHandle | Buffer>}
             */
            async value(m, type, saveToFile) {
                let filename
                if (!m || !(m.url || m.directPath)) return Buffer.alloc(0)
                const stream = await downloadContentFromMessage(m, type)
                let buffer = Buffer.from([])
                for await (const chunk of stream) {
                    buffer = Buffer.concat([buffer, chunk])
                }
                if (saveToFile) ({ filename } = await conn.getFile(buffer, true))
                return saveToFile && fs.existsSync(filename) ? filename : buffer
            },
            enumerable: true
        },
        parseMention: {
            /**
             * Parses string into mentionedJid(s)
             * @param {String} text
             * @returns {Array<String>}
             */
            value(text = '', chatJid = '') {
                const numbers = [...String(text || '').matchAll(/@([0-9]{5,16}|0)/g)].map(v => v[1])
                if (!numbers.length) return []
                const metadata = conn.chats?.[chatJid]?.metadata || {}
                const participants = Array.isArray(metadata.participants) ? metadata.participants : []
                return [...new Set(numbers.map(number => {
                    const participant = participants.find(p => {
                        const pn = p?.phoneNumber || p?.jid || (p?.id?.endsWith('@s.whatsapp.net') ? p.id : '')
                        return typeof pn === 'string' && pn.split('@')[0].split(':')[0] === number
                    })
                    if (metadata.addressingMode === 'lid' && participant?.id?.endsWith('@lid')) return participant.id
                    const pn = participant?.phoneNumber || participant?.jid || participant?.id
                    return typeof pn === 'string' && pn.endsWith('@s.whatsapp.net') ? pn : number + '@s.whatsapp.net'
                }))]
            },
            enumerable: true
        },
        
getName: {
    /**
     * Get contact name from PN/LID, group metadata and message cache.
     * @param {String} jid
     * @param {Boolean} withoutContact
     */
    value(jid = '', withoutContact = false) {
        jid = conn.decodeJid(jid || '')
        withoutContact = conn.withoutContact || withoutContact
        if (!jid) return ''

        if (jid.endsWith('@g.us')) {
            let group = conn.chats?.[jid] || {}
            if (!(group.name || group.subject)) {
                getCachedGroupMetadata(conn, jid).then(metadata => {
                    if (metadata && conn.chats?.[jid]) conn.chats[jid].metadata = metadata
                }).catch(() => {})
            }
            return group?.name || group?.subject || group?.metadata?.subject || jid
        }

        if (conn.user && areJidsSameUser(jid, conn.user.jid)) {
            const self = conn.user || {}
            return self.name || self.notify || self.verifiedName || jid.split('@')[0]
        }

        const aliases = new Set([jid])
        const addAlias = value => {
            if (typeof value === 'string' && value && !value.endsWith('@g.us')) {
                aliases.add(conn.decodeJid(value))
            }
        }

        // Resolve both directions of LID <-> PN using NodeCache.
        if (conn.isLid?.keys && conn.isLid?.get) {
            for (const lid of conn.isLid.keys()) {
                const pn = conn.isLid.get(lid)
                if (conn.decodeJid(pn) === jid) addAlias(lid)
                if (conn.decodeJid(lid) === jid) addAlias(pn)
            }
        }

        // Ask Baileys repository when the requested JID is a LID.
        if (jid.endsWith('@lid')) {
            // getName() sengaja sinkron: resolusi jaringan berjalan di latar belakang.
            // Pemanggilan tanpa await tidak lagi menghasilkan [object Promise].
            conn.getJidAsync?.(jid).then?.(pn => {
                if (pn && pn !== jid) conn.isLid?.set?.(jid, pn)
            }).catch?.(() => {})
        } else if (jid.endsWith('@s.whatsapp.net')) {
            // Also find a LID mapped to this PN.
            if (conn.isLid?.keys && conn.isLid?.get) {
                for (const lid of conn.isLid.keys()) {
                    if (conn.decodeJid(conn.isLid.get(lid)) === jid) addAlias(lid)
                }
            }
        }

        const validName = (...values) => values.find(value =>
            typeof value === 'string' && value.trim() &&
            !/^\+?\d+$/.test(value.trim()) && !value.includes('@')
        )?.trim()

        // Nama anggota baru kadang hanya tersedia di participant metadata grup,
        // bukan pada contacts.upsert. Cari berdasarkan seluruh alias PN/LID.
        if (!withoutContact) {
            for (const group of [...Object.values(conn.chats || {}), ...[...groupMetadataMemo.values()].map(entry => entry?.value)]) {
                const participants = group?.metadata?.participants || group?.participants
                if (!Array.isArray(participants)) continue
                for (const participant of participants) {
                    const participantIds = [participant?.id, participant?.jid, participant?.lid, participant?.phoneNumber]
                        .filter(value => typeof value === 'string')
                        .map(value => conn.decodeJid(value))
                    if (!participantIds.some(value => aliases.has(value))) continue
                    const name = validName(participant?.notify, participant?.pushName, participant?.name, participant?.verifiedName)
                    if (name) {
                        for (const participantId of participantIds) {
                            conn.contactNames?.set?.(participantId, name)
                            const contact = conn.chats[participantId] || (conn.chats[participantId] = { id: participantId })
                            contact.name = contact.notify = name
                        }
                        return name
                    }
                }
            }
        }

        // Prefer real contact/chat names, then names learned from messages.
        if (!withoutContact) {
            for (const id of aliases) {
                const contact = {
                    ...(conn.chats?.[id] || {}),
                    ...(conn.contacts?.[id] || {})
                }
                const name = validName(
                    contact.notify, contact.pushName, contact.name,
                    contact.verifiedName, contact.subject
                )
                if (name) return name
            }

            for (const id of aliases) {
                const name = conn.contactNames instanceof Map
                    ? conn.contactNames.get(id)
                    : conn.contactNames?.[id]
                const clean = validName(name)
                if (clean) return clean
            }
        }

        // Last chance: scan locally cached messages for the sender's pushName.
        if (!withoutContact) {
            for (const chat of Object.values(conn.chats || {})) {
                for (const message of Object.values(chat?.messages || {})) {
                    if (!message) continue
                    const sender = conn.decodeJid(
                        message.key?.participant || message.participant ||
                        (message.key?.fromMe ? conn.user?.jid : message.key?.remoteJid) || ''
                    )
                    if (!aliases.has(sender)) continue
                    const name = validName(message.pushName)
                    if (name) {
                        conn.contactNames?.set?.(sender, name)
                        const cached = conn.chats[sender] || (conn.chats[sender] = { id: sender })
                        cached.name = cached.notify = name
                        return name
                    }
                }
            }
        }

        return jid === '0@s.whatsapp.net' ? 'WhatsApp' : 'Nama belum tersedia'
    },
    enumerable: true
},

        loadMessage: {
            /**
             * 
             * @param {String} messageID 
             * @returns {import('#rafibaileys').proto.WebMessageInfo}
             */
            value(messageID, remoteJid) {
                if (!messageID) return null

                // Prioritaskan chat asal agar ID yang kebetulan sama tidak
                // mengambil pesan dari percakapan lain.
                const chatId = remoteJid ? conn.decodeJid(remoteJid) : null
                if (chatId) {
                    const messages = conn.chats?.[chatId]?.messages
                    if (messages?.[messageID]) return messages[messageID]
                    const found = Object.values(messages || {}).find(message => message?.key?.id === messageID)
                    if (found) return found
                }

                for (const chat of Object.values(conn.chats || {})) {
                    const messages = chat?.messages
                    if (!messages || typeof messages !== 'object') continue
                    if (messages[messageID]) return messages[messageID]
                    const found = Object.values(messages).find(message => message?.key?.id === messageID)
                    if (found) return found
                }
                return null
            },
            enumerable: true
        },
        relayWAMessage: {
            async value (pesanfull) {
                    if (!pesanfull?.key?.remoteJid || !pesanfull?.message) throw new TypeError('Pesan relay tidak valid')
                    if (pesanfull.message.audioMessage) {
                        await conn.sendPresenceUpdate('recording', pesanfull.key.remoteJid)
                        await conn.sendPresenceUpdate('composing', pesanfull.key.remoteJid)
                    } else {
                        await conn.sendPresenceUpdate('composing', pesanfull.key.remoteJid)
                    }
                    var mekirim = await conn.relayMessage(pesanfull.key.remoteJid, pesanfull.message, { messageId: pesanfull.key.id })
                    conn.ev.emit('messages.upsert', { messages: [pesanfull], type: 'append' });
                    return mekirim
                }
            },
        processMessageStubType: {
            /**
             * to process MessageStubType
             * @param {import('#rafibaileys').proto.WebMessageInfo} m 
             */
            async value(m) {
                if (!m.messageStubType) return
                const chat = conn.decodeJid(m.key.remoteJid || m.message?.senderKeyDistributionMessage?.groupId || '')
                if (!chat || chat === 'status@broadcast') return
                const emitGroupUpdate = (update) => {
                    conn.ev.emit('groups.update', [{ id: chat, ...update }])
                }
                switch (m.messageStubType) {
                    case WAMessageStubType.REVOKE:
                    case WAMessageStubType.GROUP_CHANGE_INVITE_LINK:
                        emitGroupUpdate({ revoke: m.messageStubParameters?.[0] })
                        break
                    case WAMessageStubType.GROUP_CHANGE_ICON:
                        emitGroupUpdate({ icon: m.messageStubParameters?.[0] })
                        break
                    default: {
                        console.log({
                            messageStubType: m.messageStubType,
                            messageStubParameters: m.messageStubParameters,
                            type: WAMessageStubType[m.messageStubType]
                        })
                        break
                    }
                }
                const isGroup = chat.endsWith('@g.us')
                if (!isGroup) return
                let chats = conn.chats[chat]
                if (!chats) chats = conn.chats[chat] = { id: chat }
                chats.isChats = true
                const metadata = await getCachedGroupMetadata(conn, chat).catch(_ => null)
                if (!metadata) return
                chats.subject = metadata.subject
                chats.metadata = metadata
            }
        },
        insertAllGroup: {
            async value() {
                const groups = await conn.groupFetchAllParticipating().catch(_ => null) || {}
                for (const group in groups) conn.chats[group] = { ...(conn.chats[group] || {}), id: group, subject: groups[group].subject, isChats: true, metadata: groups[group] }
                return conn.chats
            },
        },
        pushMessage: {
            /**
             * Cache pesan masuk, quoted message, nama kontak dan metadata grup.
             * @param {import('#rafibaileys').proto.WebMessageInfo|import('#rafibaileys').proto.WebMessageInfo[]} m
             */
            async value(m) {
                if (!m) return
                if (!Array.isArray(m)) m = [m]

                conn.chats ||= {}
                conn.contacts ||= {}
                if (!(conn.contactNames instanceof Map)) conn.contactNames = new Map()

                const ownJid = conn.decodeJid(conn.user?.jid || conn.user?.id || '')
                const trimCache = (messages, max = 40, keep = 30) => {
                    const entries = Object.entries(messages || {})
                    return entries.length > max
                        ? Object.fromEntries(entries.slice(-keep))
                        : (messages || {})
                }
                const saveName = (jid, name) => {
                    if (!jid || typeof name !== 'string') return
                    name = name.trim()
                    if (!name || /^\+?\d+$/.test(name) || name.includes('@')) return
                    jid = conn.decodeJid(jid)
                    if (!jid) return
                    const contact = conn.chats[jid] ||= { id: jid }
                    contact.name = contact.notify = name
                    conn.contactNames.set(jid, name)

                    // Mapping NodeCache menyimpan arah LID -> PN.
                    if (jid.endsWith('@lid')) {
                        const pn = conn.isLid?.get?.(jid)
                        if (typeof pn === 'string' && pn.endsWith('@s.whatsapp.net')) {
                            const pnContact = conn.chats[pn] ||= { id: pn }
                            pnContact.name = pnContact.notify = name
                            conn.contactNames.set(pn, name)
                        }
                    }
                }

                for (const message of m) {
                    try {
                        if (!message?.key) continue

                        if (
                            message.messageStubType &&
                            message.messageStubType !== WAMessageStubType.CIPHERTEXT &&
                            typeof conn.processMessageStubType === 'function'
                        ) {
                            await conn.processMessageStubType(message).catch(console.error)
                        }

                        const content = message.message || {}
                        const mtype = Object.keys(content).find(type => ![
                            'senderKeyDistributionMessage', 'messageContextInfo'
                        ].includes(type))

                        const chat = conn.decodeJid(
                            message.key.remoteJid || content.senderKeyDistributionMessage?.groupId || ''
                        )
                        if (!chat || chat === 'status@broadcast') continue

                        const isGroup = chat.endsWith('@g.us')
                        const pushName = typeof message.pushName === 'string' ? message.pushName.trim() : ''

                        // Simpan quoted message pada cache chat asal, bukan cache participant.
                        const context = mtype ? content[mtype]?.contextInfo : null
                        if (context?.quotedMessage && context.stanzaId) {
                            try {
                                const remoteJid = conn.decodeJid(context.remoteJid || chat)
                                const participant = context.participant
                                    ? conn.decodeJid(context.participant)
                                    : undefined
                                const quoted = JSON.parse(JSON.stringify(context.quotedMessage))
                                const qType = Object.keys(quoted).find(type => ![
                                    'messageContextInfo', 'senderKeyDistributionMessage'
                                ].includes(type))

                                if (remoteJid && remoteJid !== 'status@broadcast' && qType) {
                                    if (qType === 'conversation') {
                                        quoted.extendedTextMessage = { text: quoted.conversation }
                                        delete quoted.conversation
                                    }
                                    const normalizedType = qType === 'conversation' ? 'extendedTextMessage' : qType
                                    if (quoted[normalizedType] && typeof quoted[normalizedType] === 'object') {
                                        quoted[normalizedType].contextInfo ||= {}
                                        quoted[normalizedType].contextInfo.mentionedJid =
                                            context.mentionedJid || quoted[normalizedType].contextInfo.mentionedJid || []
                                    }

                                    const qIsGroup = remoteJid.endsWith('@g.us')
                                    const qFromMe = Boolean(
                                        ownJid && (participant
                                            ? areJidsSameUser(participant, ownJid)
                                            : areJidsSameUser(remoteJid, ownJid))
                                    )
                                    const qMessage = {
                                        key: {
                                            remoteJid,
                                            fromMe: qFromMe,
                                            id: context.stanzaId,
                                            ...(participant ? { participant } : {})
                                        },
                                        message: quoted,
                                        ...(qIsGroup && participant ? { participant } : {})
                                    }
                                    const qChat = conn.chats[remoteJid] ||= {
                                        id: remoteJid,
                                        isChats: !qIsGroup
                                    }
                                    qChat.messages ||= {}
                                    if (!qChat.messages[context.stanzaId]) {
                                        qChat.messages[context.stanzaId] = qMessage
                                        qChat.messages = trimCache(qChat.messages)
                                    }
                                }
                            } catch (error) {
                                console.error('[pushMessage:quoted]', error)
                            }
                        }

                        let chats = conn.chats[chat]
                        if (!chats) {
                            if (isGroup && typeof conn.insertAllGroup === 'function') {
                                await conn.insertAllGroup().catch(console.error)
                            }
                            chats = conn.chats[chat] ||= { id: chat, isChats: true }
                        }
                        chats.id = chat
                        chats.isChats = true

                        let sender = chat
                        if (isGroup) {
                            if (!chats.subject || !chats.metadata) {
                                const metadata = await getCachedGroupMetadata(conn, chat).catch(() => null)
                                if (metadata) {
                                    chats.subject ||= metadata.subject || ''
                                    chats.metadata ||= metadata
                                }
                            }
                            sender = conn.decodeJid(
                                message.key.fromMe
                                    ? ownJid
                                    : message.participant || message.key.participant || chat
                            ) || chat
                            if (sender !== chat && pushName) saveName(sender, pushName)
                        } else if (pushName) {
                            saveName(chat, pushName)
                        }

                        if (!mtype || mtype === 'protocolMessage') continue
                        if (message.messageStubType === WAMessageStubType.CIPHERTEXT) continue
                        if (!message.key.id || !message.message) continue

                        // Cache pesan masuk maupun pesan bot sendiri agar
                        // callback getMessage Baileys dapat memulihkan keduanya.
                        const stored = JSON.parse(JSON.stringify(message))
                        if (stored.message) {
                            delete stored.message.messageContextInfo
                            delete stored.message.senderKeyDistributionMessage
                        }
                        chats.messages ||= {}
                        chats.messages[message.key.id] = stored
                        chats.messages = trimCache(chats.messages)
                    } catch (error) {
                        console.error('[pushMessage]', error)
                    }
                }
            }
        },
        serializeM: {
            /**
             * Serialize Message, so it easier to manipulate
             * @param {import('#rafibaileys').proto.WebMessageInfo} m
             */
            value(m) {
                return smsg(conn, m)
            }
        },
        ...(typeof conn.chatRead !== 'function' ? {
        chatRead: {
                        /**
                 * Read message
                 * @param {String} jid 
                 * @param {String|undefined|null} participant 
                 * @param {String} messageID 
                 */
                
           value(jid, participant = conn.user?.jid, messageID) {
                  if (!jid || !messageID) return Promise.resolve(false)
                  return conn.sendReadReceipt(jid, participant, [messageID])
                },
                  enumerable: true
             }
        } : {}),
        ...(typeof conn.setStatus !== 'function' ? {
            setStatus: {
                /**
                 * setStatus bot
                 * @param {String} status 
                 */
                value(status) {
                    return conn.query({
                        tag: 'iq',
                        attrs: {
                            to: 's.whatsapp.net',
                            type: 'set',
                            xmlns: 'status',
                        },
                        content: [
                            {
                                tag: 'status',
                                attrs: {},
                                content: Buffer.from(status, 'utf-8')
                            }
                        ]
                    })
                },
                enumerable: true
            }
        } : {})
    })
    if (sock.user?.id) sock.user.jid = sock.decodeJid(sock.user.id)
    store.bind(sock)
    return sock
}
/**
 * Serialize Message
 * @param {ReturnType<typeof makeWASocket>} conn 
 * @param {import('#rafibaileys').proto.WebMessageInfo} m 
 * @param {Boolean} hasParent 
 */
export function smsg(conn, m, hasParent) {
    if (!m) return m
    // Pesan private sering tiba dalam pembungkus ephemeral/view-once.
    // Buka wrapper sebelum membaca mtype/text agar handler command menerima isi aslinya.
    if (m.message) {
        const unwrapped = extractMessageContent(m.message)
        if (unwrapped && typeof unwrapped === 'object') m.message = unwrapped
    }
    /**
     * @type {import('#rafibaileys').proto.WebMessageInfo}
     */
    let M = proto.WebMessageInfo
    m = M.fromObject(m)
    m.conn = conn
    let protocolMessageKey
    if (m.message) {
        if (m.mtype == 'protocolMessage' && m.msg?.key) {
            protocolMessageKey = m.msg.key
            if (protocolMessageKey.remoteJid == 'status@broadcast') protocolMessageKey.remoteJid = m.chat
            if (!protocolMessageKey.participant || protocolMessageKey.participant == 'status_me') protocolMessageKey.participant = m.sender
            protocolMessageKey.fromMe = conn.decodeJid(protocolMessageKey.participant) === conn.decodeJid(conn.user?.id || conn.user?.jid || '')
            if (!protocolMessageKey.fromMe && protocolMessageKey.remoteJid === conn.decodeJid(conn.user?.id || conn.user?.jid || '')) protocolMessageKey.remoteJid = m.sender
        }
        if (m.quoted) if (!m.quoted.mediaMessage) delete m.quoted.download
    }
    if (!m.mediaMessage) delete m.download

    try {
        if (protocolMessageKey && m.mtype == 'protocolMessage') conn.ev.emit('message.delete', protocolMessageKey)
    } catch (e) {
        console.error(e)
    }
    return m
}

// https://github.com/Nurutomo/wabot-aq/issues/490
export function serialize() {
    const MediaType = ['imageMessage', 'videoMessage', 'audioMessage', 'stickerMessage', 'documentMessage']
    return Object.defineProperties(proto.WebMessageInfo.prototype, {
        conn: {
            value: undefined,
            enumerable: false,
            writable: true
        },
        id: {
            get() {
                return this.key?.id
            }
        },
        isBaileys: {
            get() {
                return this.id?.startsWith('3EB0') && this.id?.length === 22
            },
            enumerable: true
        },
        chat: {
            get() {
                const senderKeyDistributionMessage = this.message?.senderKeyDistributionMessage?.groupId
                const jid = this.key?.remoteJid ||
                    (senderKeyDistributionMessage && senderKeyDistributionMessage !== 'status@broadcast') || ''
                return this.conn?.decodeJid?.(jid) || jid
            }
        },
        isGroup: {
            get() {
                return this.chat.endsWith('@g.us')
            },
            enumerable: true
        },
        sender: {
            get() {
                const raw = this.key?.fromMe
                    ? (this.conn?.user?.jid || this.conn?.user?.id || '')
                    : (this.participant || this.key?.participant || this.key?.remoteJid || this.chat || '')
                return this.conn?.getJid?.(raw) || this.conn?.decodeJid?.(raw) || raw
            },
            enumerable: true
        },
        fromMe: {
            get() {
                return this.key?.fromMe || areJidsSameUser(this.conn?.user.jid, this.sender) || false
            }
        },
        mtype: {
            get() {
                if (!this.message) return ''
                const type = Object.keys(this.message)
                return (!['senderKeyDistributionMessage', 'messageContextInfo'].includes(type[0]) && type[0]) || // Sometimes message in the front
                    (type.length >= 3 && type[1] !== 'messageContextInfo' && type[1]) || // Sometimes message in midle if mtype length is greater than or equal to 3
                    type[type.length - 1] // common case
            },
            enumerable: true
        },
        msg: {
            get() {
                if (!this.message) return null
                return this.message[this.mtype]
            }
        },
        mediaMessage: {
            get() {
                if (!this.message) return null
                const Message = ((this.msg?.url || this.msg?.directPath) ? { ...this.message } : extractMessageContent(this.message)) || null
                if (!Message) return null
                const mtype = Object.keys(Message)[0]
                return MediaType.includes(mtype) ? Message : null
            },
            enumerable: true
        },
        
        mediaType: {
            get() {
                let message
                if (!(message = this.mediaMessage)) return null
                return Object.keys(message)[0]
            },
            enumerable: true,
        },
        quoted: {
            get() {
                /**
                 * @type {ReturnType<typeof makeWASocket>}
                 */
                const self = this
                const msg = self.msg
                const contextInfo = msg?.contextInfo
                const quoted = contextInfo?.quotedMessage
                if (!msg || !contextInfo || !quoted) return null

                // Quoted payload tidak membawa pushName pengirim asal.
                // Ambil dari pesan asli yang tersimpan di store/cache bila tersedia.
                try {
                    const original = self.conn?.loadMessage?.(contextInfo.stanzaId)
                    const originalName = typeof original?.pushName === 'string'
                        ? original.pushName.trim()
                        : ''
                    const originalSender = self.conn?.decodeJid?.(
                        original?.key?.participant || original?.participant || contextInfo.participant || ''
                    )
                    if (originalName && !/^\+?\d+$/.test(originalName) && !originalName.includes('@') && originalSender) {
                        self.conn.contactNames ||= new Map()
                        self.conn.contactNames.set(originalSender, originalName)
                        const originalChat = self.conn.chats?.[originalSender] || (self.conn.chats[originalSender] = { id: originalSender })
                        originalChat.name = originalChat.notify = originalName

                        const mappedPN = originalSender.endsWith('@lid')
                            ? self.conn.isLid?.get?.(originalSender)
                            : null
                        if (mappedPN) {
                            self.conn.contactNames.set(mappedPN, originalName)
                            const pnChat = self.conn.chats[mappedPN] || (self.conn.chats[mappedPN] = { id: mappedPN })
                            pnChat.name = pnChat.notify = originalName
                        }
                    }
                } catch (e) {
                    console.log('[QUOTED NAME CACHE]', e.message)
                }

                const type = Object.keys(quoted || {}).find(type => !['messageContextInfo', 'senderKeyDistributionMessage'].includes(type))
                if (!type) return null
                let q = quoted[type]
                const text = typeof q === 'string' ? q : q.text
                return Object.defineProperties(JSON.parse(JSON.stringify(typeof q === 'string' ? { text: q } : q)), {
                    mtype: {
                        get() {
                            return type
                        },
                        enumerable: true
                    },
                    mediaMessage: {
                        get() {
                            const Message = ((q.url || q.directPath) ? { ...quoted } : extractMessageContent(quoted)) || null
                            if (!Message) return null
                            const mtype = Object.keys(Message)[0]
                            return MediaType.includes(mtype) ? Message : null
                        },
                        enumerable: true
                    },
                    mediaType: {
                        get() {
                            let message
                            if (!(message = this.mediaMessage)) return null
                            return Object.keys(message)[0]
                        },
                        enumerable: true,
                    },
                    id: {
                        get() {
                            return contextInfo.stanzaId
                        },
                        enumerable: true
                    },
                    chat: {
                        get() {
                            const jid = contextInfo.remoteJid || self.chat
                            return self.conn?.decodeJid?.(jid) || jid
                        },
                        enumerable: true
                    },
                    isBaileys: {
                        get() {
                            return this.id?.startsWith('3EB0') && this.id?.length === 22
                        },
                        enumerable: true
                    },
                    sender: {
                        get() {
                            const original = self.conn?.loadMessage?.(contextInfo.stanzaId, contextInfo.remoteJid)
                            const raw = original?.key?.fromMe
                                ? (self.conn?.user?.jid || self.conn?.user?.id)
                                : (original?.key?.participant || original?.participant ||
                                    contextInfo.participant || original?.key?.remoteJid ||
                                    (self.fromMe ? self.conn?.user?.jid : self.sender))
                            return (self.conn?.getJid?.(raw) || self.conn?.decodeJid?.(raw) || raw || '')
                        },
                        enumerable: true
                    },
                    fromMe: {
                        get() {
                            return areJidsSameUser(this.sender, self.conn?.user?.jid)
                        },
                        enumerable: true,
                    },
                    text: {
                        get() {
                            return text || this.caption || this.contentText || this.selectedDisplayText || ''
                        },
                        enumerable: true
                    },
                    mentionedJid: {
                        get() {
                            return (q.contextInfo?.mentionedJid || []).filter(jid => typeof jid === 'string' && jid).map(jid => self.conn?.getJid?.(jid) || self.conn?.decodeJid?.(jid) || jid)
                        },
                        enumerable: true
                    },
                    name: {
                        get() {
                            const sender = this.sender
                            if (!sender) return null
                            return self.conn?.contactNames?.get?.(sender) ||
                                self.conn?.chats?.[sender]?.name ||
                                self.conn?.contacts?.[sender]?.notify ||
                                'Nama belum tersedia'
                        },
                        enumerable: true

                    },
                    vM: {
                        get() {
                            return proto.WebMessageInfo.fromObject({
                                key: {
                                    fromMe: this.fromMe,
                                    remoteJid: this.chat,
                                    id: this.id
                                },
                                message: quoted,
                                ...(self.isGroup ? { participant: this.sender } : {})
                            })
                        }
                    },
                    fakeObj: {
                        get() {
                            return this.vM
                        }
                    },
                    download: {
                        value(saveToFile = false) {
                            const mtype = this.mediaType
                            return self.conn?.downloadM(this.mediaMessage[mtype], mtype.replace(/message/i, ''), saveToFile)
                        },
                        enumerable: true,
                        configurable: true,
                    },
                    reply: {
                        /**
                         * Reply to quoted message
                         * @param {String|Object} text
                         * @param {String|false} chatId
                         * @param {Object} options
                         */
                        value(text, chatId, options) {
                            return self.conn?.reply(chatId ? chatId : this.chat, text, this.vM, options)
                        },
                        enumerable: true,
                    },
                    copy: {
                        /**
                         * Copy quoted message
                         */
                        value() {
                            const M = proto.WebMessageInfo
                            return smsg(self.conn, M.fromObject(M.toObject(this.vM)))
                        },
                        enumerable: true,
                    },
                    forward: {
                        /**
                         * Forward quoted message
                         * @param {String} jid
                         *  @param {Boolean} forceForward
                         */
                        value(jid, force = false, options) {
                            return self.conn?.sendMessage(jid, {
                                forward: this.vM, force, ...options
                            }, { ...options })
                        },
                        enumerable: true,
                    },
                    copyNForward: {
                        /**
                         * Exact Forward quoted message
                         * @param {String} jid
                         * @param {Boolean|Number} forceForward
                         * @param {Object} options
                         */
                        value(jid, forceForward = false, options) {
                            return self.conn?.copyNForward(jid, this.vM, forceForward, options)
                        },
                        enumerable: true,

                    },
                    cMod: {
                        /**
                         * Modify quoted Message
                         * @param {String} jid
                         * @param {String} text
                         * @param {String} sender
                         * @param {Object} options
                         */
                        value(jid, text = '', sender = this.sender, options = {}) {
                            return self.conn?.cMod(jid, this.vM, text, sender, options)
                        },
                        enumerable: true,

                    },
                    delete: {
                        /**
                         * Delete quoted message
                         */
                        value() {
                            return self.conn?.sendMessage(this.chat, { delete: this.vM.key })
                        },
                        enumerable: true,

                    }
                })
            },
            enumerable: true
        },
        _text: {
            value: null,
            writable: true,
        },
        text: {
            get() {
                const msg = this.msg
                const text = (typeof msg === 'string' ? msg : msg?.text) || msg?.caption || msg?.contentText || ''
                return typeof this._text === 'string' ? this._text : '' || (typeof text === 'string' ? text : (
                    text?.selectedDisplayText ||
                    text?.hydratedTemplate?.hydratedContentText ||
                    text
                )) || ''
            },
            set(str) {
                return this._text = str
            },
            enumerable: true
        },
        mentionedJid: {
            get() {
                return (this.msg?.contextInfo?.mentionedJid || []).filter(jid => typeof jid === 'string' && jid).map(jid => this.conn?.getJid?.(jid) || this.conn?.decodeJid?.(jid) || jid)
            },
            enumerable: true
        },
        name: {
            get() {
                const pushName = typeof this.pushName === 'string' ? this.pushName.trim() : ''
                if (pushName && !/^\+?\d+$/.test(pushName)) return pushName
                const sender = this.sender
                return this.conn?.contactNames?.get?.(sender) ||
                    this.conn?.chats?.[sender]?.name ||
                    this.conn?.contacts?.[sender]?.notify ||
                    (sender ? 'Nama belum tersedia' : '')
            },
            enumerable: true
        },
        download: {
            value(saveToFile = false) {
                const mtype = this.mediaType
                return this.mediaMessage && mtype ? this.conn?.downloadM(this.mediaMessage[mtype], mtype.replace(/message/i, ''), saveToFile) : Buffer.alloc(0)
            },
            enumerable: true,
            configurable: true
        },
        reply: {
            value(text, chatId, options) {
                return this.conn?.reply(chatId ? chatId : this.chat, text, this, options)
            }
        },
        copy: {
            value() {
                const M = proto.WebMessageInfo
                return smsg(this.conn, M.fromObject(M.toObject(this)))
            },
            enumerable: true
        },
        forward: {
            value(jid, force = false, options = {}) {
                return this.conn?.sendMessage(jid, {
                    forward: this, force, ...options
                }, { ...options })
            },
            enumerable: true
        },
        copyNForward: {
            value(jid, forceForward = false, options = {}) {
                return this.conn?.copyNForward(jid, this, forceForward, options)
            },
            enumerable: true
        },
        cMod: {
            value(jid, text = '', sender = this.sender, options = {}) {
                return this.conn?.cMod(jid, this, text, sender, options)
            },
            enumerable: true
        },
        getQuotedObj: {
            value() {
                if (!this.quoted?.id) return null
                const source = this.conn?.loadMessage(this.quoted.id) || this.quoted.vM
                if (!source) return null
                const q = proto.WebMessageInfo.fromObject(source)
                return smsg(this.conn, q)
            },
            enumerable: true
        },
        getQuotedMessage: {
            get() {
                return this.getQuotedObj
            }
        },
        delete: {
            value() {
                return this.conn?.sendMessage(this.chat, { delete: this.key })
            },
            enumerable: true
        }
    })
}

export function logic(check, inp, out) {
    if (inp.length !== out.length) throw new Error('Input and Output must have same length')
    for (let i in inp) if (util.isDeepStrictEqual(check, inp[i])) return out[i]
    return null
}

export function protoType() {
    Buffer.prototype.toArrayBuffer = function toArrayBufferV2() {
        const ab = new ArrayBuffer(this.length);
        const view = new Uint8Array(ab);
        for (let i = 0; i < this.length; ++i) {
            view[i] = this[i];
        }
        return ab;
    }
    /**
     * @returns {ArrayBuffer}
     */
    Buffer.prototype.toArrayBufferV2 = function toArrayBuffer() {
        return this.buffer.slice(this.byteOffset, this.byteOffset + this.byteLength)
    }
    /**
     * @returns {Buffer}
     */
    ArrayBuffer.prototype.toBuffer = function toBuffer() {
        return Buffer.from(new Uint8Array(this))
    }
    // /**
    //  * @returns {String}
    //  */
    // Buffer.prototype.toUtilFormat = ArrayBuffer.prototype.toUtilFormat = Object.prototype.toUtilFormat = Array.prototype.toUtilFormat = function toUtilFormat() {
    //     return util.format(this)
    // }
    Uint8Array.prototype.getFileType = ArrayBuffer.prototype.getFileType = Buffer.prototype.getFileType = async function getFileType() {
        return await fileTypeFromBuffer(this)
    }
    /**
     * @returns {Boolean}
     */
    String.prototype.isNumber = Number.prototype.isNumber = isNumber
    /**
     * 
     * @returns {String}
     */
    String.prototype.capitalize = function capitalize() {
        return this.charAt(0).toUpperCase() + this.slice(1, this.length)
    }
    /**
     * @returns {String}
     */
    String.prototype.capitalizeV2 = function capitalizeV2() {
        const str = this.split(' ')
        return str.map(v => v.capitalize()).join(' ')
    }
    String.prototype.decodeJid = function decodeJid() {
        if (typeof this !== 'string') return this
        if (/:\d+@/gi.test(this)) {
            const decode = jidDecode(this) || {}
            return (decode.user && decode.server && decode.user + '@' + decode.server || this).trim()
        } else return this.trim()
    }
    /**
     * number must be milliseconds
     * @returns {string}
     */
    Number.prototype.toTimeString = function toTimeString() {
        // const milliseconds = this % 1000
        const seconds = Math.floor((this / 1000) % 60)
        const minutes = Math.floor((this / (60 * 1000)) % 60)
        const hours = Math.floor((this / (60 * 60 * 1000)) % 24)
        const days = Math.floor((this / (24 * 60 * 60 * 1000)))
        return (
            (days ? `${days} day(s) ` : '') +
            (hours ? `${hours} hour(s) ` : '') +
            (minutes ? `${minutes} minute(s) ` : '') +
            (seconds ? `${seconds} second(s)` : '')
        ).trim()
    }
    Number.prototype.getRandom = String.prototype.getRandom = Array.prototype.getRandom = getRandom
}

function isURL(string) {
	try {
		new URL(string);
		return true;
	} catch (err) {
		return false;
	}
}

function isNumber() {
    const int = parseInt(this)
    return typeof int === 'number' && !isNaN(int)
}

function getRandom() {
    if (Array.isArray(this) || this instanceof String) return this[Math.floor(Math.random() * this.length)]
    return Math.floor(Math.random() * this)
}


/**
 * ??
 * @link https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/Nullish_coalescing_operator
 * @returns {boolean}
 */
function nullish(args) {
    return !(args !== null && args !== undefined)
}

/*let file = global.__filename(import.meta.url, true)
watchFile(file, async () => {
    unwatchFile(file)
    console.log(chalk.redBright("Memperbarui 'Simple.js'"))
})*/
// TypeError: Cannot read properties of null (reading 'user')
//     at WebMessageInfo.get (file:///home/container/lib/120363042986874411@g.us.js:888:70)
//     at Object.value (file:///home/container/lib/simple.js:731:61)
//     at Object.handler (file:///home/container/handler.js?update=1646537086773:18:10)
//     at EventEmitter.emit (node:events:532:35)
//     at Object.all (file:///home/container/plugins/_templateResponse.js?update=1646538543307:79:13)
//     at async Object.handler (file:///home/container/handler.js?update=1646537086773:346:21)