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

if (!m.isGroup) return conn.reply(m.chat, 'Fitur ini hanya bisa digunakan di dalam grup!', m)

  let caption = `
	*CEK KONTOL*


_Nama Pasien:_ *@${user.split('@')[0]}*
_Kontolnya:_ *${pickRandom(['Putih mulus','Putih','Hitam','berjemur','dekil','hitam berkarat'])}*
_Jembutnya:_ *${pickRandom(['Lebat','Tipis','Gada Jembut', 'Bersih'])}*
_Statusnya:_ *${pickRandom(['perjaka','Ga perjaka','Besar','Panjang','Disunat','Blom Disunat'])}*`


  await replyt(caption, m.chat, m)
}

handler.help = ['cekkontol']
handler.tags = ['fun']
handler.command = /^(cekkontol|cekktl|cekkon)$/i
handler.group = true
handler.daftar = true
handler.limit = 5

export default handler