/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/help.js
 * Description : Displays the full merged TRESFOR-XD command menu with one
 *               command per line, separated sections, Waifu/Add/Info, games,
 *               fun & utility tools, ANICADE Tech footer, and banner image.
 * ============================================================================ */

const settings = require('../settings');
const fs = require('fs');
const path = require('path');

async function helpCommand(sock, chatId, message) {
    let helpMessage = '';

    try {
        if (!sock || !chatId || !message?.key) return;

        const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
        const version = settings.version || '2.0';
        const owner = settings.botOwner || '𝐓𝐫𝐞𝐬𝐟𝐨𝐫𝐖𝐫𝐥𝐝';
        const ytChannel = global.ytch || 'N/A';
        const prefix = settings.prefix || '.';

        // --- Build Merged Single-Line-Per-Command Menu ---
        helpMessage = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${botName}🌹❄️
┗━━━━━━━━━━━━━❥❥❥

✩ 𝐁𝐨𝐭      : ${botName}
✩ 𝐏𝐨𝐰𝐞𝐫𝐞𝐝  : 𝐀𝐍𝐈𝐂𝐀𝐃𝐄™ 𝐓𝐄𝐂𝐇
✩ 𝐕𝐞𝐫𝐬𝐢𝐨𝐧   : ${version}
✩ 𝐎𝐰𝐧𝐞𝐫     : ${owner}
✩ 𝐘𝐨𝐮𝐓𝐮𝐛𝐞   : ${ytChannel}
✩ 𝐒𝐭𝐚𝐭𝐮𝐬    : 🟢 𝐎𝐧𝐥𝐢𝐧𝐞 𝟐𝟒/𝟕

━━━━━━━━━━━━━━━━━━━━

┏━━━━━━━━━━━━━❥❥❥
┃ 🌐 𝐂𝐎𝐑𝐄 & 𝐈𝐍𝐅𝐎
┗━━━━━━━━━━━━━❥❥❥
✩ ${prefix}help
✩ ${prefix}menu
✩ ${prefix}info
✩ ${prefix}ping
✩ ${prefix}alive
✩ ${prefix}owner
✩ ${prefix}groupinfo
✩ ${prefix}staff
✩ ${prefix}admins
✩ ${prefix}jid
✩ ${prefix}url
✩ ${prefix}vv

━━━━━━━━━━━━━━━━━━━━

┏━━━━━━━━━━━━━❥❥❥
┃ 🛠️ 𝐔𝐒𝐄𝐅𝐔𝐋 𝐓𝐎𝐎𝐋𝐒
┗━━━━━━━━━━━━━❥❥❥
✩ ${prefix}calc <expression>
✩ ${prefix}qr <text>
✩ ${prefix}shorten <link>
✩ ${prefix}short <link>
✩ ${prefix}trt <text> <lang>
✩ ${prefix}ss <link>
✩ ${prefix}weather <city>
✩ ${prefix}news

━━━━━━━━━━━━━━━━━━━━

┏━━━━━━━━━━━━━❥❥❥
┃ 🌸 𝐖𝐀𝐈𝐅𝐔 𝐓𝐑𝐀𝐃𝐄 & 𝐑𝐀𝐍𝐊𝐒
┗━━━━━━━━━━━━━❥❥❥
✩ ${prefix}waifu
✩ ${prefix}roll
✩ ${prefix}harem
✩ ${prefix}wallet
✩ ${prefix}waifu daily
✩ ${prefix}waifu view <id>
✩ ${prefix}waifu sell <id>
✩ ${prefix}waifu pay @user <amount>
✩ ${prefix}waifu gift @user <id>
✩ claim

━━━━━━━━━━━━━━━━━━━━

┏━━━━━━━━━━━━━❥❥❥
┃ 👮 𝐆𝐑𝐎𝐔𝐏 & 𝐂𝐎𝐌𝐌𝐔𝐍𝐈𝐓𝐘 𝐀𝐃𝐌𝐈𝐍
┗━━━━━━━━━━━━━❥❥❥
✩ ${prefix}add <number/@user>
✩ ${prefix}ban @user
✩ ${prefix}unban @user
✩ ${prefix}kick @user
✩ ${prefix}promote @user
✩ ${prefix}demote @user
✩ ${prefix}mute <mins>
✩ ${prefix}unmute
✩ ${prefix}warn @user
✩ ${prefix}warnings @user
✩ ${prefix}delete
✩ ${prefix}del
✩ ${prefix}clear
✩ ${prefix}antilink
✩ ${prefix}antibadword
✩ ${prefix}antitag <on/off>
✩ ${prefix}tag <message>
✩ ${prefix}hidetag <message>
✩ ${prefix}tagall
✩ ${prefix}tagnotadmin
✩ ${prefix}chatbot
✩ ${prefix}resetlink
✩ ${prefix}welcome <on/off>
✩ ${prefix}goodbye <on/off>
✩ ${prefix}setgdesc <description>
✩ ${prefix}setgname <new name>
✩ ${prefix}setgpp

━━━━━━━━━━━━━━━━━━━━

┏━━━━━━━━━━━━━❥❥❥
┃ 🔐 𝐎𝐖𝐍𝐄𝐑 𝐂𝐎𝐍𝐓𝐑𝐎𝐋𝐒
┗━━━━━━━━━━━━━❥❥❥
✩ ${prefix}mode <public/private>
✩ ${prefix}settings
✩ ${prefix}update
✩ ${prefix}clearsession
✩ ${prefix}cleartmp
✩ ${prefix}antidelete
✩ ${prefix}anticall <on/off>
✩ ${prefix}setpp
✩ ${prefix}autoreact <on/off>
✩ ${prefix}autostatus <on/off>
✩ ${prefix}autostatus react <on/off>
✩ ${prefix}autotyping <on/off>
✩ ${prefix}autoread <on/off>
✩ ${prefix}pmblocker <on/off/status>
✩ ${prefix}pmblocker setmsg <text>
✩ ${prefix}setmention
✩ ${prefix}mention <on/off>
✩ ${prefix}sudo

━━━━━━━━━━━━━━━━━━━━

┏━━━━━━━━━━━━━❥❥❥
┃ 🎨 𝐌𝐄𝐃𝐈𝐀, 𝐒𝐓𝐈𝐂𝐊𝐄𝐑𝐒 & 𝐄𝐃𝐈𝐓𝐎𝐑
┗━━━━━━━━━━━━━❥❥❥
✩ ${prefix}sticker
✩ ${prefix}s
✩ ${prefix}simage
✩ ${prefix}crop
✩ ${prefix}blur
✩ ${prefix}removebg
✩ ${prefix}remini
✩ ${prefix}tgsticker <link>
✩ ${prefix}take <packname>
✩ ${prefix}emojimix <emj1>+<emj2>
✩ ${prefix}igs <insta link>
✩ ${prefix}igsc <insta link>

━━━━━━━━━━━━━━━━━━━━

┏━━━━━━━━━━━━━❥❥❥
┃ 🌏 𝐆𝐀𝐋𝐋𝐄𝐑𝐘 𝐏𝐈𝐄𝐒
┗━━━━━━━━━━━━━❥❥❥
✩ ${prefix}pies <country>
✩ ${prefix}china
✩ ${prefix}indonesia
✩ ${prefix}japan
✩ ${prefix}korea
✩ ${prefix}india
✩ ${prefix}malaysia
✩ ${prefix}thailand

━━━━━━━━━━━━━━━━━━━━

┏━━━━━━━━━━━━━❥❥❥
┃ 🎮 𝐆𝐀𝐌𝐄𝐒 & 𝐀𝐑𝐂𝐀𝐃𝐄
┗━━━━━━━━━━━━━❥❥❥
✩ ${prefix}connect4 @user
✩ ${prefix}c4 @user
✩ c1–c7
✩ ${prefix}aviator <stake> <mult>
✩ ${prefix}crash <stake> <mult>
✩ ${prefix}tictactoe @user
✩ ${prefix}hangman
✩ ${prefix}guess <letter>
✩ ${prefix}trivia
✩ ${prefix}answer <answer>
✩ ${prefix}truth
✩ ${prefix}dare

━━━━━━━━━━━━━━━━━━━━

┏━━━━━━━━━━━━━❥❥❥
┃ 🤖 𝐀𝐈 & 𝐋𝐀𝐍𝐆𝐔𝐀𝐆𝐄
┗━━━━━━━━━━━━━❥❥❥
✩ ${prefix}gpt <question>
✩ ${prefix}gemini <question>
✩ ${prefix}imagine <prompt>
✩ ${prefix}flux <prompt>
✩ ${prefix}sora <prompt>
✩ ${prefix}tts <text>
✩ ${prefix}attp <text>
✩ ${prefix}lyrics <song>

━━━━━━━━━━━━━━━━━━━━

┏━━━━━━━━━━━━━❥❥❥
┃ 🎉 𝐒𝐎𝐂𝐈𝐀𝐋 & 𝐅𝐔𝐍
┗━━━━━━━━━━━━━❥❥❥
✩ ${prefix}roast @user
✩ ${prefix}flip
✩ ${prefix}coin
✩ ${prefix}meme
✩ ${prefix}joke
✩ ${prefix}quote
✩ ${prefix}fact
✩ ${prefix}8ball <question>
✩ ${prefix}compliment @user
✩ ${prefix}insult @user
✩ ${prefix}flirt
✩ ${prefix}shayari
✩ ${prefix}goodnight
✩ ${prefix}roseday
✩ ${prefix}character @user
✩ ${prefix}wasted @user
✩ ${prefix}ship @user
✩ ${prefix}simp @user
✩ ${prefix}stupid @user [text]

━━━━━━━━━━━━━━━━━━━━

┏━━━━━━━━━━━━━❥❥❥
┃ 🔤 𝐓𝐘𝐏𝐎𝐆𝐑𝐀𝐏𝐇𝐘 𝐒𝐓𝐔𝐃𝐈𝐎
┗━━━━━━━━━━━━━❥❥❥
✩ ${prefix}metallic <text>
✩ ${prefix}ice <text>
✩ ${prefix}snow <text>
✩ ${prefix}impressive <text>
✩ ${prefix}matrix <text>
✩ ${prefix}light <text>
✩ ${prefix}neon <text>
✩ ${prefix}devil <text>
✩ ${prefix}purple <text>
✩ ${prefix}thunder <text>
✩ ${prefix}leaves <text>
✩ ${prefix}1917 <text>
✩ ${prefix}arena <text>
✩ ${prefix}hacker <text>
✩ ${prefix}sand <text>
✩ ${prefix}blackpink <text>
✩ ${prefix}glitch <text>
✩ ${prefix}fire <text>

━━━━━━━━━━━━━━━━━━━━

┏━━━━━━━━━━━━━❥❥❥
┃ 📥 𝐌𝐄𝐃𝐈𝐀 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐄𝐑
┗━━━━━━━━━━━━━❥❥❥
✩ ${prefix}play <song name>
✩ ${prefix}song <song name>
✩ ${prefix}spotify <query>
✩ ${prefix}video <song name>
✩ ${prefix}instagram <link>
✩ ${prefix}facebook <link>
✩ ${prefix}tiktok <link>
✩ ${prefix}ytmp4 <link>

━━━━━━━━━━━━━━━━━━━━

┏━━━━━━━━━━━━━❥❥❥
┃ 🧩 𝐂𝐀𝐑𝐃𝐒 & 𝐄𝐅𝐅𝐄𝐂𝐓𝐒
┗━━━━━━━━━━━━━❥❥❥
✩ ${prefix}heart
✩ ${prefix}horny
✩ ${prefix}circle
✩ ${prefix}lgbt
✩ ${prefix}lolice
✩ ${prefix}simpcard
✩ ${prefix}tonikawa
✩ ${prefix}its-so-stupid
✩ ${prefix}namecard
✩ ${prefix}oogway
✩ ${prefix}oogway2
✩ ${prefix}tweet
✩ ${prefix}ytcomment
✩ ${prefix}comrade
✩ ${prefix}gay
✩ ${prefix}glass
✩ ${prefix}jail
✩ ${prefix}passed
✩ ${prefix}triggered

━━━━━━━━━━━━━━━━━━━━

┏━━━━━━━━━━━━━❥❥❥
┃ ⛩️ 𝐀𝐍𝐈𝐌𝐄 𝐑𝐄𝐀𝐂𝐓𝐈𝐎𝐍𝐒
┗━━━━━━━━━━━━━❥❥❥
✩ ${prefix}nom
✩ ${prefix}poke
✩ ${prefix}cry
✩ ${prefix}kiss
✩ ${prefix}pat
✩ ${prefix}hug
✩ ${prefix}wink
✩ ${prefix}facepalm
✩ ${prefix}quote
✩ ${prefix}loli

━━━━━━━━━━━━━━━━━━━━

┏━━━━━━━━━━━━━❥❥❥
┃ 💻 𝐑𝐄𝐏𝐎 & 𝐒𝐎𝐔𝐑𝐂𝐄
┗━━━━━━━━━━━━━❥❥❥
✩ ${prefix}git
✩ ${prefix}github
✩ ${prefix}sc
✩ ${prefix}script
✩ ${prefix}repo

━━━━━━━━━━━━━━━━━━━━

✩ Brought to you by ANICADE Tech

🚘 ❄️🌹${botName}🌹❄️
`.trim();

        // --- Send Menu With Optional Banner Image ---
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
