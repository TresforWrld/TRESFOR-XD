/* TRESFOR-XD | lib/noLinks.js - removes every link from outgoing text/captions. */
const URL_RE = /(?:https?:\/\/|ftp:\/\/|www\.)[^\s<>"')\]]*/gi;

function stripLinks(text) {
    return String(text)
        .replace(URL_RE, '')
        .replace(/^[ \t]*(?:✩ )?[↳🔗][ \t]*(?:Link:)?[ \t]*(?:\n|$)/gmu, '')
        .replace(/[ \t]+$/gm, '');
}

// A light stand-in for the socket whose messages can never contain links.
function noLinkSock(sock) {
    if (!sock) return sock;
    return {
        user: sock.user,
        waUploadToServer: sock.waUploadToServer,
        relayMessage: (...a) => sock.relayMessage(...a),
        groupMetadata: (...a) => sock.groupMetadata(...a),
        sendMessage: (jid, content, options) => {
            const clean = { ...content };
            for (const k of ['text', 'caption']) {
                if (typeof clean[k] === 'string') clean[k] = stripLinks(clean[k]);
            }
            return sock.sendMessage(jid, clean, options);
        }
    };
}

const guard = (fn) => (sock, ...rest) => fn(noLinkSock(sock), ...rest);

module.exports = { stripLinks, noLinkSock, guard };
