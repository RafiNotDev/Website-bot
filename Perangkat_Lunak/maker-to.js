import axios from "axios"
import FormData from "form-data"
import fetch from "node-fetch"

async function uguu(buffer) {
  try {
    const form = new FormData()
    form.append("files[]", buffer, "image.jpg")

    const { data } = await axios.post(
      "https://uguu.se/upload",
      form,
      { headers: form.getHeaders() }
    )

    return data?.files?.[0]?.url || null
  } catch {
    return null
  }
}

let handler = async (m, { conn, command }) => {
  try {
    await react("✨", m.chat, m.key)

    let q = m.quoted ? m.quoted : m
    let mime = q.mimetype || q.msg?.mimetype || ""

    if (!mime.startsWith("image/")) {
      let list = handler.help.map(v => `.${v}`).join("\n")
      return replyt(`✨ *AI IMAGE CONVERTER*

Reply gambar dengan caption salah satu command berikut:

${list}`, m.chat, m)
    }

    let buffer = await q.download()
    if (!buffer) return replyt("❌ Gagal mengambil gambar", m.chat, m)

    let imageUrl = await uguu(buffer)
    if (!imageUrl) return replyt("❌ Upload gambar gagal", m.chat, m)

    let apiUrl = `https://api-faa.my.id/faa/${command}?url=${encodeURIComponent(imageUrl)}`
    let res = await fetch(apiUrl)

    if (!res.ok) return m.reply("❌ API error")

    let result = Buffer.from(await res.arrayBuffer())
    await replygambar(`${command} wkwkwk`, m.chat, m, result)

  } catch {
    replyt("❌ Terjadi kesalahan!", m.chat, m)
  }
}

handler.help = handler.command = [
  'tobotak','tohijab','tokacamata','tokamboja','tolego','tomonyet',
  'topacar','topeci','toputih','toreal',
  'toroblox','toroh','totato','totua','toviking',
  'tozombie','tounderground','tohitam','tosexy'
]

handler.tags = ['maker']

handler.limit = 5
export default handler