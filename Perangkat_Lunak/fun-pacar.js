let handler = async (m, { conn, usedPrefix, command, text }) => {
    let user = global.db.data.users
    if (user[m.sender].pacar == "") return replyt("Kamu tidak memiliki pacar", m.chat, m)
    let date = await dateTime(user[m.sender].pacaranTime)
    let thumb = 'https://akcdn.detik.net.id/visual/2016/09/20/34ce7ca9-7652-4631-a37e-459e465d824c_169.jpg?w=400&q=90'
    let caption = `Kamu sudah perpacaran dengan @${user[m.sender].pacar.split("@")[0]} sejak *${date}*`
    await replygambarlink(caption, m.chat, thumb)
}
handler.help = ["pacar"]
handler.tags = ["fun"]
handler.command = /^(pacar)$/i
handler.daftar = true
export default handler

function dateTime(timestamp) {
	const dateReg = new Date(timestamp)
    const options = { year: 'numeric', month: 'long', day: 'numeric' };
    const formattedDate = dateReg.toLocaleDateString('id-ID', options);
    return formattedDate
}