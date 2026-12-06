import PhoneNumber from 'awesome-phonenumber'
import { createHash } from 'crypto'

let handler = async (m, { conn, text }) => {
  function getRandomElement(arr) {
    return arr[Math.floor(Math.random() * arr.length)]
  }
  function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)]
}
let user = await mention(true)
  let caption = `
	*CEK MEMEK*
	

_Nama Pasien:_ *@${user.split("@")[0]}*
_Memeknya:_ *${pickRandom(['Putih mulus','Hitam','Pink','Pink Mulus','Hitam mulus','berjemur'])}*
_Jembutnya:_ *${pickRandom(['Lebat','Tipis','Gada Jembut', 'Bersih'])}*
_Lobangnya:_ *${pickRandom(['Perawan','Ga Perawan','Besar','Sempit'])}*
`

  if (!m.isGroup) return conn.reply(m.chat, 'Fitur ini hanya bisa digunakan di dalam grup!', m)

    await replyt(caption, m.chat, m)

handler.help = ['cekmemek']
handler.tags = ['fun']
handler.command = /^(cekmemek|cekmmk)$/i
handler.group = true
handler.daftar = true
handler.limit = 5

export default handler