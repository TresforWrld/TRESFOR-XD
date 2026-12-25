/**
 * TRESFOR-XD - Mini-Bot Command Handler
 * Supports pairing user mini sessions (.minibot pair), refreshing sessions
 * (.minibot refresh), and viewing the owner status panel (.minibot panel).
 * Author: Tresfor Wrld (ANICADE Tech)
 */

const isOwnerOrSudo = require('../lib/isOwner');
const {
    formatMiniBanner,
    normalizePhone,
    startMiniSession,
    refreshMiniSession,
    getMiniBotPanelSummary,
    disconnectMiniSession
} = require('../lib/miniBotManager');

function getText(message) {
    return (
        message?.message?.conversation ||
        message?.message?.extendedTextMessage?.text ||
        message?.message?.imageMessage?.caption ||
        message?.message?.videoMessage?.caption ||
        ''
    ).trim();
}

async function minibotCommand(sock, chatId, message, explicitArgs) {
    try {
        const rawText = getText(message);
        const args = Array.isArray(explicitArgs) && explicitArgs.length > 0
            ? explicitArgs
            : rawText.split(/\s+/).slice(1);

        const sub = String(args[0] || 'panel').toLowerCase();
        const senderJid = message?.key?.participant || message?.key?.remoteJid || '';
        const senderNum = normalizePhone(senderJid.split('@')[0]);
        const isBotOwner = Boolean(message?.key?.fromMe) || Boolean(await isOwnerOrSudo(senderJid, sock, chatId));

        if (sub === 'pair') {
            const targetPhone = normalizePhone(args[1] || senderNum);
            if (!targetPhone) {
                await sock.sendMessage(chatId, {
                    text: formatMiniBanner([
                        '⚠️ 𝐔𝐬𝐚𝐠𝐞 : *.𝐦𝐢𝐧𝐢𝐛𝐨𝐭 𝐩𝐚𝐢𝐫 <𝐧𝐮𝐦𝐛𝐞𝐫>*',
                        '𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : .𝐦𝐢𝐧𝐢𝐛𝐨𝐭 𝐩𝐚𝐢𝐫 260970000000'
                    ])
                }, { quoted: message });
                return;
            }

            if (!isBotOwner && targetPhone !== senderNum) {
                await sock.sendMessage(chatId, {
                    text: formatMiniBanner([
                        '❌ 𝐘𝐨𝐮 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐩𝐚𝐢𝐫 𝐲𝐨𝐮𝐫 𝐨𝐰𝐧 𝐧𝐮𝐦𝐛𝐞𝐫.',
                        `𝐓𝐫𝐲 : .𝐦𝐢𝐧𝐢𝐛𝐨𝐭 𝐩𝐚𝐢𝐫 ${senderNum}`
                    ])
                }, { quoted: message });
                return;
            }

            await sock.sendMessage(chatId, {
                text: formatMiniBanner([
                    '🔗 𝐆𝐞𝐧𝐞𝐫𝐚𝐭𝐢𝐧𝐠 𝐏𝐚𝐢𝐫𝐢𝐧𝐠 𝐂𝐨𝐝𝐞...',
                    `📱 𝐍𝐮𝐦𝐛𝐞𝐫 : ${targetPhone}`
                ])
            }, { quoted: message });

            const { pairingCode } = await startMiniSession(targetPhone, {
                ownerJid: senderJid || `${targetPhone}@s.whatsapp.net`,
                requestCode: true,
                wipeAuth: false
            });

            await sock.sendMessage(chatId, {
                text: formatMiniBanner([
                    '✅ 𝐌𝐢𝐧𝐢-𝐁𝐨𝐭 𝐏𝐚𝐢𝐫𝐢𝐧𝐠 𝐂𝐨𝐝𝐞',
                    `📱 𝐍𝐮𝐦𝐛𝐞𝐫 : ${targetPhone}`,
                    `🔑 𝐂𝐨𝐝𝐞   : ${pairingCode || '𝐀𝐥𝐫𝐞𝐚𝐝𝐲 𝐋𝐢𝐧𝐤𝐞𝐝'}`,
                    '𝐋𝐢𝐧𝐤 𝐯𝐢𝐚 𝐖𝐡𝐚𝐭𝐬𝐀𝐩𝐩 > 𝐋𝐢𝐧𝐤𝐞𝐝 𝐃𝐞𝐯𝐢𝐜𝐞𝐬.'
                ])
            }, { quoted: message });
            return;
        }

        if (sub === 'refresh' || sub === 'relink') {
            const targetPhone = normalizePhone(args[1] || senderNum);
            if (!targetPhone) {
                await sock.sendMessage(chatId, {
                    text: formatMiniBanner([
                        '⚠️ 𝐔𝐬𝐚𝐠𝐞 : *.𝐦𝐢𝐧𝐢𝐛𝐨𝐭 𝐫𝐞𝐟𝐫𝐞𝐬𝐡 [𝐧𝐮𝐦𝐛𝐞𝐫]*'
                    ])
                }, { quoted: message });
                return;
            }

            if (!isBotOwner && targetPhone !== senderNum) {
                await sock.sendMessage(chatId, {
                    text: formatMiniBanner([
                        '❌ 𝐘𝐨𝐮 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐫𝐞𝐟𝐫𝐞𝐬𝐡 𝐲𝐨𝐮𝐫 𝐨𝐰𝐧 𝐬𝐞𝐬𝐬𝐢𝐨𝐧.'
                    ])
                }, { quoted: message });
                return;
            }

            const { pairingCode } = await refreshMiniSession(targetPhone);
            await sock.sendMessage(chatId, {
                text: formatMiniBanner([
                    '♻️ 𝐒𝐞𝐬𝐬𝐢𝐨𝐧 𝐑𝐞𝐟𝐫𝐞𝐬𝐡𝐞𝐝',
                    `📱 𝐍𝐮𝐦𝐛𝐞𝐫 : ${targetPhone}`,
                    ...(pairingCode ? [`🔑 𝐍𝐞𝐰 𝐂𝐨𝐝𝐞 : ${pairingCode}`] : ['🟢 𝐒𝐞𝐬𝐬𝐢𝐨𝐧 𝐑𝐞𝐜𝐨𝐧𝐧𝐞𝐜𝐭𝐢𝐧𝐠...'])
                ])
            }, { quoted: message });
            return;
        }

        if (sub === 'disconnect' || sub === 'unlink' || sub === 'logout') {
            const targetPhone = normalizePhone(args[1] || senderNum);
            if (!isBotOwner && targetPhone !== senderNum) {
                await sock.sendMessage(chatId, {
                    text: formatMiniBanner(['❌ 𝐘𝐨𝐮 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐝𝐢𝐬𝐜𝐨𝐧𝐧𝐞𝐜𝐭 𝐲𝐨𝐮𝐫 𝐨𝐰𝐧 𝐦𝐢𝐧𝐢-𝐛𝐨𝐭.'])
                }, { quoted: message });
                return;
            }
            await disconnectMiniSession(targetPhone);
            await sock.sendMessage(chatId, {
                text: formatMiniBanner([
                    '🔌 𝐌𝐢𝐧𝐢-𝐁𝐨𝐭 𝐃𝐢𝐬𝐜𝐨𝐧𝐧𝐞𝐜𝐭𝐞𝐝',
                    `📱 𝐍𝐮𝐦𝐛𝐞𝐫 : ${targetPhone}`
                ])
            }, { quoted: message });
            return;
        }

        if (sub === 'panel' || sub === 'status' || sub === 'list') {
            if (!isBotOwner) {
                await sock.sendMessage(chatId, {
                    text: formatMiniBanner([
                        '❌ 𝐎𝐧𝐥𝐲 𝐭𝐡𝐞 𝐛𝐨𝐭 𝐨𝐰𝐧𝐞𝐫 𝐜𝐚𝐧 𝐯𝐢𝐞𝐰 𝐭𝐡𝐞 𝐦𝐢𝐧𝐢-𝐛𝐨𝐭 𝐩𝐚𝐧𝐞𝐥.',
                        '𝐔𝐬𝐞 *.𝐦𝐢𝐧𝐢𝐛𝐨𝐭 𝐩𝐚𝐢𝐫 <𝐧𝐮𝐦𝐛𝐞𝐫>* 𝐭𝐨 𝐥𝐢𝐧𝐤 𝐲𝐨𝐮𝐫 𝐬𝐞𝐬𝐬𝐢𝐨𝐧.'
                    ])
                }, { quoted: message });
                return;
            }

            const panel = getMiniBotPanelSummary();
            await sock.sendMessage(chatId, {
                text: formatMiniBanner([
                    '🖥️ 𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃 𝐌𝐈𝐍𝐈-𝐁𝐎𝐓 𝐏𝐀𝐍𝐄𝐋',
                    `🔗 𝐓𝐨𝐭𝐚𝐥 𝐋𝐢𝐧𝐤𝐞𝐝 : ${panel.totalLinked}`,
                    `🟢 𝐀𝐜𝐭𝐢𝐯𝐞 𝐍𝐨𝐰   : ${panel.activeCount}`,
                    `🔴 𝐈𝐧𝐚𝐜𝐭𝐢𝐯𝐞     : ${panel.inactiveCount}`,
                    ...(panel.entries.length > 0 ? ['📋 𝐒𝐄𝐒𝐒𝐈𝐎𝐍𝐒 :', ...panel.entries] : ['𝐍𝐨 𝐦𝐢𝐧𝐢-𝐛𝐨𝐭𝐬 𝐥𝐢𝐧𝐤𝐞𝐝 𝐲𝐞𝐭.'])
                ])
            }, { quoted: message });
            return;
        }

        await sock.sendMessage(chatId, {
            text: formatMiniBanner([
                '🤖 𝐌𝐈𝐍𝐈-𝐁𝐎𝐓 𝐂𝐎𝐌𝐌𝐀𝐍𝐃𝐒',
                '*.𝐦𝐢𝐧𝐢𝐛𝐨𝐭 𝐩𝐚𝐢𝐫 <𝐧𝐮𝐦𝐛𝐞𝐫>*',
                '*.𝐦𝐢𝐧𝐢𝐛𝐨𝐭 𝐫𝐞𝐟𝐫𝐞𝐬𝐡 [𝐧𝐮𝐦𝐛𝐞𝐫]*',
                '*.𝐦𝐢𝐧𝐢𝐛𝐨𝐭 𝐩𝐚𝐧𝐞𝐥* (𝐎𝐰𝐧𝐞𝐫)'
            ])
        }, { quoted: message });
    } catch (error) {
        console.error('[MINIBOT CMD] Error:', error?.message || error);
        await sock.sendMessage(chatId, {
            text: formatMiniBanner([
                '❌ 𝐌𝐢𝐧𝐢-𝐁𝐨𝐭 𝐄𝐫𝐫𝐨𝐫',
                `𝐑𝐞𝐚𝐬𝐨𝐧 : ${String(error?.message || error).slice(0, 160)}`
            ])
        }, { quoted: message });
    }
}

module.exports = minibotCommand;
