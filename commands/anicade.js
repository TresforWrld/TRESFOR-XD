/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/anicade.js
 * Description : Explains how to use Anime Anicade commands in TRESFOR-XD
 *               alongside the Anicade banner image.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { formatCard } = require('../lib/uiFormat');

function resolveAnicadeImagePath() {
    const candidates = [
        path.join(process.cwd(), 'assets', 'anicade.jpeg'),
        path.join(__dirname, '..', 'assets', 'anicade.jpeg'),
        path.join(process.cwd(), 'assests', 'anicade.jpeg'),
        path.join(__dirname, '..', 'assests', 'anicade.jpeg')
    ];
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) return candidate;
    }
    return null;
}

async function anicadeGuideCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const text = [
            '┏━━━━━━━━━━━━━❥❥❥',
            '┃ ⛩️ 𝐀𝐍𝐈𝐌𝐄 𝐀𝐍𝐈𝐂𝐀𝐃𝐄 𝐆𝐔𝐈𝐃𝐄',
            '┗━━━━━━━━━━━━━❥❥❥',
            '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
            '⊙ Source    : ANIME ANICADE',
            '⊙ Portal    : https://animeani.web.app',
            '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
            '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
            '⌬ *.anime <title>*     — Anime card + link',
            '⌬ *.animeani <title>*  — Same as .anime',
            '⌬ *.wallpaper <query>* — Anime wallpapers',
            '⌬ *.waifu / .roll*     — Anime character gacha',
            '⌬ *.harem / .wallet*   — View claims & balance',
            '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
            '━━━━━━━━━━━━━━━━━━━━',
            '#anime #animeani #anicade',
            '✩ Powered by ANICADE Tech'
        ].join('\n');

        const imagePath = resolveAnicadeImagePath();
        if (imagePath) {
            const imageBuffer = fs.readFileSync(imagePath);
            await sock.sendMessage(
                chatId,
                {
                    image: imageBuffer,
                    caption: text
                },
                { quoted: message }
            );
            return;
        }

        await sock.sendMessage(chatId, { text }, { quoted: message });
    } catch (err) {
        console.error('[ANICADE] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            {
                text: formatCard('⛩️ 𝐀𝐍𝐈𝐌𝐄 𝐀𝐍𝐈𝐂𝐀𝐃𝐄', [
                    'Portal : https://animeani.web.app',
                    'Use *.anime <title>* or *.animeani <title>*.'
                ], { includeFooterEmoji: false })
            },
            { quoted: message }
        );
    }
}

module.exports = anicadeGuideCommand;
