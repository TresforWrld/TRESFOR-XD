/* .sudo add | del | list  (reply, mention or type a number) */
const fs = require('fs');
const settings = require('../settings');
const lib = require('../lib/index');
const admins = require('../lib/admins');

function banner(lines) {
    const brand = '❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️';
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `┏━━━━━━━━━━━━━❥❥❥\n┃ ${brand}\n┗━━━━━━━━━━━━━❥❥❥\n\n${body}\n\n🚘 ${brand}`;
}
const formatCard = (title, rows) => banner([`🛡️ ${title}`, ...rows]);
const formatError = (title, text) => banner([`❌ ${title}`, text]);

function ownerNumbers() {
    let saved = [];
    try { saved = JSON.parse(fs.readFileSync('./data/owner.json', 'utf8')); } catch (_) {}
    return [settings.ownerNumber, saved].flat().map(admins.digits).filter(Boolean);
}

async function sudoCommand(sock, chatId, message) {
    const reply = (text) => sock.sendMessage(chatId, { text }, { quoted: message });
    const m = message.message || {};
    const text = String(m.conversation || m.extendedTextMessage?.text || '').trim();
    const [, action = '', ...rest] = text.split(/\s+/);
    const verb = action.toLowerCase();

    const sender = await admins.resolve(message.key.participant || message.key.remoteJid);
    const isBoss = message.key.fromMe ||
        [...admins.DEFAULT_ADMINS, ...ownerNumbers()].includes(sender.number);

    if (verb === 'list') {
        if (!isBoss && !(await lib.isSudo(message.key.participant || message.key.remoteJid))) {
            return reply(formatError('OWNER ONLY', 'Only the owner or sudo can see this list.'));
        }
        let old = [];
        try { old = (await lib.getSudoList?.()) || []; } catch (_) {}
        const all = new Set([
            ...admins.read().sudo.map((s) => s.number || s.lid),
            ...old.map(admins.digits)
        ]);
        admins.DEFAULT_ADMINS.forEach((n) => all.delete(n));
        return reply(formatCard('SUDO LIST', [
            ...admins.DEFAULT_ADMINS.map((n) => `${n} (default)`),
            ...all
        ], { includeFooterEmoji: false }));
    }

    if (!['add', 'del', 'remove'].includes(verb)) {
        return reply(formatCard('SUDO', ['.sudo add <number / @user / reply>', '.sudo del <number / @user / reply>', '.sudo list'], { includeFooterEmoji: false }));
    }
    if (!isBoss) return reply(formatError('OWNER ONLY', 'Only the owner or a default admin can change sudo.'));

    const ctx = m.extendedTextMessage?.contextInfo;
    const typed = rest.join('').replace(/\D/g, '');
    const jid = ctx?.mentionedJid?.[0] || ctx?.participant ||
        (typed.length >= 9 ? `${typed}@s.whatsapp.net` : '');
    if (!jid) return reply(formatError('NO USER', 'Reply to them, mention them, or type their full number.'));

    const who = await admins.resolve(jid);
    const data = admins.read();
    const others = data.sudo.filter((s) =>
        !((who.number && s.number === who.number) || (who.lid && s.lid === who.lid)));
    const label = who.number || who.lid;

    if (verb === 'add') {
        admins.write({ ...data, sudo: [...others, who] });
        return reply(formatCard('SUDO ADDED', [`${label} can now use admin commands.`], { includeFooterEmoji: false }));
    }

    if (admins.DEFAULT_ADMINS.includes(who.number)) {
        return reply(formatError('PROTECTED', 'Default admins cannot be removed.'));
    }
    admins.write({ ...data, sudo: others });
    for (const id of [who.number && `${who.number}@s.whatsapp.net`, who.lid && `${who.lid}@lid`].filter(Boolean)) {
        try { await lib.removeSudo?.(id); } catch (_) {}
    }
    return reply(formatCard('SUDO REMOVED', [`${label} is no longer sudo.`], { includeFooterEmoji: false }));
}

module.exports = sudoCommand;
