export async function before(m, {conn, text, usedPrefix }) {
    let user = db.data.users[m.sender]
    let name = conn.getName(m.sender)
    let chat = db.data.chats[m.chat]
    let bot = global.db.data.settings[conn.user.jid] || {}
    let tampilan = 'https://e.top4top.io/p_3361aoc051.jpg'
   if (bot.antiSpam) {
    if ((m.chat.endsWith('broadcast') || m.fromMe) && !m.message && !chat.isBanned) return
    if (!m.text.startsWith(usedPrefix)) return
    if (user.banned) return
    this.spam = this.spam ? this.spam: {}
    if (m.sender in this.spam) {
            this.spam[m.sender].count++
            if (m.messageTimestamp.toNumber() - this.spam[m.sender].lastspam >= 5) {
                if (this.spam[m.sender].count >= 5) {
                    user.banned = true
                    let tooxic = `Kak ${name} Terdeteksi Spam Bot\nJeda Dikit Kak Per command nya`
                    replyt(tooxic, m.chat, m)
                    var detik = 10000 * 1
                    var now = new Date() * 1
                    if (now < user.lastBanned) user.lastBanned += detik
                    else user.lastBanned = now + detik
                }
                this.spam[m.sender].count = 0
                this.spam[m.sender].lastspam = m.messageTimestamp.toNumber()
            }
    } else
        this.spam[m.sender] = {
        jid: m.sender,
        count: 0,
        lastspam: 0
    }
}
}

function pickRandom(list) {
  return list[Math.floor(list.length * Math.random())]
}