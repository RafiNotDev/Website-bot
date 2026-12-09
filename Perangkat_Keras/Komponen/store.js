/**
 * Penyimpanan ringan untuk cache chat, kontak, metadata grup, dan presence.
 * Kompatibel dengan payload event Baileys yang berbentuk array maupun object.
 */
function bind(conn) {
    if (!conn || !conn.ev || typeof conn.ev.on !== 'function') {
        throw new TypeError('store.bind membutuhkan koneksi Baileys dengan conn.ev.on')
    }

    conn.chats ||= {}
    conn.contacts ||= {}

    const decode = (jid) => {
        if (!jid || typeof jid !== 'string') return jid || null
        try {
            return typeof conn.decodeJid === 'function' ? conn.decodeJid(jid) : jid
        } catch {
            return jid
        }
    }

    const asArray = (value) => {
        if (Array.isArray(value)) return value
        if (value == null) return []
        return [value]
    }

    const getChat = (jid) => {
        if (!jid || jid === 'status@broadcast') return null
        return conn.chats[jid] ||= { id: jid }
    }

    const updateContacts = (payload) => {
        const contacts = Array.isArray(payload)
            ? payload
            : asArray(payload?.contacts ?? payload)

        for (const contact of contacts) {
            if (!contact?.id) continue
            const id = decode(contact.id)
            if (!id || id === 'status@broadcast') continue

            const isGroup = id.endsWith('@g.us')
            const previous = conn.contacts[id] || {}
            const merged = { ...previous, ...contact, id }
            conn.contacts[id] = merged

            const chat = getChat(id)
            if (!chat) continue
            Object.assign(chat, merged)

            if (isGroup) {
                const subject = contact.subject || contact.name
                if (subject) chat.subject = subject
            } else {
                const name = contact.notify || contact.pushName || contact.name || contact.verifiedName
                if (name) chat.name = name
            }
        }
    }

    const updateGroups = (payload) => {
        for (const update of asArray(payload)) {
            if (!update?.id) continue
            const id = decode(update.id)
            if (!id || !id.endsWith('@g.us')) continue

            const chat = getChat(id)
            if (!chat) continue
            chat.isChats = true
            Object.assign(chat, update, { id })
            if (update.subject) chat.subject = update.subject
        }
    }

    conn.ev.on('contacts.upsert', updateContacts)
    conn.ev.on('contacts.update', updateContacts)
    conn.ev.on('contacts.set', updateContacts)

    conn.ev.on('chats.set', async (payload = {}) => {
        for (const item of asArray(payload?.chats ?? payload)) {
            if (!item?.id) continue
            const id = decode(item.id)
            const chat = getChat(id)
            if (!chat) continue

            chat.isChats = !item.readOnly
            Object.assign(chat, item, { id })

            if (id.endsWith('@g.us') && item.name && !chat.subject) chat.subject = item.name
        }
    })

    conn.ev.on('chats.upsert', (payload) => {
        for (const item of asArray(payload)) {
            if (!item?.id) continue
            const id = decode(item.id)
            const chat = getChat(id)
            if (!chat) continue
            Object.assign(chat, item, { id, isChats: true })
            if (id.endsWith('@g.us') && item.name && !chat.subject) chat.subject = item.name
        }
    })

    conn.ev.on('chats.update', (payload) => {
        for (const update of asArray(payload)) {
            if (!update?.id) continue
            const id = decode(update.id)
            const chat = getChat(id)
            if (chat) Object.assign(chat, update, { id })
        }
    })

    conn.ev.on('groups.update', updateGroups)

    conn.ev.on('group-participants.update', async (payload = {}) => {
        const id = decode(payload.id)
        if (!id || !id.endsWith('@g.us')) return
        const chat = getChat(id)
        if (!chat) return
        chat.isChats = true

        // Metadata grup dikelola oleh wrapper socket agar tidak memicu
        // permintaan groupMetadata ganda dan terkena rate limit.
    })

    conn.ev.on('presence.update', (payload = {}) => {
        const presences = payload.presences || {}
        const sender = Object.keys(presences)[0] || payload.id
        if (!sender) return

        const senderId = decode(sender)
        const chat = getChat(senderId)
        if (chat) chat.presences = presences[sender]?.lastKnownPresence || 'composing'

        const groupId = decode(payload.id)
        if (groupId?.endsWith('@g.us')) {
            const groupChat = getChat(groupId)
            if (groupChat) groupChat.isChats = true
        }
    })

    return conn
}

export default { bind }
export { bind }
