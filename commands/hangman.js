/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/hangman.js
 * Description : Interactive Hangman word game per chat in TRESFOR-XD banner
 *               style with input validation and async send safety.
 * ============================================================================ */

const settings = require('../settings');

const words = ['javascript','whatsapp','computer','elephant','rainbow','guitar','library','journey','planet','banana','football','zambia','lusaka','victoria','zambezi','copper','safari','keyboard','internet','chocolate','adventure','mountain','river','school','university','friendship','happiness','butterfly','pineapple','strawberry'];
const hangmanGames = {};

function formatHangmanBanner(lines, headerTag = '🎮 𝐇𝐀𝐍𝐆𝐌𝐀𝐍') {
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

async function safeSend(sock, chatId, lines, headerTag, quoted) {
    if (!sock || !chatId) return;
    try {
        await sock.sendMessage(
            chatId,
            { text: formatHangmanBanner(lines, headerTag) },
            quoted ? { quoted } : undefined
        );
    } catch (err) {
        console.error('[HANGMAN] Send error:', err?.message || err);
    }
}

// --- Start a New Hangman Game ---
async function startHangman(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    if (!sock || !chatId) return;

    const word = words[Math.floor(Math.random() * words.length)];
    const maskedArray = Array(word.length).fill('_');

    hangmanGames[chatId] = {
        word,
        maskedWord: maskedArray,
        guessedLetters: [],
        wrongGuesses: 0,
        maxWrongGuesses: 6
    };

    await safeSend(
        sock,
        chatId,
        [
            '𝐆𝐚𝐦𝐞 𝐒𝐭𝐚𝐫𝐭𝐞𝐝!',
            `𝐖𝐨𝐫𝐝   : ${maskedArray.join(' ')}`,
            `𝐓𝐫𝐢𝐞𝐬 : 6 𝐥𝐞𝐟𝐭`,
            '𝐆𝐮𝐞𝐬𝐬 : *.𝐠𝐮𝐞𝐬𝐬 <𝐥𝐞𝐭𝐭𝐞𝐫>*',
            `𝐁𝐲     : ${botName}`
        ],
        '🎮 𝐇𝐀𝐍𝐆𝐌𝐀𝐍 𝐒𝐓𝐀𝐑𝐓',
        message
    );
}

// --- Process a Letter Guess ---
async function guessLetter(sock, chatId, letter, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    if (!sock || !chatId) return;

    const game = hangmanGames[chatId];
    if (!game) {
        await safeSend(
            sock,
            chatId,
            [
                '⚠️ 𝐍𝐨 𝐀𝐜𝐭𝐢𝐯𝐞 𝐆𝐚𝐦𝐞',
                '𝐍𝐨 𝐠𝐚𝐦𝐞 𝐢𝐧 𝐩𝐫𝐨𝐠𝐫𝐞𝐬𝐬. 𝐒𝐭𝐚𝐫𝐭 𝐚 𝐧𝐞𝐰 𝐠𝐚𝐦𝐞 𝐰𝐢𝐭𝐡 *.𝐡𝐚𝐧𝐠𝐦𝐚𝐧*.'
            ],
            '🎮 𝐇𝐀𝐍𝐆𝐌𝐀𝐍',
            message
        );
        return;
    }

    const cleanLetter = String(letter || '').trim().toLowerCase();
    if (!/^[a-z]$/.test(cleanLetter)) {
        await safeSend(
            sock,
            chatId,
            [
                '⚠️ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐋𝐞𝐭𝐭𝐞𝐫',
                '𝐏𝐥𝐞𝐚𝐬𝐞 𝐠𝐮𝐞𝐬𝐬 𝐚 𝐬𝐢𝐧𝐠𝐥𝐞 𝐚𝐥𝐩𝐡𝐚𝐛𝐞𝐭 𝐥𝐞𝐭𝐭𝐞𝐫 (𝐚–𝐳).',
                '𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐠𝐮𝐞𝐬𝐬 𝐚*'
            ],
            '⚠️ 𝐇𝐀𝐍𝐆𝐌𝐀𝐍 𝐈𝐍𝐏𝐔𝐓',
            message
        );
        return;
    }

    const { word, guessedLetters, maskedWord, maxWrongGuesses } = game;

    if (guessedLetters.includes(cleanLetter)) {
        await safeSend(
            sock,
            chatId,
            [
                `🔁 𝐀𝐥𝐫𝐞𝐚𝐝𝐲 𝐆𝐮𝐞𝐬𝐬𝐞𝐝 : "${cleanLetter}"`,
                `𝐖𝐨𝐫𝐝 : ${maskedWord.join(' ')}`,
                '𝐓𝐫𝐲 𝐚𝐧𝐨𝐭𝐡𝐞𝐫 𝐥𝐞𝐭𝐭𝐞𝐫.'
            ],
            '🎮 𝐇𝐀𝐍𝐆𝐌𝐀𝐍',
            message
        );
        return;
    }

    guessedLetters.push(cleanLetter);

    if (word.includes(cleanLetter)) {
        for (let i = 0; i < word.length; i++) {
            if (word[i] === cleanLetter) {
                maskedWord[i] = cleanLetter;
            }
        }

        if (!maskedWord.includes('_')) {
            delete hangmanGames[chatId];
            await safeSend(
                sock,
                chatId,
                [
                    '🏆 𝐘𝐨𝐮 𝐖𝐨𝐧!',
                    `𝐂𝐨𝐧𝐠𝐫𝐚𝐭𝐮𝐥𝐚𝐭𝐢𝐨𝐧𝐬! 𝐘𝐨𝐮 𝐠𝐮𝐞𝐬𝐬𝐞𝐝 𝐭𝐡𝐞 𝐰𝐨𝐫𝐝 : *${word}*`,
                    `𝐆𝐮𝐞𝐬𝐬𝐞𝐬 : ${guessedLetters.join(', ')}`,
                    `𝐁𝐲      : ${botName}`
                ],
                '🎉 𝐇𝐀𝐍𝐆𝐌𝐀𝐍 𝐕𝐈𝐂𝐓𝐎𝐑𝐘',
                message
            );
            return;
        }

        await safeSend(
            sock,
            chatId,
            [
                `✅ 𝐆𝐨𝐨𝐝 𝐆𝐮𝐞𝐬𝐬 : "${cleanLetter}"`,
                `𝐖𝐨𝐫𝐝       : ${maskedWord.join(' ')}`,
                `𝐓𝐫𝐢𝐞𝐬      : ${maxWrongGuesses - game.wrongGuesses} 𝐥𝐞𝐟𝐭`,
                `𝐆𝐮𝐞𝐬𝐬𝐞𝐝   : ${guessedLetters.join(', ')}`
            ],
            '🎮 𝐇𝐀𝐍𝐆𝐌𝐀𝐍',
            message
        );
    } else {
        game.wrongGuesses += 1;
        const triesLeft = maxWrongGuesses - game.wrongGuesses;

        if (game.wrongGuesses >= maxWrongGuesses) {
            delete hangmanGames[chatId];
            await safeSend(
                sock,
                chatId,
                [
                    '💀 𝐆𝐚𝐦𝐞 𝐎𝐯𝐞𝐫!',
                    `𝐓𝐡𝐞 𝐰𝐨𝐫𝐝 𝐰𝐚𝐬 : *${word}*`,
                    `𝐆𝐮𝐞𝐬𝐬𝐞𝐝     : ${guessedLetters.join(', ')}`,
                    `𝐁𝐲         : ${botName}`
                ],
                '🎮 𝐇𝐀𝐍𝐆𝐌𝐀𝐍 𝐎𝐕𝐄𝐑',
                message
            );
            return;
        }

        await safeSend(
            sock,
            chatId,
            [
                `❌ 𝐖𝐫𝐨𝐧𝐠 𝐆𝐮𝐞𝐬𝐬 : "${cleanLetter}"`,
                `𝐖𝐨𝐫𝐝       : ${maskedWord.join(' ')}`,
                `𝐓𝐫𝐢𝐞𝐬      : ${triesLeft} 𝐥𝐞𝐟𝐭`,
                `𝐆𝐮𝐞𝐬𝐬𝐞𝐝   : ${guessedLetters.join(', ')}`
            ],
            '🎮 𝐇𝐀𝐍𝐆𝐌𝐀𝐍',
            message
        );
    }
}

module.exports = { startHangman, guessLetter, isHangmanActive: (chatId) => Boolean(hangmanGames[chatId]) };
