/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/cmdreq.js
 * Description : Stores user command requests and allows owner/sudo to view
 *               or clear submitted requests.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const isOwnerOrSudo = require('../lib/isOwner');
const { formatCard, formatError } = require('../lib/uiFormat');

const REQUESTS_FILE = path.join(process.cwd(), 'data', 'commandRequests.json');

function loadRequests() {
    try {
        if (!fs.existsSync(REQUESTS_FILE)) return [];
        const parsed = JSON.parse(fs.readFileSync(REQUESTS_FILE, 'utf8'));
        return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
        return [];
    }
}

function saveRequests(list) {
    const dir = path.dirname(REQUESTS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(REQUESTS_FILE, JSON.stringify(list, null, 2));
}

async function requestCommandCmd(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const idea = Array.isArray(args) ? args.join(' ').trim() : String(args || '').trim();
        if (!idea) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('💡 𝐑𝐄𝐐𝐔𝐄𝐒𝐓 𝐂𝐎𝐌𝐌𝐀𝐍𝐃', [
                        'Usage   : *.reqcmd <command idea & details>*',
                        'Example : *.reqcmd .manga search manga chapters*'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        const senderId = message.key.participant || message.key.remoteJid;
        const senderNum = String(senderId || '').split('@')[0].split(':')[0];
        const list = loadRequests();

        const record = {
            id: list.length + 1,
            from: senderNum || 'unknown',
            chatId,
            request: idea,
            createdAt: new Date().toISOString()
        };

        list.push(record);
        saveRequests(list);

        await sock.sendMessage(
            chatId,
            {
                text: formatCard('✅ 𝐑𝐄𝐐𝐔𝐄𝐒𝐓 𝐒𝐀𝐕𝐄𝐃', [
                    `Request #${record.id} recorded.`,
                    `Idea : ${idea}`,
                    'The bot owner can review it with *.cmdreqs*.'
                ], { includeFooterEmoji: false })
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[REQCMD] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐑𝐄𝐐𝐔𝐄𝐒𝐓 𝐄𝐑𝐑𝐎𝐑', 'Could not save your command request.') },
            { quoted: message }
        );
    }
}

async function listCommandRequestsCmd(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const senderId = message.key.participant || message.key.remoteJid;
        const allowed = message.key.fromMe || await isOwnerOrSudo(senderId, sock, chatId);
        if (!allowed) {
            await sock.sendMessage(
                chatId,
                { text: formatError('🔒 𝐎𝐖𝐍𝐄𝐑 𝐎𝐍𝐋𝐘', 'Only the bot owner or sudo can view command requests.') },
                { quoted: message }
            );
            return;
        }

        const sub = (Array.isArray(args) ? args[0] : String(args || '')).toLowerCase().trim();
        if (sub === 'clear') {
            saveRequests([]);
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('🧹 𝐑𝐄𝐐𝐔𝐄𝐒𝐓𝐒 𝐂𝐋𝐄𝐀𝐑𝐄𝐃', [
                        'All stored command requests have been cleared.'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        const list = loadRequests();
        if (!list.length) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('📋 𝐂𝐎𝐌𝐌𝐀𝐍𝐃 𝐑𝐄𝐐𝐔𝐄𝐒𝐓𝐒', [
                        'No command requests stored yet.'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        const recent = list.slice(-15);
        const lines = recent.map((item) =>
            `#${item.id} | +${item.from} | ${item.request}`
        );
        lines.push('Tip : Use *.cmdreqs clear* to wipe list.');

        await sock.sendMessage(
            chatId,
            {
                text: formatCard('📋 𝐂𝐎𝐌𝐌𝐀𝐍𝐃 𝐑𝐄𝐐𝐔𝐄𝐒𝐓𝐒', lines, { includeFooterEmoji: false })
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[CMDREQS] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐋𝐈𝐒𝐓 𝐄𝐑𝐑𝐎𝐑', 'Could not load command requests.') },
            { quoted: message }
        );
    }
}

module.exports = {
    requestCommandCmd,
    listCommandRequestsCmd
};
