let handler = async(m, { conn, command }) => {
 let bot = global.db.data.settings[conn.user.jid]

switch (command) {
case "public":
case "publik": {
if (!bot.self) return replyt("Udah Publik Dari Tadi Bang", m.chat )
    bot.self = false
  replyt(`❗*Peringatan !!*\nBot Dalam Mode Publik\nSemua Orang Bisa Akses Bot`, m.chat)
  
}
break
case "self":
case "pribadi":
case "private": {
if (bot.self) return replyt("Udah Mode Private Dari Tadi Bang", m.chat )
    bot.self = true
  replyt(`❗*Peringatan !!*\nBot Dalam Mode Private\nCuman Developer, Owner Utama, Dan Owner Pilihan Yang Bisa Pake Bot`, m.chat)
}
}
}
handler.help = ["self", "public"]
handler.tags = ["rowner"]
handler.rowner = true
handler.command = /^(self|public|publik|private|pribadi)/i
export default handler 