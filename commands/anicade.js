/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/anicade.js
 * Description : Explains how to use Anime Anicade commands in TRESFOR-XD.
 * ============================================================================ */

const { formatCard } = require('../lib/uiFormat');

async function anicadeGuideCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const text = [
            '┏━━━━━━━━━━━━━❥❥❥',
            '┃ 🌸 𝐀𝐍𝐈𝐌𝐄 𝐀𝐍𝐈𝐂𝐀𝐃𝐄 𝐆𝐔𝐈𝐃𝐄',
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

        await sock.sendMessage(chatId, { text }, { quoted: message });
    } catch (err) {
        console.error('[ANICADE] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            {
                text: formatCard('🌸 𝐀𝐍𝐈𝐌𝐄 𝐀𝐍𝐈𝐂𝐀𝐃𝐄', [
                    'Portal : https://animeani.web.app',
                    'Use *.anime <title>* or *.animeani <title>*.'
                ], { includeFooterEmoji: false })
            },
            { quoted: message }
        );
    }
}

module.exports = anicadeGuideCommand;
