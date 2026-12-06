import { createHash } from 'crypto'

let Reg = /\|?(.*)([.|] *?)([0-9]*)$/i
let handler = async function (m, { conn, text, usedPrefix }) {
    let user = await mention(true)
    let sn = createHash('md5').update(user).digest('hex').slice(0, 12)
    let caption = `Nama: @${conn.getName(user)}\nSerial Number: ${sn}`
    replybutton(caption, m.chat, m, [
    { display_text: "Salin Serial Number", copy_code: `${sn}`}])
}

handler.help = ['ceksn']
handler.tags = ['xp']
handler.command = /^(ceksn|sn|serialnumber)$/i
handler.daftar = true
export default handler