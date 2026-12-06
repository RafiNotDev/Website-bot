import { canLevelUp, xpRange } from '../Perangkat_Keras/Komponen/levelling.js'
import moment from 'moment-timezone'
import fs from "fs"

let handler = async (m, { conn }) => {
    let member = await mention(true)
    try {
        let user = global.db.data.users
        if (!canLevelUp(user[member].level, user[member].exp, 38)) {
            let { min, xp, max } = xpRange(user[member].level, 38)
            return replyt(`
Level ${user[member].level} 📊
*${user[member].exp - min} / ${xp}*
Kurang *${max - user[member].exp}* lagi! ✨
`.trim(), m.chat, m)
        }
        await conn.sendMessage(m.chat, { react: { text: '🕐', key: m.key }})
        let before = user[member].level * 1
        while (canLevelUp(user[member].level, user[member].exp, 38)) user[member].level++
        if (before !== user[member].level) {
            let str = `
*🎉 C O N G R A T S 🎉*
*${before}* ➔ *${user[member].level}* [ *${user[member].role}* ]

*Note:* _Semakin sering berinteraksi dengan bot Semakin Tinggi level kamu_
`.trim()
            let member = Object.keys(user).filter(v => user[v].level > 0).sort((a, b) => {
                const totalA = user[a].level
                const totalB = user[b].level
                return totalB - totalA;
            })
            let { min, xp, max } = xpRange(user[member].level, 38)
            const pp = await conn.profilePictureUrl(member, 'image').catch(_ => 'https://files.catbox.moe/itl427.jpg')
            const name = user[member].registered ? user[member].name: conn.getName(member)
            try {
                await replym(str, m.chat, pp, "Selamat Yah Kak🏅", "Naik Level: " + user[member].level)
            } catch (e) {
                await replym(str, m.chat, pp, "Selamat Yah Kak🏅", "Naik Level: " + user[member].level)
            }
        }
    } catch (e) {
        throw e
    } finally {
 await conn.sendMessage(m.chat, { react: { text: '✅', key: m.key }})}
}

handler.help = ['levelup']
handler.tags = ['xp']
handler.command = /^level(|up)$/i
handler.daftar = true
export default handler