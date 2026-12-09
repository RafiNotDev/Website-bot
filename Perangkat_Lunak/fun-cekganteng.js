let handler = async (m, { conn, command, text }) => {
let user = await mention(true)
  let caption = `
  *CEK KEGANTENGAN*
  

> _Nama Pasien:_ *@${user.split("@")[0]}*

> _Level:_ *${pickRandom(['4% INI MUKA ATAU SAMPAH?!','7% Serius ya,, Lu ampir mirip kayak Monyet!','12% Makin lama liat muka lo gw bisa muntah!','22% Mungkin karna lo sering liat berbuat maksiat😂','27% Keknya bakal susah dapet jodoh lu,, berdoa aja','35% Yang sabar ya ayang','41% Semoga diberkati mendapat jodoh','48% Dijamin cewek susah deketin lo','56% Lu Setengah ganteng :v','64% Cukuplah','71% Lumayan ganteng juga lu ya','1% AWOAKAK BURIQQQ!!!','77% Gak akan Salah Lagi dah mas','83% Dijamin cewek gak akan kecewa mas','89% cewek2 pasti auto salfok klo ngeliat lo!','94% AARRGGHHH!!!','100% LU EMANG COWOK TERGANTENG YANG PERNAH GW LIAT!!!'])}*
`
if (!m.isGroup) return conn.reply(m.chat, 'Fitur ini hanya bisa digunakan di dalam grup!', m)

  replyt(caption, m.chat, m)
}
handler.help = ['cekganteng']
handler.tags = ['fun']
handler.command = /^cekganteng/i

export default handler

function getRandomElement(arr) {
    return arr[Math.floor(Math.random() * arr.length)]
  }
  function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)]
}