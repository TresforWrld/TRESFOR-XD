// Built-in admins plus added sudo users. They work whatever the owner number is.
const fs = require('fs');
const path = require('path');

const DEFAULT_ADMINS = ['260769563483', '260777083995'];
const FILE = path.join(process.cwd(), 'data', 'sudo.json'); // data/ is never overwritten by .update

const digits = (jid) => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');

function read() {
    try {
        const d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
        return { sudo: d.sudo || [], lids: d.lids || {} };
    } catch (_) {
        return { sudo: [], lids: {} };
    }
}

function write(data) {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

// Groups identify people by LID, not phone number, so remember which is which.
const seen = new Set();
function remember(key) {
    const pairs = [
        [key?.participant, key?.participantAlt || key?.participantPn],
        [key?.remoteJid, key?.remoteJidAlt || key?.senderPn]
    ];
    for (const [a, b] of pairs) {
        const lid = [a, b].find((j) => String(j).endsWith('@lid'));
        const pn = [a, b].find((j) => String(j).endsWith('@s.whatsapp.net'));
        if (!lid || !pn) continue;
        const tag = `${digits(lid)}:${digits(pn)}`;
        if (seen.has(tag)) continue;
        seen.add(tag);
        const data = read();
        if (data.lids[digits(lid)] === digits(pn)) continue;
        data.lids[digits(lid)] = digits(pn);
        write(data);
    }
}

// Returns { number, lid } for a JID, as far as they can be resolved.
async function resolve(jid) {
    const map = global.__mainWhatsAppSock?.signalRepository?.lidMapping;
    const id = digits(jid);
    try {
        if (String(jid).endsWith('@lid')) {
            const pn = read().lids[id] || digits(await map?.getPNForLID(jid));
            return { number: pn || '', lid: id };
        }
        const lid = await map?.getLIDForPN(`${id}@s.whatsapp.net`);
        return { number: id, lid: digits(lid) };
    } catch (_) {
        return String(jid).endsWith('@lid') ? { number: '', lid: id } : { number: id, lid: '' };
    }
}

async function isAdminUser(jid) {
    if (!jid) return false;
    const who = await resolve(jid);
    const { sudo } = read();

    // People added before this fix live in the old list (lib/index.js getSudoList)
    let old = [];
    try { old = ((await require('./index').getSudoList?.()) || []).map(digits).filter(Boolean); } catch (_) {}

    const numbers = [...DEFAULT_ADMINS, ...sudo.map((s) => s.number), ...old].filter(Boolean);

    if (who.number && numbers.includes(who.number)) return true;
    if (!who.lid) return false;
    if (sudo.some((s) => s.lid === who.lid) || old.includes(who.lid)) return true;
    if (who.number) return false;

    // Phone number unknown for this LID: look up each admin's LID instead.
    for (const number of numbers) {
        if ((await resolve(`${number}@s.whatsapp.net`)).lid === who.lid) return true;
    }
    return false;
}

function wrapModule(file, wrap) {
    try {
        const full = require.resolve(file);
        const original = require(full);
        require.cache[full].exports = wrap(original);
    } catch (e) {
        console.warn(`[ADMINS] could not hook ${file}:`, e.message);
    }
}

// Call once, before main.js is loaded.
function install() {
    const lib = require('./index');
    const originalIsSudo = lib.isSudo;
    lib.isSudo = async (id) => (await isAdminUser(id)) || Boolean(await originalIsSudo?.(id));

    wrapModule('./isOwner', (original) => async (id, ...rest) =>
        (await isAdminUser(id)) || original(id, ...rest));

    wrapModule('./isAdmin', (original) => async (sock, chatId, senderId, ...rest) => {
        const status = await original(sock, chatId, senderId, ...rest);
        return (await isAdminUser(senderId)) ? { ...status, isSenderAdmin: true } : status;
    });
}

module.exports = { DEFAULT_ADMINS, digits, read, write, remember, resolve, isAdminUser, install };
