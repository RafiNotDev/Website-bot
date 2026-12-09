import makeWASocket from './Socket/index.js';
export * from '../WAProto/index.js';
export * from './Utils/index.js';
export * from './Types/index.js';
export * from './Store/index.js';
export * from './Defaults/index.js';
export * from './WABinary/index.js';
export * from './WAM/index.js';
export * from './WAUSync/index.js';
export * from './MessageBuilder/index.js';
export * from './MessageBuilder/extras.js';
export { Dugong } from './Socket/dugong.js';
export { makeWASocket };
export default makeWASocket;
// VoIP calling stack (voice call, group call, video, screen share, audio playlist)
// Derives from ShellTear's `baileys-caller` (MIT) via @kelvdra/baileys (MIT); see NOTICE.md
export { VoipClient, ActiveCall, CallState, makeVoipClient, AudioFeeder, VideoFeeder, VIDEO_FORMAT_I420 } from './VoIP/index.js';
//# sourceMappingURL=index.js.map
