const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

const NO_KEY_TEXT =
    '❌ Could not decrypt this view-once message (missing media key or expired). Reply with *.vv* to a fresh view-once message.';

// View-once media can arrive nested inside several wrappers, sometimes
// more than one at once (e.g. ephemeral -> viewOnceMessageV2 -> image).
const WRAPPER_KEYS = [
    'ephemeralMessage',
    'viewOnceMessageV2Extension',
    'viewOnceMessageV2',
    'viewOnceMessage',
    'viewOnce',
    'deviceSentMessage',
    'documentWithCaptionMessage'
];

function unwrapViewOnce(msg) {
    if (!msg || typeof msg !== 'object') return { actualMsg: {}, mtype: null };

    let container = msg;
    for (let depth = 0; depth < 8; depth++) {
        const key = WRAPPER_KEYS.find((k) => container?.[k]?.message);
        if (!key) break;
        container = container[key].message;
    }

    if (container.imageMessage) return { actualMsg: container, mtype: 'imageMessage' };
    if (container.videoMessage) return { actualMsg: container, mtype: 'videoMessage' };
    if (container.audioMessage) return { actualMsg: container, mtype: 'audioMessage' };

    return { actualMsg: container, mtype: null };
}

function logNoKey(cmd, message, ctx, mediaMsg) {
    const id = ctx?.stanzaId || message?.key?.id || 'unknown';
    const hasKey = Boolean(mediaMsg?.mediaKey);
    const hasUrl = Boolean(mediaMsg?.url || mediaMsg?.directPath);
    console.warn(`[viewOnce:${cmd}] No media key for stanza=${id} hasKey=${hasKey} hasUrl=${hasUrl}`);
}

async function streamToBuffer(stream) {
    const chunks = [];
    for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
}

async function getViewOnceMedia(ctx, actualMsg, mtype) {
    if (!actualMsg || !mtype) return null;
    const mediaMsg = actualMsg[mtype];
    if (!mediaMsg) return null;
    // A quoted view-once message often has its media key stripped; trying
    // to download it just fails slowly. Let the caller fall back to the
    // cached original, which still has the key.
    if (!mediaMsg.mediaKey || !(mediaMsg.url || mediaMsg.directPath)) return null;

    const kind = mtype.startsWith('video')
        ? 'video'
        : mtype.startsWith('audio')
            ? 'audio'
            : 'image';

    const stream = await downloadContentFromMessage(mediaMsg, kind);
    const buffer = await streamToBuffer(stream);
    if (!buffer || !buffer.length) return null;

    return {
        buffer,
        mtype,
        caption: mediaMsg.caption || '',
        ptt: Boolean(mediaMsg.ptt),
        mimetype: mediaMsg.mimetype || '',
        seconds: mediaMsg.seconds
    };
}

module.exports = {
    unwrapViewOnce,
    logNoKey,
    NO_KEY_TEXT,
    getViewOnceMedia
};
