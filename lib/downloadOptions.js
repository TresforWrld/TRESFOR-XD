/* ============================================================================
 * TRESFOR-XD | lib/downloadOptions.js
 * Shared helpers for media downloaders:
 *  - read the command text, a quoted (replied-to) message's text/link, and
 *    button/list/interactive selections, so ".tt <link>" and replying
 *    ".tt" to a link both work;
 *  - send a tappable option menu (WhatsApp quick-reply buttons for 2-3
 *    options, a single-select list for more, like the "Choose an option"
 *    list in official business chats) instead of asking users to type a
 *    number, with a numbered-text fallback if interactive messages fail.
 * ============================================================================ */

const { formatUniversalText, isDownloaderCommand } = require('./universalStyle');

function unwrapMessage(message) {
    let cur = message?.message;
    for (let i = 0; i < 8 && cur && typeof cur === 'object'; i++) {
        const next =
            cur.ephemeralMessage?.message ||
            cur.viewOnceMessage?.message ||
            cur.viewOnceMessageV2?.message ||
            cur.viewOnceMessageV2Extension?.message ||
            cur.deviceSentMessage?.message ||
            cur.documentWithCaptionMessage?.message ||
            cur.editedMessage?.message;
        if (!next) break;
        cur = next;
    }
    return cur || {};
}

function textFromContent(m) {
    if (!m || typeof m !== 'object') return '';
    const interactiveId = (() => {
        const params = m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
        if (!params) return '';
        try {
            return JSON.parse(params)?.id || '';
        } catch (_) {
            return '';
        }
    })();
    return String(
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        m.documentMessage?.caption ||
        m.buttonsResponseMessage?.selectedButtonId ||
        m.templateButtonReplyMessage?.selectedId ||
        m.listResponseMessage?.singleSelectReply?.selectedRowId ||
        interactiveId ||
        ''
    ).trim();
}

/** Text of the message itself (command, caption, or button/list choice id). */
function getMessageText(message) {
    return textFromContent(unwrapMessage(message));
}

function getContextInfo(message) {
    const m = unwrapMessage(message);
    for (const value of Object.values(m)) {
        if (!value || typeof value !== 'object') continue;
        if (value.contextInfo) return value.contextInfo;
        if (value.stanzaId) return value;
    }
    return null;
}

/** Text/link inside the quoted message this command replies to, if any. */
function getQuotedText(message) {
    const ctx = getContextInfo(message);
    const quoted = ctx?.quotedMessage;
    if (!quoted) return '';
    const inner = unwrapMessage({ message: quoted });
    const parts = [
        textFromContent(inner),
        inner.extendedTextMessage?.matchedText,
        inner.extendedTextMessage?.canonicalUrl,
        ctx.externalAdReply?.sourceUrl,
        inner.extendedTextMessage?.contextInfo?.externalAdReply?.sourceUrl
    ].filter(Boolean);
    return parts.join(' ').trim();
}

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;

function cleanUrl(url) {
    return String(url || '').replace(/[.,;!?]+$/, '');
}

/**
 * First URL matching `pattern` (or any URL) in the command itself,
 * falling back to the quoted message. This is what makes replying
 * ".tt" / ".fb" / ".ig" to a link work the same as ".tt <link>".
 */
function extractUrl(message, pattern = null) {
    for (const source of [getMessageText(message), getQuotedText(message)]) {
        if (!source) continue;
        const urls = source.match(URL_RE) || [];
        for (const raw of urls) {
            const url = cleanUrl(raw);
            if (!pattern || pattern.test(url)) return url;
        }
        // Bare domains without a scheme, e.g. vm.tiktok.com/abc123
        if (pattern) {
            const bare = source.match(/(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"')\]]*)?/gi) || [];
            for (const raw of bare) {
                const url = `https://${cleanUrl(raw)}`;
                if (pattern.test(url)) return url;
            }
        }
    }
    return '';
}

/**
 * Command argument: text after the command word, or, when the command
 * has no argument, the quoted message's text (reply-to-link / reply-to-title).
 */
function getCommandArg(message) {
    const text = getMessageText(message);
    const arg = text.replace(/^\S+\s*/, '').trim();
    if (arg) return arg;
    return getQuotedText(message);
}

/**
 * Numeric choice from a typed reply ("1"), a quick-reply button, or a
 * list row. Button/list ids are namespaced per flow ("tt:1", "song:2")
 * so flows never cross-trigger; `flow` restricts to that namespace.
 */
function getChoice(message, flow = null) {
    const text = getMessageText(message);
    const namespaced = text.match(/^([a-z]+):([a-z0-9]+)$/i);
    if (namespaced) {
        if (flow && namespaced[1].toLowerCase() !== flow.toLowerCase()) return '';
        return namespaced[2];
    }
    const plain = text.match(/^(30|[12][0-9]|[1-9])(?:[.)\s]|$)/);
    return plain ? plain[1] : '';
}

function getSenderId(message) {
    return message?.key?.participant || message?.participant || message?.key?.remoteJid || '';
}

function getQuotedStanzaId(message) {
    return getContextInfo(message)?.stanzaId || null;
}

/**
 * Send a tappable option menu as ONE message.
 * options: [{ id, title, description? }] — id is what comes back on tap.
 * Falls back to a numbered text menu (reply 1/2/3 still works) if the
 * interactive message cannot be built or relayed.
 * Returns the sent message (with key.id) or null.
 */
async function sendOptionMenu(sock, chatId, { text, options = [], quoted = null, buttonText = 'Choose an option', image = null, rawBody = false, hideOptionsList = false, footerText = '', plainText = false } = {}, deps = {}) {
    const opts = options.filter((o) => o && o.id && o.title).slice(0, 30);
    const numbered = opts
        .map((o) => `▸ ${o.title}${o.description ? ` — ${o.description}` : ''}`)
        .join('\n');
    // Options are listed in the body too, so the menu stays usable
    // (typed reply) even on a client that strips the buttons.
    // Interactive menus relay directly (bypass the send wrapper), so
    // infer the downloader from option ids (song:1, tt:2, movie:1...)
    // to keep the "downloaded by" footer on download flows.
    const optionCommand = String(opts[0]?.id || '').split(':')[0];
    const framed = rawBody ? String(text) : formatUniversalText(
        hideOptionsList ? String(text) : `${text}\n${numbered}`,
        { command: isDownloaderCommand(optionCommand) ? optionCommand : '' }
    );

    if (opts.length >= 1 && typeof sock?.relayMessage === 'function') {
        try {
            const baileys = deps.baileys || require('@whiskeysockets/baileys');
            const generate = deps.generateWAMessageFromContent || baileys.generateWAMessageFromContent;
            if (typeof generate !== 'function') throw new Error('interactive messages unavailable');

            const buttons = opts.length <= 3
                ? opts.map((o) => ({
                    name: 'quick_reply',
                    buttonParamsJson: JSON.stringify({
                        display_text: String(o.title).slice(0, 25),
                        id: String(o.id)
                    })
                }))
                : [{
                    name: 'single_select',
                    buttonParamsJson: JSON.stringify({
                        title: buttonText,
                        sections: Array.from(
                            { length: Math.ceil(opts.length / 10) },
                            (_, i) => ({
                                // Plain group headings ("Section 1", "Section 2", ...);
                                // the button itself keeps the descriptive label.
                                title: `Section ${i + 1}`,
                                rows: opts.slice(i * 10, i * 10 + 10).map((o) => ({
                                    title: String(o.title).slice(0, 24),
                                    description: String(o.description || '').slice(0, 72),
                                    id: String(o.id)
                                }))
                            })
                        )
                    })
                }];

            const senderJid = quoted?.key?.participant || quoted?.key?.remoteJid || null;
            // Cover photo as the interactive header image, when given.
            let header = { title: '', subtitle: '', hasMediaAttachment: false };
            if (image) {
                try {
                    const prepare = deps.prepareWAMessageMedia || baileys.prepareWAMessageMedia;
                    if (typeof prepare === 'function' && typeof sock.waUploadToServer === 'function') {
                        // WhatsApp crops selector headers to a wide banner;
                        // fit the WHOLE cover inside that ratio (blurred
                        // extension) so top/bottom are never cut off.
                        const { fitFullImage, HEADER_RATIO } = require('./fullImage');
                        const fitted = await fitFullImage(image, { targetRatio: HEADER_RATIO });
                        const media = await prepare(
                            { image: fitted?.buffer || (Buffer.isBuffer(image) ? image : { url: String(image) }),
                              ...(fitted?.width ? { width: fitted.width, height: fitted.height } : {}) },
                            { upload: sock.waUploadToServer }
                        );
                        if (media?.imageMessage) {
                            header = { title: '', subtitle: '', hasMediaAttachment: true, imageMessage: media.imageMessage };
                        }
                    }
                } catch (imgErr) {
                    console.warn('[OPTIONS] Cover image failed:', imgErr?.message || imgErr);
                }
            }
            const msg = generate(chatId, {
                viewOnceMessage: {
                    message: {
                        interactiveMessage: {
                            header,
                            body: { text: require('./snowfx').snowfxText(chatId, framed) },
                            footer: { text: String(footerText || '') },
                            nativeFlowMessage: { buttons, messageParamsJson: '' },
                            contextInfo: senderJid ? { mentionedJid: [senderJid] } : {}
                        }
                    }
                }
            }, {
                quoted: quoted || undefined,
                userJid: sock.user?.id
            });

            // The biz/native_flow node is what makes WhatsApp render
            // the buttons; without it the message is silently dropped
            // by the client (only the reaction was visible).
            await sock.relayMessage(chatId, msg.message, {
                messageId: msg.key.id,
                additionalNodes: [{
                    tag: 'biz',
                    attrs: {},
                    content: [{
                        tag: 'interactive',
                        attrs: { type: 'native_flow', v: '1' },
                        content: [{
                            tag: 'native_flow',
                            attrs: { v: '9', name: 'mixed' }
                        }]
                    }]
                }]
            });

            // Register with the reply gate so the tap is accepted as a
            // reply from the person who started this flow.
            try {
                require('./replyGate').rememberCurrent?.(msg.key.id, chatId);
            } catch (_) {}

            return msg;
        } catch (err) {
            console.warn('[OPTIONS] Interactive menu failed, falling back to text:', err?.message || err);
        }
    }

    // Text fallback (interactive unsupported/failed): always list the
    // options numbered so a typed number still selects, even when the
    // interactive body hid the list. plainText keeps business-assistant
    // fallbacks unframed like their interactive form.
    const numberedFallback = opts
        .map((o, i) => `${i + 1}. ${o.title}${o.description ? ` — ${o.description}` : ''}`)
        .join('\n');
    const fallbackText = hideOptionsList
        ? `${framed}\n\n${numberedFallback}\n\nReply with a number to select.`
        : `${framed}\nReply with a number to select.`;
    if (image) {
        try {
            return await sock.sendMessage(
                chatId,
                {
                    image: Buffer.isBuffer(image) ? image : { url: String(image) },
                    caption: fallbackText,
                    ...(plainText ? { plainText: true } : {})
                },
                quoted ? { quoted } : {}
            );
        } catch (_) {}
    }
    return sock.sendMessage(
        chatId,
        { text: fallbackText, ...(plainText ? { plainText: true } : {}) },
        quoted ? { quoted } : {}
    );
}

module.exports = {
    unwrapMessage,
    getMessageText,
    getQuotedText,
    getContextInfo,
    extractUrl,
    getCommandArg,
    getChoice,
    getSenderId,
    getQuotedStanzaId,
    sendOptionMenu
};
