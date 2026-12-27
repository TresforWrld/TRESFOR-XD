// Shows command names in command lists as bold sans, e.g. .𝗽𝗶𝗻𝗴
const MENU_REQUEST = /^\.\s*(help|menu|bot|list|sections|cmdsections|categories|section|sec|newcmds|new|progresscmds|pacecmds)\b/i;
const COMMAND = /(^|[\s*_~|(\[])\.([a-z0-9][a-z0-9-]*)/gim;

function bold(word) {
    return word.replace(/[A-Za-z0-9]/g, (c) => {
        const n = c.charCodeAt(0);
        if (c >= 'A' && c <= 'Z') return String.fromCodePoint(0x1D5D4 + n - 65);
        if (c >= 'a' && c <= 'z') return String.fromCodePoint(0x1D5EE + n - 97);
        return String.fromCodePoint(0x1D7EC + n - 48);
    });
}

function attachBoldCommands(sock) {
    if (!sock || sock.__boldCommands) return;
    const send = sock.sendMessage.bind(sock);

    sock.sendMessage = (jid, content, options) => {
        const quoted = options?.quoted?.message;
        const asked = quoted?.conversation || quoted?.extendedTextMessage?.text || '';
        let next = content;
        if (content?.plainText) return send(jid, next, options);

        for (const key of ['text', 'caption']) {
            const value = content?.[key];
            if (typeof value !== 'string') continue;
            const isList = MENU_REQUEST.test(asked) || (value.match(COMMAND) || []).length >= 5;
            if (isList) next = { ...next, [key]: value.replace(COMMAND, (_, before, name) => `${before}.${bold(name)}`) };
        }
        return send(jid, next, options);
    };
    sock.__boldCommands = true;
}

// Lets a copied bold command still run.
function plainIncoming(msg) {
    const m = msg?.message;
    if (m?.conversation?.startsWith('.')) m.conversation = m.conversation.normalize('NFKC');
    const ext = m?.extendedTextMessage;
    if (ext?.text?.startsWith('.')) ext.text = ext.text.normalize('NFKC');
}

module.exports = { attachBoldCommands, plainIncoming };
