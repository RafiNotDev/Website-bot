import { generateWAMessageFromContent, proto } from "#rafibaileys";

const SETBOT_OPTIONS = {
  menu: {
    label: "Tampilan Menu",
    key: "menu",
    values: ["button", "teks", "gambar", "adreply"],
    title: "UBAH TAMPILAN MENU",
    section: "Pilih tampilan menu bot",
    rows: [
      ["Button", "Menu menggunakan tombol", "button"],
      ["Teks", "Menu berbentuk teks", "teks"],
      ["Gambar", "Menu menggunakan gambar", "gambar"],
      ["AdReply", "Menu menggunakan AdReply", "adreply"]
    ]
  },

  tampilan: {
    label: "Tampilan Pesan",
    key: "tampilan",
    values: ["button", "teks", "gambar", "adreply"],
    title: "UBAH TAMPILAN PESAN",
    section: "Pilih tampilan pesan bot",
    rows: [
      ["Button", "Pesan menggunakan tombol", "button"],
      ["Teks", "Pesan berbentuk teks", "teks"],
      ["Gambar", "Pesan menggunakan gambar", "gambar"],
      ["AdReply", "Pesan menggunakan AdReply", "adreply"]
    ]
  },

  musik: {
    label: "Bentuk Musik",
    key: "musik",
    values: ["document", "pesan suara", "fake saluran"],
    title: "UBAH BENTUK MUSIK",
    section: "Pilih bentuk audio bot",
    rows: [
      ["Document", "Musik berbentuk dokumen", "document"],
      ["Pesan Suara", "Musik berbentuk voice note", "pesan suara"],
      ["Fake Saluran", "Musik berbentuk fake saluran", "fake saluran"]
    ]
  }
};

function makeSelectButton(config) {
  return {
    name: "single_select",
    buttonParamsJson: JSON.stringify({
      title: config.title,
      sections: [{
        title: config.section,
        rows: config.rows.map(([title, description, value]) => ({
          title,
          description,
          id: `.setbot ${config.key} ${value}`
        }))
      }]
    })
  };
}

let handler = async (m, { conn, args = [] }) => {
  const jid = conn.user && conn.user.jid;

  if (!jid) {
    return m.reply("Koneksi bot belum siap.");
  }

  // Inisialisasi database tanpa operator ||=.
  if (!global.db) {
    return m.reply("Database bot belum tersedia.");
  }

  if (!global.db.data) {
    global.db.data = {};
  }

  if (!global.db.data.settings) {
    global.db.data.settings = {};
  }

  if (!global.db.data.settings[jid]) {
    global.db.data.settings[jid] = {
      menu: "adreply",
      tampilan: "adreply",
      musik: "fake saluran"
    };
  }

  const settings = global.db.data.settings[jid];

  const parts = args.map(value =>
    String(value).trim().toLowerCase()
  );

  const category = parts[0];
  const value = parts.slice(1).join(" ");

  // Proses perubahan pengaturan.
  if (
    category &&
    Object.prototype.hasOwnProperty.call(SETBOT_OPTIONS, category)
  ) {
    const config = SETBOT_OPTIONS[category];

    if (!value) {
      const selectMessage = generateWAMessageFromContent(
        m.chat,
        {
          viewOnceMessage: {
            message: {
              messageContextInfo: {
                deviceListMetadata: {},
                deviceListMetadataVersion: 2
              },
              interactiveMessage:
                proto.Message.InteractiveMessage.create({
                  body:
                    proto.Message.InteractiveMessage.Body.create({
                      text:
                        `Pengaturan ${config.label}\n` +
                        `Saat ini: ${settings[config.key] || "belum diatur"}`
                    }),

                  footer:
                    proto.Message.InteractiveMessage.Footer.create({
                      text:
                        (global.setting && global.setting.namabot) ||
                        "RAFIBOT"
                    }),

                  header:
                    proto.Message.InteractiveMessage.Header.create({
                      title: "PENGATURAN RAFIBOT",
                      subtitle: "Pilih salah satu pilihan",
                      hasMediaAttachment: false
                    }),

                  nativeFlowMessage:
                    proto.Message.InteractiveMessage.NativeFlowMessage.create({
                      buttons: [makeSelectButton(config)],
                      messageParamsJson: ""
                    })
                })
            }
          }
        },
        {
          userJid: jid,
          quoted: m
        }
      );

      return conn.relayMessage(
        m.chat,
        selectMessage.message,
        {
          messageId: selectMessage.key.id
        }
      );
    }

    if (!config.values.includes(value)) {
      return m.reply(
        `Pilihan ${config.label} tidak tersedia.\n` +
        `Pilihan: ${config.values.join(", ")}`
      );
    }

    settings[config.key] = value;

    return m.reply(
      `Berhasil mengubah *${config.label}* menjadi *${value}*.`
    );
  }

  if (category) {
    return m.reply(
      "Kategori tidak dikenal. Gunakan .setbot untuk membuka pengaturan."
    );
  }

  // Tampilan utama.
  const current =
    `⚙️ *PENGATURAN RAFIBOT*\n\n` +
    `• Tampilan Menu: *${settings.menu || "adreply"}*\n` +
    `• Tampilan Pesan: *${settings.tampilan || "adreply"}*\n` +
    `• Bentuk Musik: *${settings.musik || "fake saluran"}*\n\n` +
    "Pilih pengaturan yang ingin kamu ubah melalui tombol di bawah.";

  const msg = generateWAMessageFromContent(
    m.chat,
    {
      viewOnceMessage: {
        message: {
          messageContextInfo: {
            deviceListMetadata: {},
            deviceListMetadataVersion: 2
          },

          interactiveMessage:
            proto.Message.InteractiveMessage.create({

              body:
                proto.Message.InteractiveMessage.Body.create({
                  text: current
                }),

              footer:
                proto.Message.InteractiveMessage.Footer.create({
                  text:
                    (global.setting && global.setting.namabot) ||
                    "RAFIBOT"
                }),

              header:
                proto.Message.InteractiveMessage.Header.create({
                  title: "RAFIBOT SETTINGS",
                  subtitle: "Manajemen pengaturan bot",
                  hasMediaAttachment: false
                }),

              nativeFlowMessage:
                proto.Message.InteractiveMessage.NativeFlowMessage.create({
                  buttons: [
                    makeSelectButton(SETBOT_OPTIONS.menu),
                    makeSelectButton(SETBOT_OPTIONS.tampilan),
                    makeSelectButton(SETBOT_OPTIONS.musik)
                  ],
                  messageParamsJson: ""
                }),

              contextInfo: {
                mentionedJid:
                  typeof conn.parseMention === "function"
                    ? conn.parseMention(current)
                    : []
              }
            })
        }
      }
    },
    {
      userJid: jid,
      quoted: m
    }
  );

  return conn.relayMessage(
    m.chat,
    msg.message,
    {
      messageId: msg.key.id
    }
  );
};

handler.help = ["setbot"];
handler.tags = ["owner"];
handler.command = /^(setbot)$/i;
handler.owner = true;

export default handler;