/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/help.js
 * Description : Displays the TRESFOR-XD command menu with live active command
 *               count, New Commands as the second section (auto-hiding after
 *               2 days), full category lists, bottom 2-day new-command
 *               summary, separated sections, and ANICADE Tech footer.
 * ============================================================================ */

const settings = require('../settings');
const fs = require('fs');
const path = require('path');

const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

// Set `addedAt` to the ISO date/timestamp when a command is introduced.
// Once 2 days pass from `addedAt`, it automatically leaves New Commands.
function getMenuSections(prefix) {
    return [
        {
            title: '🌐 𝐂𝐎𝐑𝐄 & 𝐈𝐍𝐅𝐎',
            commands: [
                { cmd: `${prefix}help` },
                { cmd: `${prefix}menu` },
                { cmd: `${prefix}info`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}ping` },
                { cmd: `${prefix}alive` },
                { cmd: `${prefix}owner` },
                { cmd: `${prefix}groupinfo` },
                { cmd: `${prefix}staff` },
                { cmd: `${prefix}admins` },
                { cmd: `${prefix}jid` },
                { cmd: `${prefix}url` },
                { cmd: `${prefix}vv` }
            ]
        },
        {
            title: '🛠️ 𝐔𝐒𝐄𝐅𝐔𝐋 𝐓𝐎𝐎𝐋𝐒',
            commands: [
                { cmd: `${prefix}calc <expression>`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}qr <text>`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}shorten <link>`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}short <link>`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}trt <text> <lang>` },
                { cmd: `${prefix}ss <link>` },
                { cmd: `${prefix}weather <city>` },
                { cmd: `${prefix}news` }
            ]
        },
        {
            title: '🌸 𝐖𝐀𝐈𝐅𝐔 𝐓𝐑𝐀𝐃𝐄 & 𝐑𝐀𝐍𝐊𝐒',
            commands: [
                { cmd: `${prefix}waifu` },
                { cmd: `${prefix}roll` },
                { cmd: `${prefix}harem` },
                { cmd: `${prefix}wallet` },
                { cmd: `${prefix}waifu daily` },
                { cmd: `${prefix}waifu view <id>` },
                { cmd: `${prefix}waifu sell <id>` },
                { cmd: `${prefix}waifu pay @user <amount>` },
                { cmd: `${prefix}waifu gift @user <id>` },
                { cmd: 'claim' }
            ]
        },
        {
            title: '👮 𝐆𝐑𝐎𝐔𝐏 & 𝐂𝐎𝐌𝐌𝐔𝐍𝐈𝐓𝐘 𝐀𝐃𝐌𝐈𝐍',
            commands: [
                { cmd: `${prefix}add <number/@user>`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}vcf`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}vcf preview`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}vcf delete`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}timeout <@user/reply> [mins]`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}untimeout <@user/reply>`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}timeouts`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}contact <@user/reply>`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}ban @user` },
                { cmd: `${prefix}unban @user` },
                { cmd: `${prefix}kick @user` },
                { cmd: `${prefix}promote @user` },
                { cmd: `${prefix}demote @user` },
                { cmd: `${prefix}mute <mins>` },
                { cmd: `${prefix}unmute` },
                { cmd: `${prefix}warn @user` },
                { cmd: `${prefix}warnings @user` },
                { cmd: `${prefix}delete` },
                { cmd: `${prefix}del` },
                { cmd: `${prefix}clear` },
                { cmd: `${prefix}antilink` },
                { cmd: `${prefix}antibadword` },
                { cmd: `${prefix}antitag <on/off>` },
                { cmd: `${prefix}tag <message>` },
                { cmd: `${prefix}hidetag <message>` },
                { cmd: `${prefix}tagall` },
                { cmd: `${prefix}tagnotadmin` },
                { cmd: `${prefix}chatbot` },
                { cmd: `${prefix}resetlink` },
                { cmd: `${prefix}welcome <on/off>` },
                { cmd: `${prefix}goodbye <on/off>` },
                { cmd: `${prefix}setgdesc <description>` },
                { cmd: `${prefix}setgname <new name>` },
                { cmd: `${prefix}setgpp` }
            ]
        },
        {
            title: '🔐 𝐎𝐖𝐍𝐄𝐑 𝐂𝐎𝐍𝐓𝐑𝐎𝐋𝐒',
            commands: [
                { cmd: `${prefix}mode <public/private>` },
                { cmd: `${prefix}settings` },
                { cmd: `${prefix}update` },
                { cmd: `${prefix}clearsession` },
                { cmd: `${prefix}cleartmp` },
                { cmd: `${prefix}antidelete` },
                { cmd: `${prefix}anticall <on/off>` },
                { cmd: `${prefix}setpp` },
                { cmd: `${prefix}autoreact <on/off>` },
                { cmd: `${prefix}autostatus <on/off>` },
                { cmd: `${prefix}autostatus react <on/off>` },
                { cmd: `${prefix}autotyping <on/off>` },
                { cmd: `${prefix}autoread <on/off>` },
                { cmd: `${prefix}pmblocker <on/off/status>` },
                { cmd: `${prefix}pmblocker setmsg <text>` },
                { cmd: `${prefix}setmention` },
                { cmd: `${prefix}mention <on/off>` },
                { cmd: `${prefix}sudo` }
            ]
        },
        {
            title: '🎨 𝐌𝐄𝐃𝐈𝐀, 𝐒𝐓𝐈𝐂𝐊𝐄𝐑𝐒 & 𝐄𝐃𝐈𝐓𝐎𝐑',
            commands: [
                { cmd: `${prefix}sticker` },
                { cmd: `${prefix}s` },
                { cmd: `${prefix}simage` },
                { cmd: `${prefix}crop` },
                { cmd: `${prefix}blur` },
                { cmd: `${prefix}removebg` },
                { cmd: `${prefix}remini` },
                { cmd: `${prefix}tgsticker <link>` },
                { cmd: `${prefix}take <packname>` },
                { cmd: `${prefix}emojimix <emj1>+<emj2>` },
                { cmd: `${prefix}igs <insta link>` },
                { cmd: `${prefix}igsc <insta link>` }
            ]
        },
        {
            title: '🌏 𝐆𝐀𝐋𝐋𝐄𝐑𝐘 𝐏𝐈𝐄𝐒',
            commands: [
                { cmd: `${prefix}pies <country>` },
                { cmd: `${prefix}china` },
                { cmd: `${prefix}indonesia` },
                { cmd: `${prefix}japan` },
                { cmd: `${prefix}korea` },
                { cmd: `${prefix}india` },
                { cmd: `${prefix}malaysia` },
                { cmd: `${prefix}thailand` }
            ]
        },
        {
            title: '🎮 𝐆𝐀𝐌𝐄𝐒 & 𝐀𝐑𝐂𝐀𝐃𝐄',
            commands: [
                { cmd: `${prefix}connect4 @user`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}c4 @user`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: 'c1–c7', addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}aviator <stake> <mult>`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}crash <stake> <mult>`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}tictactoe @user` },
                { cmd: `${prefix}hangman` },
                { cmd: `${prefix}guess <letter>` },
                { cmd: `${prefix}trivia` },
                { cmd: `${prefix}answer <answer>` },
                { cmd: `${prefix}truth` },
                { cmd: `${prefix}dare` }
            ]
        },
        {
            title: '🤖 𝐀𝐈 & 𝐋𝐀𝐍𝐆𝐔𝐀𝐆𝐄',
            commands: [
                { cmd: `${prefix}gpt <question>` },
                { cmd: `${prefix}gemini <question>` },
                { cmd: `${prefix}imagine <prompt>` },
                { cmd: `${prefix}flux <prompt>` },
                { cmd: `${prefix}sora <prompt>` },
                { cmd: `${prefix}tts <text>` },
                { cmd: `${prefix}attp <text>` },
                { cmd: `${prefix}lyrics <song>` }
            ]
        },
        {
            title: '🎉 𝐒𝐎𝐂𝐈𝐀𝐋 & 𝐅𝐔𝐍',
            commands: [
                { cmd: `${prefix}roast @user`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}flip`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}coin`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}meme` },
                { cmd: `${prefix}joke` },
                { cmd: `${prefix}quote` },
                { cmd: `${prefix}fact` },
                { cmd: `${prefix}8ball <question>` },
                { cmd: `${prefix}compliment @user` },
                { cmd: `${prefix}insult @user` },
                { cmd: `${prefix}flirt` },
                { cmd: `${prefix}shayari` },
                { cmd: `${prefix}goodnight` },
                { cmd: `${prefix}roseday` },
                { cmd: `${prefix}character @user` },
                { cmd: `${prefix}wasted @user` },
                { cmd: `${prefix}ship @user` },
                { cmd: `${prefix}simp @user` },
                { cmd: `${prefix}stupid @user [text]` }
            ]
        },
        {
            title: '🔤 𝐓𝐘𝐏𝐎𝐆𝐑𝐀𝐏𝐇𝐘 𝐒𝐓𝐔𝐃𝐈𝐎',
            commands: [
                { cmd: `${prefix}metallic <text>` },
                { cmd: `${prefix}ice <text>` },
                { cmd: `${prefix}snow <text>` },
                { cmd: `${prefix}impressive <text>` },
                { cmd: `${prefix}matrix <text>` },
                { cmd: `${prefix}light <text>` },
                { cmd: `${prefix}neon <text>` },
                { cmd: `${prefix}devil <text>` },
                { cmd: `${prefix}purple <text>` },
                { cmd: `${prefix}thunder <text>` },
                { cmd: `${prefix}leaves <text>` },
                { cmd: `${prefix}1917 <text>` },
                { cmd: `${prefix}arena <text>` },
                { cmd: `${prefix}hacker <text>` },
                { cmd: `${prefix}sand <text>` },
                { cmd: `${prefix}blackpink <text>` },
                { cmd: `${prefix}glitch <text>` },
                { cmd: `${prefix}fire <text>` }
            ]
        },
        {
            title: '📥 𝐌𝐄𝐃𝐈𝐀 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐄𝐑',
            commands: [
                { cmd: `${prefix}play <song name>` },
                { cmd: `${prefix}song <song name>` },
                { cmd: `${prefix}spotify <query>` },
                { cmd: `${prefix}video <song name>` },
                { cmd: `${prefix}instagram <link>` },
                { cmd: `${prefix}facebook <link>` },
                { cmd: `${prefix}tiktok <link>` },
                { cmd: `${prefix}ytmp4 <link>` }
            ]
        },
        {
            title: '🧩 𝐂𝐀𝐑𝐃𝐒 & 𝐄𝐅𝐅𝐄𝐂𝐓𝐒',
            commands: [
                { cmd: `${prefix}heart` },
                { cmd: `${prefix}horny` },
                { cmd: `${prefix}circle` },
                { cmd: `${prefix}lgbt` },
                { cmd: `${prefix}lolice` },
                { cmd: `${prefix}simpcard` },
                { cmd: `${prefix}tonikawa` },
                { cmd: `${prefix}its-so-stupid` },
                { cmd: `${prefix}namecard` },
                { cmd: `${prefix}oogway` },
                { cmd: `${prefix}oogway2` },
                { cmd: `${prefix}tweet` },
                { cmd: `${prefix}ytcomment` },
                { cmd: `${prefix}comrade` },
                { cmd: `${prefix}gay` },
                { cmd: `${prefix}glass` },
                { cmd: `${prefix}jail` },
                { cmd: `${prefix}passed` },
                { cmd: `${prefix}triggered` }
            ]
        },
        {
            title: '⛩️ 𝐀𝐍𝐈𝐌𝐄 𝐑𝐄𝐀𝐂𝐓𝐈𝐎𝐍𝐒',
            commands: [
                { cmd: `${prefix}nom` },
                { cmd: `${prefix}poke` },
                { cmd: `${prefix}cry` },
                { cmd: `${prefix}kiss` },
                { cmd: `${prefix}pat` },
                { cmd: `${prefix}hug` },
                { cmd: `${prefix}wink` },
                { cmd: `${prefix}facepalm` },
                { cmd: `${prefix}quote` },
                { cmd: `${prefix}loli` }
            ]
        },
        {
            title: '💻 𝐑𝐄𝐏𝐎 & 𝐒𝐎𝐔𝐑𝐂𝐄',
            commands: [
                { cmd: `${prefix}git` },
                { cmd: `${prefix}github` },
                { cmd: `${prefix}sc` },
                { cmd: `${prefix}script` },
                { cmd: `${prefix}repo` }
            ]
        }
    ];
}

function isWithinTwoDays(addedAt, nowMs = Date.now()) {
    if (!addedAt) return false;
    const addedMs = typeof addedAt === 'number' ? addedAt : Date.parse(addedAt);
    if (!Number.isFinite(addedMs)) return false;
    const ageMs = nowMs - addedMs;
    return ageMs >= 0 && ageMs <= TWO_DAYS_MS;
}

function renderSectionBlock(title, commandStrings) {
    const lines = commandStrings.map((c) => `✩ ${c}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ${title}
┗━━━━━━━━━━━━━❥❥❥
${lines}
`.trim();
}

async function helpCommand(sock, chatId, message) {
    let helpMessage = '';

    try {
        if (!sock || !chatId || !message?.key) return;

        const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
        const version = settings.version || '2.0';
        const owner = settings.botOwner || '𝐓𝐫𝐞𝐬𝐟𝐨𝐫𝐖𝐫𝐥𝐝';
        const ytChannel = global.ytch || 'N/A';
        const prefix = settings.prefix || '.';

        const sections = getMenuSections(prefix);
        const nowMs = Date.now();

        const activeCommands = sections.flatMap((s) => s.commands);
        const activeCount = activeCommands.length;

        const newCommands = activeCommands
            .filter((item) => isWithinTwoDays(item.addedAt, nowMs))
            .map((item) => item.cmd);

        const secondSectionBlock = newCommands.length
            ? renderSectionBlock('🆕 𝐍𝐄𝐖 𝐂𝐎𝐌𝐌𝐀𝐍𝐃𝐒 (𝟐-𝐃𝐀𝐘 𝐖𝐈𝐍𝐃𝐎𝐖)', newCommands)
            : renderSectionBlock('🆕 𝐍𝐄𝐖 𝐂𝐎𝐌𝐌𝐀𝐍𝐃𝐒 (𝟐-𝐃𝐀𝐘 𝐖𝐈𝐍𝐃𝐎𝐖)', ['𝐍𝐨 𝐧𝐞𝐰 𝐜𝐨𝐦𝐦𝐚𝐧𝐝𝐬 𝐢𝐧 𝐭𝐡𝐞 𝐥𝐚𝐬𝐭 𝟐 𝐝𝐚𝐲𝐬']);

        const categoryBlocks = sections.map((sec) =>
            renderSectionBlock(sec.title, sec.commands.map((c) => c.cmd))
        );

        const bottomNewSectionBlock = newCommands.length
            ? renderSectionBlock('⏳ 𝐍𝐄𝐖 𝐓𝐇𝐈𝐒 𝐖𝐈𝐍𝐃𝐎𝐖 (𝐄𝐗𝐏𝐈𝐑𝐄𝐒 𝐀𝐅𝐓𝐄𝐑 𝟐 𝐃𝐀𝐘𝐒)', newCommands)
            : renderSectionBlock('⏳ 𝐍𝐄𝐖 𝐓𝐇𝐈𝐒 𝐖𝐈𝐍𝐃𝐎𝐖 (𝐄𝐗𝐏𝐈𝐑𝐄𝐒 𝐀𝐅𝐓𝐄𝐑 𝟐 𝐃𝐀𝐘𝐒)', ['𝐀𝐥𝐥 𝐫𝐞𝐜𝐞𝐧𝐭 𝐜𝐨𝐦𝐦𝐚𝐧𝐝𝐬 𝐡𝐚𝐯𝐞 𝐩𝐚𝐬𝐬𝐞𝐝 𝐭𝐡𝐞 𝟐-𝐝𝐚𝐲 𝐦𝐚𝐫𝐤']);

        const headerBlock = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${botName}🌹❄️
┗━━━━━━━━━━━━━❥❥❥

✩ 𝐁𝐨𝐭      : ${botName}
✩ 𝐏𝐨𝐰𝐞𝐫𝐞𝐝  : 𝐀𝐍𝐈𝐂𝐀𝐃𝐄™ 𝐓𝐄𝐂𝐇
✩ 𝐕𝐞𝐫𝐬𝐢𝐨𝐧   : ${version}
✩ 𝐎𝐰𝐧𝐞𝐫     : ${owner}
✩ 𝐘𝐨𝐮𝐓𝐮𝐛𝐞   : ${ytChannel}
✩ 𝐀𝐜𝐭𝐢𝐯𝐞    : ⚡ ${activeCount} 𝐂𝐨𝐦𝐦𝐚𝐧𝐝𝐬
✩ 𝐒𝐭𝐚𝐭𝐮𝐬    : 🟢 𝐎𝐧𝐥𝐢𝐧𝐞 𝟐𝟒/𝟕
`.trim();

        const allBlocks = [
            headerBlock,
            secondSectionBlock,
            ...categoryBlocks,
            bottomNewSectionBlock
        ];

        helpMessage = `${allBlocks.join('\n\n━━━━━━━━━━━━━━━━━━━━\n\n')}\n\n━━━━━━━━━━━━━━━━━━━━\n\n✩ Brought to you by ANICADE Tech\n\n🚘 ❄️🌹${botName}🌹❄️`.trim();

        const imagePath = path.join(__dirname, '../assets/bot_image.jpg');

        if (fs.existsSync(imagePath)) {
            const imageBuffer = fs.readFileSync(imagePath);
            await sock.sendMessage(
                chatId,
                {
                    image: imageBuffer,
                    caption: helpMessage
                },
                { quoted: message }
            );
        } else {
            console.error('[HELP] Bot image not found at:', imagePath);
            await sock.sendMessage(
                chatId,
                { text: helpMessage },
                { quoted: message }
            );
        }
    } catch (error) {
        console.error('[HELP] Error in help command:', error?.message || error);
        try {
            const fallbackMenu = typeof helpMessage === 'string' && helpMessage.length
                ? helpMessage
                : '❌ Failed to display help menu.';
            await sock.sendMessage(chatId, { text: fallbackMenu }, { quoted: message });
        } catch (sendErr) {
            console.error('[HELP] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = helpCommand;
