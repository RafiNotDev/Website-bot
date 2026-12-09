import fetch from 'node-fetch'
let handler = async (m, {
    conn,
    usedPrefix,
    command,
    isOwnerUtama,
    isDeveloper
}) => {
let pp = await conn.profilePictureUrl(m.sender, 'image').catch(_ => 'https://files.catbox.moe/itl427.jpg')
       if (isDeveloper || isOwnerUtama) {
        replyt(`*Waduhh*, ${isDeveloper ? `Developerku *${global.developer.nama}* Datang` : `Owner Utamaku *${setting.namaowner}* Datang`}, Ayo Tepuk Tangan Semua`, m.chat, m)
        replymusik("https://files.catbox.moe/3gn224.mp3", m.chat, m)
        }
}
handler.customPrefix = /^(hallo|cihuy|p)$/i
handler.command = new RegExp
export default handler