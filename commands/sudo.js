const settings = require('../settings');
const { addSudo, removeSudo, getSudoList } = require('../lib/index');
const isOwnerOrSudo = require('../lib/isOwner');

function formatSudoBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function getMessageText(message) {
    return (
        message?.message?.conversation ||
        message?.message?.extendedTextMessage?.text ||
        message?.message?.imageMessage?.caption ||
        message?.message?.videoMessage?.caption ||
        ''
    );
}

function extractMentionedJid(message) {
    const contextInfo = message?.message?.extendedTextMessage?.contextInfo || {};
    const mentioned = contextInfo.mentionedJid || [];
    if (mentioned.length > 0) return mentioned[0];

    const text = getMessageText(message);
    const match = text.match(/\b(\d{7,15})\b/);
    if (match) return `${match[1]}@s.whatsapp.net`;

    if (contextInfo.participant) {
        return contextInfo.participant;
    }

    return null;
}

function normalizeOwnerJid(ownerNumber) {
    const cleaned = String(ownerNumber || '').replace(/[^\d]/g, '');
    return cleaned ? `${cleaned}@s.whatsapp.net` : '';
}

async function sudoCommand(sock, chatId, message) {
    try {
        const senderJid = message?.key?.participant || message?.key?.remoteJid;
        const isOwner = Boolean(message?.key?.fromMe) || Boolean(await isOwnerOrSudo(senderJid, sock, chatId));

        const rawText = getMessageText(message);
        const args = rawText.trim().split(/\s+/).slice(1);
        const sub = (args[0] || '').toLowerCase();

        if (!sub || !['add', 'del', 'remove', 'list'].includes(sub)) {
            await sock.sendMessage(chatId, {
                text: formatSudoBanner([
                    '🛡️ 𝐒𝐮𝐝𝐨 𝐂𝐨𝐦𝐦𝐚𝐧𝐝 𝐔𝐬𝐚𝐠𝐞',
                    '.𝐬𝐮𝐝𝐨 𝐚𝐝𝐝 <@𝐮𝐬𝐞𝐫|𝐧𝐮𝐦𝐛𝐞𝐫>',
                    '.𝐬𝐮𝐝𝐨 𝐝𝐞𝐥 <@𝐮𝐬𝐞𝐫|𝐧𝐮𝐦𝐛𝐞𝐫>',
                    '.𝐬𝐮𝐝𝐨 𝐥𝐢𝐬𝐭'
                ])
            }, { quoted: message });
            return;
        }

        if (sub === 'list') {
            const list = await getSudoList();
            if (!Array.isArray(list) || list.length === 0) {
                await sock.sendMessage(chatId, {
                    text: formatSudoBanner([
                        '📋 𝐒𝐮𝐝𝐨 𝐔𝐬𝐞𝐫𝐬',
                        '𝐍𝐨 𝐬𝐮𝐝𝐨 𝐮𝐬𝐞𝐫𝐬 𝐬𝐞𝐭.'
                    ])
                }, { quoted: message });
                return;
            }

            const entries = list.map((jid, i) => `${i + 1}. @${String(jid).split('@')[0]} (${jid})`);
            await sock.sendMessage(chatId, {
                text: formatSudoBanner([
                    '📋 𝐒𝐮𝐝𝐨 𝐔𝐬𝐞𝐫𝐬',
                    ...entries
                ]),
                mentions: list
            }, { quoted: message });
            return;
        }

        if (!isOwner) {
            await sock.sendMessage(chatId, {
                text: formatSudoBanner([
                    '❌ 𝐎𝐧𝐥𝐲 𝐨𝐰𝐧𝐞𝐫 𝐜𝐚𝐧 𝐚𝐝𝐝/𝐫𝐞𝐦𝐨𝐯𝐞 𝐬𝐮𝐝𝐨 𝐮𝐬𝐞𝐫𝐬.',
                    '𝐔𝐬𝐞 *.𝐬𝐮𝐝𝐨 𝐥𝐢𝐬𝐭* 𝐭𝐨 𝐯𝐢𝐞𝐰.'
                ])
            }, { quoted: message });
            return;
        }

        const targetJid = extractMentionedJid(message);
        if (!targetJid) {
            await sock.sendMessage(chatId, {
                text: formatSudoBanner([
                    '❌ 𝐏𝐥𝐞𝐚𝐬𝐞 𝐦𝐞𝐧𝐭𝐢𝐨𝐧 𝐚 𝐮𝐬𝐞𝐫, 𝐫𝐞𝐩𝐥𝐲, 𝐨𝐫 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚 𝐧𝐮𝐦𝐛𝐞𝐫.'
                ])
            }, { quoted: message });
            return;
        }

        if (sub === 'add') {
            const ok = await addSudo(targetJid);
            await sock.sendMessage(chatId, {
                text: formatSudoBanner([
                    ok
                        ? `✅ 𝐀𝐝𝐝𝐞𝐝 𝐬𝐮𝐝𝐨: @${targetJid.split('@')[0]}`
                        : '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐚𝐝𝐝 𝐬𝐮𝐝𝐨'
                ]),
                ...(ok ? { mentions: [targetJid] } : {})
            }, { quoted: message });
            return;
        }

        if (sub === 'del' || sub === 'remove') {
            const ownerJid = normalizeOwnerJid(settings?.ownerNumber);
            if (ownerJid && targetJid === ownerJid) {
                await sock.sendMessage(chatId, {
                    text: formatSudoBanner(['❌ 𝐎𝐰𝐧𝐞𝐫 𝐜𝐚𝐧𝐧𝐨𝐭 𝐛𝐞 𝐫𝐞𝐦𝐨𝐯𝐞𝐝.'])
                }, { quoted: message });
                return;
            }

            const ok = await removeSudo(targetJid);
            await sock.sendMessage(chatId, {
                text: formatSudoBanner([
                    ok
                        ? `✅ 𝐑𝐞𝐦𝐨𝐯𝐞𝐝 𝐬𝐮𝐝𝐨: @${targetJid.split('@')[0]}`
                        : '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐫𝐞𝐦𝐨𝐯𝐞 𝐬𝐮𝐝𝐨'
                ]),
                ...(ok ? { mentions: [targetJid] } : {})
            }, { quoted: message });
        }
    } catch (error) {
        console.error('[SUDO] Error in sudo command:', error);
        await sock.sendMessage(chatId, {
            text: formatSudoBanner(['❌ 𝐄𝐫𝐫𝐨𝐫 𝐩𝐫𝐨𝐜𝐞𝐬𝐬𝐢𝐧𝐠 *.𝐬𝐮𝐝𝐨* 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'])
        }, { quoted: message });
    }
}

module.exports = sudoCommand;
