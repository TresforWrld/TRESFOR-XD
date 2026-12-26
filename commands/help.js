/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/help.js
 * Description : Displays the TRESFOR-XD command menu with live active command
 *               count, alphabetically sorted sections and commands per section,
 *               a section list command, a single-section filter command, and a
 *               1-month New Commands section using the TRESFOR-XD Unicode frame,
 *               tiny-caps footer, and newsletter context.
 * ============================================================================ */

const settings = require('../settings');
const { sendOptionMenu, getChoice } = require('../lib/downloadOptions');
const fs = require('fs');
const path = require('path');

const ONE_MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const TODAY_ADDED_AT = '2026-12-11T00:00:00Z';
const UPDATE_ADDED_AT = '2026-12-12T00:00:00Z';
const UNI_ADDED_AT = '2026-12-12T00:00:00Z';
const EXTRA_ADDED_AT = '2026-12-12T21:00:00Z';

const DEFAULT_NEWSLETTER_JID = '120363426535495815@newsletter';
const DEFAULT_NEWSLETTER_NAME = 'TRESFOR-XD • ANICADE™ TECH';
const DEFAULT_NEWSLETTER_MSG_ID = 101;

const SMALL_CAPS_MAP = {
    a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ',
    j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ',
    s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ',
    A: 'ᴀ', B: 'ʙ', C: 'ᴄ', D: 'ᴅ', E: 'ᴇ', F: 'ꜰ', G: 'ɢ', H: 'ʜ', I: 'ɪ',
    J: 'ᴊ', K: 'ᴋ', L: 'ʟ', M: 'ᴍ', N: 'ɴ', O: 'ᴏ', P: 'ᴘ', Q: 'ǫ', R: 'ʀ',
    S: 'ꜱ', T: 'ᴛ', U: 'ᴜ', V: 'ᴠ', W: 'ᴡ', X: 'x', Y: 'ʏ', Z: 'ᴢ'
};

function toTinyCaps(text = '') {
    return String(text)
        .split('')
        .map((ch) => SMALL_CAPS_MAP[ch] || ch)
        .join('');
}

function buildTinyCapsFooter(brandName = 'TRESFOR-XD') {
    return `> *© ${toTinyCaps(`powered by ${brandName}`)}*`;
}

function getNewsletterContext(mentions = []) {
    const newsletterJid = String(
        settings.newsletterJid ||
        process.env.NEWSLETTER_JID ||
        global.newsletterJid ||
        DEFAULT_NEWSLETTER_JID
    ).trim();

    const newsletterName = String(
        settings.newsletterName ||
        process.env.NEWSLETTER_NAME ||
        global.newsletterName ||
        DEFAULT_NEWSLETTER_NAME
    ).trim();

    const serverMessageId = Number(
        settings.newsletterServerMessageId ||
        process.env.NEWSLETTER_MSG_ID ||
        global.newsletterServerMessageId ||
        DEFAULT_NEWSLETTER_MSG_ID
    );

    return {
        contextInfo: {
            forwardingScore: 999,
            isForwarded: true,
            ...(Array.isArray(mentions) && mentions.length > 0 ? { mentionedJid: mentions } : {}),
            ...(newsletterJid
                ? {
                      forwardedNewsletterMessageInfo: {
                          newsletterJid,
                          newsletterName,
                          serverMessageId: Number.isFinite(serverMessageId) ? serverMessageId : DEFAULT_NEWSLETTER_MSG_ID
                      }
                  }
                : {})
        }
    };
}

function resolveSenderInfo(message) {
    const senderJid = message?.key?.participant || message?.key?.remoteJid || '';
    const senderTag = String(senderJid).split('@')[0].split(':')[0];
    return {
        userDisplay: senderTag ? `@${senderTag}` : '@User',
        mentions: senderJid && senderJid.includes('@') ? [senderJid] : []
    };
}

function resolveModeLabel() {
    try {
        const modePath = path.join(process.cwd(), 'data', 'messageCount.json');
        if (fs.existsSync(modePath)) {
            const parsed = JSON.parse(fs.readFileSync(modePath, 'utf8'));
            if (typeof parsed.isPublic === 'boolean') {
                return parsed.isPublic ? 'Public' : 'Private';
            }
        }
    } catch (_) {}
    return 'Public';
}

function formatRuntime(totalSeconds = process.uptime()) {
    let sec = Math.max(0, Math.floor(totalSeconds));
    const d = Math.floor(sec / 86400); sec %= 86400;
    const h = Math.floor(sec / 3600); sec %= 3600;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return d > 0 ? `${d}d ${h}h ${m}m ${s}s` : `${h}h ${m}m ${s}s`;
}

// Menu top box: JAWAD-MD field order (Owner, Commands, Runtime, Prefix,
// Mode, Version, then Deploy/Powered necessities) rendered in
// TRESFOR-XD's existing universal Unicode style. Do not change glyphs.
function buildTopBoxLines({ botName = '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃', prefix = '.', mode = 'Public' } = {}) {
    const totalCommands = getMenuSections(prefix)
        .reduce((sum, sec) => sum + sec.commands.length, 0);
    return [
        `╭┅┅┅『 *${botName}* 』┅┅┅┈⊷`,
        `┃ ⌬ 𝐎𝐰𝐧𝐞𝐫 : ${settings.botOwner || 'Tresfor Wrld'}`,
        `┃ ⌬ 𝐂𝐨𝐦𝐦𝐚𝐧𝐝𝐬 : ${totalCommands}`,
        `┃ ⌬ 𝐑𝐮𝐧𝐭𝐢𝐦𝐞 : ${formatRuntime()}`,
        `┃ ⌬ 𝐏𝐫𝐞𝐟𝐢𝐱 : ${prefix}`,
        `┃ ⌬ 𝐌𝐨𝐝𝐞 : ${mode}`,
        `┃ ⌬ 𝐕𝐞𝐫𝐬𝐢𝐨𝐧 : ${settings.version || '2.0'}`,
        `┃ ⌬ 𝐃𝐞𝐩𝐥𝐨𝐲 : anicadetech.web.app/bots`,
        `┃ ⌬ 𝐏𝐨𝐰𝐞𝐫𝐞𝐝 : ANICADE™ TECH`
    ];
}

function getRawMenuSections(prefix) {
    return [
        {
            title: '🌐 CORE INFO',
            commands: [
                { cmd: `${prefix}cmdsections` },
                { cmd: `${prefix}sec <name|#>` },
                { cmd: `${prefix}new` },
                { cmd: `${prefix}requestcmd <idea>` },
                { cmd: `${prefix}topmembers` },
                { cmd: `${prefix}categories` },
                { cmd: `${prefix}help` },
                { cmd: `${prefix}menu` },
                { cmd: `${prefix}newcmds`, addedAt: '2026-12-09T19:28:00Z' },
                { cmd: `${prefix}progresscmds`, addedAt: '2026-12-10T00:00:00Z' },
                { cmd: `${prefix}pacecmds`, addedAt: '2026-12-10T00:00:00Z' },
                { cmd: `${prefix}reqcmd <idea>`, addedAt: '2026-12-10T00:00:00Z' },
                { cmd: `${prefix}cmdreqs [clear]`, addedAt: '2026-12-10T00:00:00Z' },
                { cmd: `${prefix}sections`, addedAt: TODAY_ADDED_AT },
                { cmd: `${prefix}section <name|#>`, addedAt: TODAY_ADDED_AT },
                { cmd: `${prefix}info`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}ping` },
                { cmd: `${prefix}alive` },
                { cmd: `${prefix}owner` },
                { cmd: `${prefix}groupinfo` },
                { cmd: `${prefix}staff` },
                { cmd: `${prefix}admins` },
                { cmd: `${prefix}jid` },
                { cmd: `${prefix}url` },
                { cmd: `${prefix}vv` },
                { cmd: `${prefix}vv2`, addedAt: TODAY_ADDED_AT },
                { cmd: `${prefix}getpp <@user/reply>`, addedAt: UNI_ADDED_AT }
            ]
        },
        {
            title: '👮 GROUP ADMIN',
            commands: [
                { cmd: `${prefix}infogp` },
                { cmd: `${prefix}infogrupo` },
                { cmd: `${prefix}listreqs` },
                { cmd: `${prefix}anularlink` },
                { cmd: `${prefix}listadmin` },
                { cmd: `${prefix}revoke` },
                { cmd: `${prefix}antimention <on/off>` },
                { cmd: `${prefix}add <number/@user>`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}antigroupmention <on/off/kick>`, addedAt: '2026-12-10T00:00:00Z' },
                { cmd: `${prefix}save [phone/@user/latest/list]`, addedAt: '2026-12-09T19:28:00Z' },
                { cmd: `${prefix}savestatus [phone/@user/latest/list]`, addedAt: '2026-12-09T19:28:00Z' },
                { cmd: `${prefix}history <on/off>`, addedAt: '2026-12-09T19:28:00Z' },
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
                { cmd: `${prefix}setgpp` },
                { cmd: `${prefix}end`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}gcpp`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}vote <q|opt|opt>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}vote2 <question>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}updategname <name>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}updategdesc <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}setwelcome <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}setgoodbye <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}grouplink`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}warnlist`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}accept`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}reject`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}requests`, addedAt: '2026-12-26T00:00:00Z' }
            ]
        },
        {
            title: '🔐 OWNER CONTROLS',
            commands: [
                { cmd: `${prefix}clearsesi` },
                { cmd: `${prefix}areact <on/off>` },
                { cmd: `${prefix}autoreaction <on/off>` },
                { cmd: `${prefix}tostatus [text/media]`, addedAt: '2026-12-10T00:00:00Z' },
                { cmd: `${prefix}broadcast [scope] <message>`, addedAt: '2026-12-09T19:28:00Z' },
                { cmd: `${prefix}bc [scope] <message>`, addedAt: '2026-12-09T19:28:00Z' },
                { cmd: `${prefix}mode <public/private>` },
                { cmd: `${prefix}settings` },
                { cmd: `${prefix}checkupdate`, addedAt: UPDATE_ADDED_AT },
                { cmd: `${prefix}update`, addedAt: UPDATE_ADDED_AT },
                { cmd: `${prefix}clearsession` },
                { cmd: `${prefix}cleartmp` },
                { cmd: `${prefix}antidelete` },
                { cmd: `${prefix}antivv <on/off>`, addedAt: TODAY_ADDED_AT },
                { cmd: `${prefix}antiviewonce <on/off>`, addedAt: TODAY_ADDED_AT },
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
                { cmd: `${prefix}sudo` },
                { cmd: `${prefix}sitescan <domain> [deep]`, addedAt: EXTRA_ADDED_AT }
            ]
        },
        {
            title: '🤖 MINI BOT',
            commands: [
                { cmd: `${prefix}minibot pair <number>`, addedAt: '2026-12-09T19:28:00Z' },
                { cmd: `${prefix}minibot refresh [number]`, addedAt: '2026-12-09T19:28:00Z' },
                { cmd: `${prefix}minibot status`, addedAt: '2026-12-09T19:28:00Z' },
                { cmd: `${prefix}minibot disconnect [number]`, addedAt: '2026-12-09T19:28:00Z' },
                { cmd: `${prefix}minibot panel`, addedAt: '2026-12-09T19:28:00Z' },
                { cmd: `${prefix}mb <subcmd>`, addedAt: '2026-12-09T19:28:00Z' },
                { cmd: `${prefix}pair <number>`, addedAt: '2026-12-09T19:28:00Z' },
                { cmd: `${prefix}relink [number]`, addedAt: '2026-12-09T19:28:00Z' }
            ]
        },
        {
            title: '🎓 UNIVERSITY',
            commands: [
                { cmd: `${prefix}dict <word>` },
                { cmd: `${prefix}thesaurus <word>` },
                { cmd: `${prefix}finddoc <topic>` },
                { cmd: `${prefix}translate <text> <lang>` },
                { cmd: `${prefix}cancelremind <id>` },
                { cmd: `${prefix}myreminders` },
                { cmd: `${prefix}define <word>`, addedAt: '2026-12-10T00:00:00Z' },
                { cmd: `${prefix}docfind <topic> [pdf|doc|md]`, addedAt: '2026-12-10T00:00:00Z' },
                { cmd: `${prefix}cite <auth|yr|title|src>`, addedAt: '2026-12-10T00:00:00Z' },
                { cmd: `${prefix}outline <topic>`, addedAt: '2026-12-10T00:00:00Z' },
                { cmd: `${prefix}arxiv <topic>`, addedAt: UNI_ADDED_AT },
                { cmd: `${prefix}gdrive <link> [pdf]`, addedAt: UNI_ADDED_AT },
                { cmd: `${prefix}wiki <topic>`, addedAt: UNI_ADDED_AT },
                { cmd: `${prefix}synonym <word>`, addedAt: UNI_ADDED_AT },
                { cmd: `${prefix}gpa <grade:credits ...>`, addedAt: UNI_ADDED_AT },
                { cmd: `${prefix}remind <when> <message>`, addedAt: UNI_ADDED_AT },
                { cmd: `${prefix}reminders`, addedAt: UNI_ADDED_AT },
                { cmd: `${prefix}unremind <id|all>`, addedAt: UNI_ADDED_AT },
                { cmd: `${prefix}antonym <word>`, addedAt: UNI_ADDED_AT },
                { cmd: `${prefix}scholar <question>`, addedAt: UNI_ADDED_AT },
                { cmd: `${prefix}refs [style]`, addedAt: UNI_ADDED_AT },
                { cmd: `${prefix}evidence <statement>`, addedAt: UNI_ADDED_AT },
                { cmd: `${prefix}essayplan <question>`, addedAt: UNI_ADDED_AT },
                { cmd: `${prefix}grammar <text>`, addedAt: UNI_ADDED_AT },
                { cmd: `${prefix}wordcount (reply)`, addedAt: UNI_ADDED_AT },
                { cmd: `${prefix}calc <expression>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}convert <value> <from> <to>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}element <symbol/name>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}percentage <part> <whole>`, addedAt: '2026-12-25T00:00:00Z' }
            ]
        },
        {
            title: '🎌 ANIME ANICADE',
            commands: [
                { cmd: `${prefix}anirec` },
                { cmd: `${prefix}anisite` },
                { cmd: `${prefix}animewall` },
                { cmd: `${prefix}animu` },
                { cmd: `${prefix}animuquote` },
                { cmd: `${prefix}randanime` },
                { cmd: `${prefix}watchanime <title>` },
                { cmd: `${prefix}wallpaper <query>` },
                { cmd: `${prefix}awall` },
                { cmd: `${prefix}anicade`, addedAt: '2026-12-10T00:00:00Z' },
                { cmd: `${prefix}anime <title>`, addedAt: '2026-12-10T00:00:00Z' },
                { cmd: `${prefix}animerec`, addedAt: TODAY_ADDED_AT },
                { cmd: `${prefix}index <A-Z|#>`, addedAt: TODAY_ADDED_AT },
                { cmd: `${prefix}animeani <title>`, addedAt: '2026-12-10T00:00:00Z' },
                { cmd: `${prefix}animesite`, addedAt: TODAY_ADDED_AT }
            ]
        },
        {
            title: '🛠️ USEFUL TOOLS',
            commands: [
                { cmd: `${prefix}tourl (reply media)` },
                { cmd: `${prefix}screenshot <link>` },
                { cmd: `${prefix}ssweb <link>` },
                { cmd: `${prefix}iss` },
                { cmd: `${prefix}app <name>` },
                { cmd: `${prefix}calc <expression>`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}qr <text>`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}shorten <link>`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}short <link>`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}trt <text> <lang>` },
                { cmd: `${prefix}ss <link>` },
                { cmd: `${prefix}weather <city>` },
                { cmd: `${prefix}news` },
                { cmd: `${prefix}hash <text>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}base64 <text>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}binary <text>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}ascii <text>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}age <YYYY-MM-DD>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}currency <amt> <from> <to>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}crypto <coin>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}earthquake`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}npm <package>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}gitstalk <user>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}wthr <city>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}clock [timezone]`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}cd <seconds>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}type <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}cricket`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}circket`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}crescent`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}cupcoming`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}csearch <team>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}bibleverse`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}quranverse`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}football <team>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}goldprice`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}iplookup <ip>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}whois <domain>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}botinfo`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}serverinfo`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}ownercard`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}donate`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}dlnpm <package>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}manga <title>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}speedtest`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}fetch <link>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}praytime <city>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}surah <1-114/name>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}structure`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}mee`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}getlid`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}note <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}notes`, addedAt: '2026-12-26T00:00:00Z' }
            ]
        },
        {
            title: '🤖 AI CHAT',
            commands: [
                { cmd: `${prefix}dalle <prompt>` },
                { cmd: `${prefix}gpt <question>` },
                { cmd: `${prefix}gemini <question>` },
                { cmd: `${prefix}imagine <prompt>` },
                { cmd: `${prefix}flux <prompt>` },
                { cmd: `${prefix}sora <prompt>` },
                { cmd: `${prefix}tts <text>` },
                { cmd: `${prefix}attp <text>` },
                { cmd: `${prefix}lyrics <song>` },
                { cmd: `${prefix}diffusion <prompt>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}bananagen <prompt>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}qwen <question>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}allam <question>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}txt2video <prompt>`, addedAt: EXTRA_ADDED_AT }
            ]
        },
        {
            title: '📥 MEDIA DOWNLOADS',
            commands: [
                { cmd: `${prefix}mp3 <song>` },
                { cmd: `${prefix}music <song>` },
                { cmd: `${prefix}ytmp3 <link>` },
                { cmd: `${prefix}ig <link>` },
                { cmd: `${prefix}insta <link>` },
                { cmd: `${prefix}gdl <link>` },
                { cmd: `${prefix}movie <title>`, addedAt: '2026-12-10T00:00:00Z' },
                { cmd: `${prefix}apk <app name>`, addedAt: '2026-12-10T00:00:00Z' },
                { cmd: `${prefix}yvideo <video name>`, addedAt: '2026-12-09T19:28:00Z' },
                { cmd: `${prefix}toaudio (reply video)`, addedAt: '2026-12-09T19:28:00Z' },
                { cmd: `${prefix}play <song name>` },
                { cmd: `${prefix}song <song name>` },
                { cmd: `${prefix}spotify <query>` },
                { cmd: `${prefix}video <song name>` },
                { cmd: `${prefix}instagram <link>` },
                { cmd: `${prefix}facebook <link>` },
                { cmd: `${prefix}pin <link>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}pinterest <link>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}tiktok <link>` },
                { cmd: `${prefix}ytmp4 <link>` }
            ]
        },
        {
            title: '🎨 MEDIA EDITOR',
            commands: [
                { cmd: `${prefix}emix <emj1>+<emj2>` },
                { cmd: `${prefix}enhance (reply image)` },
                { cmd: `${prefix}upscale (reply image)` },
                { cmd: `${prefix}rmbg (reply image)` },
                { cmd: `${prefix}nobg (reply image)` },
                { cmd: `${prefix}steal <packname>` },
                { cmd: `${prefix}tg <link>` },
                { cmd: `${prefix}stickertelegram <link>` },
                { cmd: `${prefix}telesticker <link>` },
                { cmd: `${prefix}spack <pack>` },
                { cmd: `${prefix}ssearch <query>` },
                { cmd: `${prefix}tomp3 (reply video)` },
                { cmd: `${prefix}audiosticker (reply audio)`, addedAt: '2026-12-09T19:28:00Z' },
                { cmd: `${prefix}asticker (reply audio)`, addedAt: '2026-12-09T19:28:00Z' },
                { cmd: `${prefix}sticker` },
                { cmd: `${prefix}s` },
                { cmd: `${prefix}simage` },
                { cmd: `${prefix}crop` },
                { cmd: `${prefix}blur` },
                { cmd: `${prefix}removebg` },
                { cmd: `${prefix}remini` },
                { cmd: `${prefix}tgsticker <link>` },
                { cmd: `${prefix}stickerpack <pack>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}stickersearch <query>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}take <packname>` },
                { cmd: `${prefix}emojimix <emj1>+<emj2>` },
                { cmd: `${prefix}igs <insta link>` },
                { cmd: `${prefix}igsc <insta link>` },
                { cmd: `${prefix}toimg`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}tomp4`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}fakechat <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}colorize`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}unblur`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}blurface`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}removebg2`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}animegirl4`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}animegirl5`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}dog`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}upscale1`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}upscale2`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}upscale3`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}upscale4`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}upscale5`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}upscale6`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}upscale7`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}upscale8`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}upscale9`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}upscale10`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}upscale11`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}upscale12`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}upscale13`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}upscale14`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}upscale15`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}upscale16`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}enhance1`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}enhance4`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}enhance8`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}enhance16`, addedAt: '2026-12-26T00:00:00Z' }
            ]
        },
        {
            title: '🔤 TEXT STUDIO',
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
            title: '🎮 ARCADE GAMES',
            commands: [
                { cmd: `${prefix}move <1-9>` },
                { cmd: `${prefix}surrender` },
                { cmd: `${prefix}gn <number>` },
                { cmd: `${prefix}connect4 @user`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}c4 @user`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: 'c1-c7', addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}aviator <stake> <mult>`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}crash <stake> <mult>`, addedAt: '2026-12-09T00:00:00Z' },
                { cmd: `${prefix}tictactoe @user` },
                { cmd: `${prefix}hangman` },
                { cmd: `${prefix}guess <letter|answer>` },
                { cmd: `${prefix}trivia` },
                { cmd: `${prefix}answer <answer>` },
                { cmd: `${prefix}truth` },
                { cmd: `${prefix}dare` },
                { cmd: `${prefix}wordle`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}scramble`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}riddle`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}guessflag`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}hint`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}rps <rock|paper|scissors>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}dice`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}slots`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}wyr`, addedAt: EXTRA_ADDED_AT }
            ]
        },
        {
            title: '🌸 WAIFU RANKS',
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
            title: '🎉 SOCIAL FUN',
            commands: [
                { cmd: `${prefix}shayri` },
                { cmd: `${prefix}vibecheck @user` },
                { cmd: `${prefix}lovenight @user` },
                { cmd: `${prefix}char @user` },
                { cmd: `${prefix}charcheck @user` },
                { cmd: `${prefix}waste @user` },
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
                { cmd: `${prefix}stupid @user [text]` },
                { cmd: `${prefix}emoji`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}fan @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}cake @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}pickup`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}rizz @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}shipname <a> <b>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}chad @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}greenflag`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}horoscope <sign>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}lurk @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}marige @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}technologia @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}taroun @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}runmureed`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}bacha`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}bachi`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}repeat <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}nikal @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}fing @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}loading`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}spinner`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}rocket`, addedAt: '2026-12-26T00:00:00Z' }
            ]
        },
        {
            title: '🧩 CARDS EFFECTS',
            commands: [
                { cmd: `${prefix}itssostupid` },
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
            title: '⛩️ ANIME REACTIONS',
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
                { cmd: `${prefix}loli` },
                { cmd: `${prefix}shoot @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sleep @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}smile @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}peck @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}blush @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}feed @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}shocked @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}bored @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}handhold @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}surprised @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}tired @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sigh @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}nuzzle @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}headbang @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}nosebleed @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}bully @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}kill @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}cosplay`, addedAt: '2026-12-26T00:00:00Z' }
            ]
        },
        {
            title: '🌏 GALLERY PIES',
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
            title: '🎚️ AUDIO EFFECTS',
            commands: [
                { cmd: `${prefix}bass`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}deep`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}blown`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}earrape`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}fast`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}slow`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}fat`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}squirrel`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}nightcore`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}robot`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}areverse`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}8d`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}echo`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}reverb`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}vibrato`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}tremolo`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}radio`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}alien`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}volume <0.1-10>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}tempo <0.25-4>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}audiofx`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}sound`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sound1`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sound2`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sound3`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sound4`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sound5`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sound6`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sound7`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sound8`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sound9`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sound10`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sound11`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sound12`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sound13`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sound14`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sound15`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sound16`, addedAt: '2026-12-26T00:00:00Z' }
            ]
        },
        {
            title: '✨ AI PHOTO STYLES',
            commands: [
                { cmd: `${prefix}toanime`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}ghibli`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}tochibi`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}tocartoon`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}topixar`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}todisney`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}tomanga`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}tofigure`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}toroblox`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}topolaroid`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}tobald`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}editai <change>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}imageedit <change>`, addedAt: EXTRA_ADDED_AT }
            ]
        },
        {
            title: '🛡️ GROUP PROTECTION',
            commands: [
                { cmd: `${prefix}antibot <on/off>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}antispam <on/off>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}slowmode <secs/off>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}antifakenumber <on/off>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}antichannelfwd <on/off>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}acceptall`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}rejectall`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}listrequest`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}lockat <HH:MM>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}unlockat <HH:MM>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}cancellock`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}cancelunlock`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}kickall`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}rules [set/clear]`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}afk [reason]`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}poll <q|a|b>`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}autopoll [on/off]`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}linksite`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}tagadmins`, addedAt: EXTRA_ADDED_AT },
                { cmd: `${prefix}antigcstatus <on/off>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}gcstatus <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}gcstatus2`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}delgcstatus`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}chreact`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}chreact2`, addedAt: '2026-12-26T00:00:00Z' }
            ]
        },
        {
            title: '🤖 AI MODELS',
            commands: [
                { cmd: `${prefix}ai <question>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}chatgpt <question>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}gpt4 <question>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}gpt5 <question>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}gemini25 <question>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}deepseek <question>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}claude <question>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}grok <question>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}llama3 <question>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}mistral <question>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}copilot <question>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}perplexity <question>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}qwen3 <question>`, addedAt: '2026-12-25T00:00:00Z' }
            ]
        },
        {
            title: '✨ EXTRA FUN',
            commands: [
                { cmd: `${prefix}aura @user`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}compatibility @user`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}lovetest @user`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}sigma @user`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}boyfriend @user`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}girlfriend @user`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}bestfriend @user`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}clap @user`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}dance @user`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}bonk @user`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}neko`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}megumin`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}maid`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}garl`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}boydp1`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp2`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp3`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp4`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp5`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp6`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp7`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp8`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp9`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp10`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp11`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp12`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp13`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp14`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp15`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp16`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp17`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp18`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp19`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp20`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp21`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}boydp22`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp1`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp2`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp3`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp4`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp5`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp6`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp7`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp8`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp9`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp10`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp11`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp12`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp13`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp14`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp15`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp16`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp17`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp18`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp19`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp20`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp21`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}girldp22`, addedAt: '2026-12-26T00:00:00Z' }
            ]
        },
        {
            title: '📥 EXTRA DOWNLOAD',
            commands: [
                { cmd: `${prefix}dl <link>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}igdl <link>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}ttdl <link>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}fbdl <link>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}gitclone <link>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}yts <song>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}drama <title>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}cartoon <title>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}chipmunk`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}baby`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}demon`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}toptt`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}igmp3 <link>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}pindl <link/query>`, addedAt: '2026-12-26T00:00:00Z' }
            ]
        },
        {
            title: '🎨 LOGO & FONTS',
            commands: [
                { cmd: `${prefix}logo <text>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}advglow <text>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}amongus <text>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}galaxy <text>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}clouds <text>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}beach <text>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}typography <text>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}font1 <text>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}fancy <text>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}font <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font2 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font3 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font4 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font5 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font6 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font7 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font8 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font9 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font10 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font11 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font12 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font13 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font14 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font15 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font16 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font17 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font18 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font19 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font20 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font21 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font22 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font23 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font24 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font25 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font26 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font27 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font28 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font29 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font30 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font31 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font32 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font33 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font34 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font35 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font36 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font37 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font38 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font39 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font40 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font41 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font42 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font43 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font44 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font45 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font46 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font47 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font48 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font49 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font50 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font51 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font52 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font53 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font54 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font55 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font56 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font57 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font58 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font59 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font60 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font61 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font62 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font63 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font64 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font65 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font66 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font67 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font68 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font69 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font70 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font71 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font72 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font73 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font74 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font75 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font76 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font77 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font78 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font79 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font80 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font81 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font82 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font83 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font84 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font85 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font86 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font87 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font88 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font89 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font90 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font91 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font92 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font93 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font94 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font95 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font96 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font97 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font98 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font99 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font100 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font101 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font102 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font103 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font104 <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}font105 <text>`, addedAt: '2026-12-26T00:00:00Z' }
            ]
        },
        {
            title: '👑 EXTRA OWNER',
            commands: [
                { cmd: `${prefix}restart`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}shutdown`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}setppbot`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}block @user`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}unblock @user`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}blocklist`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}getbio @user`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}leave`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}uptime`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}link`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}join <link>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}everyone`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}ttt bot`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}guessnumber`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}rps [rock/paper/scissors]`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}dicebot`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}cpp`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}itquiz`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}binary`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}scores`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}c4 bot`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}mathquiz`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}anagram`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}lottery`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}bmi <kg> <m>`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}password`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}sreact`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}audiosticker`, addedAt: '2026-12-25T00:00:00Z' },
                { cmd: `${prefix}status`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}status2`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}paymsg <amount>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}fs1`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}fs2`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}un1 @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}un2 @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}anticallmsg <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sts`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}rs`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}caption <text>`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}getimage`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}ping2`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}menu2`, addedAt: '2026-12-26T00:00:00Z' }
            ]
        },
        {
            title: '🧙 FANTASY ROLEPLAY',
            commands: [
                { cmd: `${prefix}tsunami @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}volcano @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}tornado @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}hurricane @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}alieninvasion @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}zombie @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}vampire @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}werewolf @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}wizardmagic @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}fairy @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}mermaid @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}dragonfire @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}phoenix @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}pegasus @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}centaur @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}griffin @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}cyborg @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}ninja @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}samurai @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}viking @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}pirate @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}knight @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}gladiator @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}spartan @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}pharaoh @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}mayan @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}atlantis @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}olympus @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}valhalla @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}shaman @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}witchspell @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}necromancer @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}alchemist @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}monk @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}yogi @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}guru @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sage @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}mystic @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}oracle @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}sorcerer @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}enchanter @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}conjurer @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}illusionist @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}diviner @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}seer @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}prophet @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}astral @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}medium @user`, addedAt: '2026-12-26T00:00:00Z' },
                { cmd: `${prefix}telepath @user`, addedAt: '2026-12-26T00:00:00Z' }
            ]
        },
        {
            title: '💻 REPO SOURCE',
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

function stripLeadingDecoration(text) {
    return String(text || '')
        .replace(/^[^\p{L}\p{N}]+/gu, '')
        .trim();
}

function formatSectionTitle(title) {
    return String(title || '').normalize('NFKC').toUpperCase();
}

function compareAlphabetical(a, b) {
    return String(a || '').localeCompare(String(b || ''), undefined, {
        numeric: true,
        sensitivity: 'base'
    });
}

function getMenuSections(prefix) {
    const rawSections = getRawMenuSections(prefix);

    return rawSections
        .map((section) => {
            const sortedCommands = [...(section.commands || [])].sort((a, b) =>
                compareAlphabetical(
                    stripLeadingDecoration(a?.cmd),
                    stripLeadingDecoration(b?.cmd)
                )
            );
            return {
                ...section,
                title: formatSectionTitle(section.title),
                commands: sortedCommands
            };
        })
        .sort((a, b) =>
            compareAlphabetical(
                stripLeadingDecoration(a?.title),
                stripLeadingDecoration(b?.title)
            )
        );
}

function parseAddedTimestamp(addedAt) {
    if (!addedAt) return NaN;
    return typeof addedAt === 'number' ? addedAt : Date.parse(addedAt);
}

function isWithinOneMonth(addedAt, nowMs = Date.now()) {
    const addedMs = parseAddedTimestamp(addedAt);
    if (!Number.isFinite(addedMs)) return false;
    const ageMs = nowMs - addedMs;
    return ageMs >= 0 && ageMs <= ONE_MONTH_MS;
}

function getLatestAddedLabel(allCommands) {
    let latestMs = -Infinity;
    for (const item of allCommands) {
        const ts = parseAddedTimestamp(item?.addedAt);
        if (Number.isFinite(ts) && ts > latestMs) {
            latestMs = ts;
        }
    }
    if (!Number.isFinite(latestMs)) {
        return 'No recorded new-command date';
    }
    return new Date(latestMs).toUTCString();
}

function buildNewCommandsSection(allCommands, nowMs = Date.now()) {
    const recentCommands = allCommands
        .filter((item) => isWithinOneMonth(item.addedAt, nowMs))
        .map((item) => item.cmd);

    if (recentCommands.length) {
        return {
            title: formatSectionTitle('🆕 NEW COMMANDS'),
            items: recentCommands
        };
    }

    const lastAddedText = getLatestAddedLabel(allCommands);
    return {
        title: formatSectionTitle('🆕 NEW COMMANDS'),
        items: [
            'No new commands in the past 1 month',
            `Last new command added: ${lastAddedText}`
        ]
    };
}

function boldCommandNames(text) {
    // Every command name in bold-sans unicode: .song -> .𝘀𝗼𝗻𝗴
    return String(text).replace(/\.([a-zA-Z][a-zA-Z0-9]*)/g, (m, word) => {
        const bold = [...word].map((ch) => {
            const c = ch.charCodeAt(0);
            if (c >= 97 && c <= 122) return String.fromCodePoint(0x1D5EE + c - 97);
            if (c >= 65 && c <= 90) return String.fromCodePoint(0x1D5D4 + c - 65);
            if (c >= 48 && c <= 57) return String.fromCodePoint(0x1D7EC + c - 48);
            return ch;
        }).join('');
        return `.${bold}`;
    });
}

function renderSectionLines(title, items = []) {
    const cleanTitle = formatSectionTitle(title);
    const out = [
        `┃`,
        `┣┅╭┅『 ${cleanTitle} 』┅┈⊷`
    ];
    for (const item of items) {
        out.push(`┃ ┣ ❏ ${boldCommandNames(item)}`);
    }
    out.push(`┃ ╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`);
    return out;
}

function buildUnicodeFrame({
    botName = '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃',
    userDisplay = '@User',
    prefix = '.',
    mode = 'Public',
    infoLines = [],
    sections = []
}) {
    const lines = buildTopBoxLines({ botName, prefix, mode });

    lines.push(`┣┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`);

    for (const sec of sections) {
        if (!sec || !sec.title) continue;
        lines.push(...renderSectionLines(sec.title, sec.items || []));
    }

    lines.push(`┗┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`);
    lines.push(``);
    lines.push(buildTinyCapsFooter(settings.botName || 'TRESFOR-XD'));

    return lines.join('\n').trim();
}


// WhatsApp "Read more" fold: a run of invisible left-to-right marks pushes
// everything after it past WhatsApp's truncation point, so the message
// collapses to the visible header with a "Read more" tap to expand.
const READ_MORE_FOLD = '\u200e'.repeat(4001);

function buildFoldedMenuText({ botName, userDisplay, prefix, mode, infoLines = [], sections = [] }) {
    const headerLines = buildTopBoxLines({ botName, prefix, mode });
    headerLines.push(`┗┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`);

    const bodyLines = [`╭┅┅┅『 *${botName}* 』┅┅┅┈⊷`];
    for (const sec of sections) {
        if (!sec || !sec.title) continue;
        bodyLines.push(...renderSectionLines(sec.title, sec.items || []));
    }
    bodyLines.push(`┗┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`);
    bodyLines.push('');
    bodyLines.push(buildTinyCapsFooter(settings.botName || 'TRESFOR-XD'));

    return `${headerLines.join('\n')}\n${READ_MORE_FOLD}\n${bodyLines.join('\n')}`;
}

const SECTION_PURPOSES = {
    'CORE INFO': 'Menu, info & bot basics',
    'GROUP ADMIN': 'Manage your group',
    'OWNER CONTROLS': 'Bot owner settings',
    'MINI BOT': 'Pair your own mini bot',
    'UNIVERSITY': 'Study & research tools',
    'ANIME ANICADE': 'Anime search & walls',
    'USEFUL TOOLS': 'Everyday handy tools',
    'AI CHAT': 'Chat & create with AI',
    'MEDIA DOWNLOADS': 'Songs, videos & links',
    'MEDIA EDITOR': 'Stickers & photo edits',
    'TEXT STUDIO': 'Stylish text logos',
    'ARCADE GAMES': 'Games to play in chat',
    'WAIFU RANKS': 'Collect & rank waifus',
    'SOCIAL FUN': 'Jokes, ships & vibes',
    'CARDS EFFECTS': 'Fun profile cards',
    'ANIME REACTIONS': 'Reaction GIFs & pics',
    'GALLERY PIES': 'Country galleries',
    'AUDIO EFFECTS': 'Voice & audio FX',
    'AI PHOTO STYLES': 'Restyle your photos',
    'GROUP PROTECTION': 'Anti-spam & safety',
    'AI MODELS': 'Many AI models, one bot',
    'EXTRA FUN': 'More fun commands',
    'EXTRA DOWNLOAD': 'More downloaders',
    'LOGO & FONTS': 'Logos & fancy fonts',
    'EXTRA OWNER': 'Extra owner powers',
    'REPO SOURCE': 'Bot source & repo',
    'FANTASY ROLEPLAY': 'Fantasy roleplay fun'
};

function sectionDescription(sec) {
    const purpose = SECTION_PURPOSES[stripLeadingDecoration(sec.title).toUpperCase()] || 'Tap to view commands';
    return `${sec.commands.length} commands • ${purpose}`.slice(0, 72);
}

function extractQuotedText(message) {
    const quoted = message?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    if (!quoted) return '';
    return (
        quoted.conversation ||
        quoted.extendedTextMessage?.text ||
        quoted.imageMessage?.caption ||
        quoted.videoMessage?.caption ||
        ''
    ).trim();
}

function findMatchingSection(sections, queryText) {
    const cleanedQuery = String(queryText || '').trim().toLowerCase();
    if (!cleanedQuery) return null;

    if (/^\d+$/.test(cleanedQuery)) {
        const idx = parseInt(cleanedQuery, 10) - 1;
        return idx >= 0 && idx < sections.length ? sections[idx] : null;
    }

    const normalizedQuery = stripLeadingDecoration(cleanedQuery)
        .replace(/[-_]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    if (!normalizedQuery) return null;

    const exactMatch = sections.find(
        (sec) => stripLeadingDecoration(sec.title).toLowerCase() === normalizedQuery
    );
    if (exactMatch) return exactMatch;

    return (
        sections.find((sec) =>
            stripLeadingDecoration(sec.title).toLowerCase().startsWith(normalizedQuery)
        ) ||
        sections.find((sec) =>
            stripLeadingDecoration(sec.title).toLowerCase().includes(normalizedQuery)
        ) ||
        null
    );
}

async function getSectionsMenuText(prefix = settings.prefix || '.', message = null) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const sections = getMenuSections(prefix);
    const totalCommands = sections.reduce((sum, sec) => sum + sec.commands.length, 0);
    const { userDisplay } = resolveSenderInfo(message);
    const mode = resolveModeLabel();

    return buildUnicodeFrame({
        botName,
        userDisplay,
        prefix,
        mode,
        infoLines: [
            `✩ 𝐁𝐨𝐭     : ${botName}`,
            `✩ 𝐏𝐨𝐰𝐞𝐫𝐞𝐝 : ANICADE™ TECH`,
            `✩ 𝐕𝐞𝐫𝐬𝐢𝐨𝐧  : ${settings.version || '2.0'}`,
            `✩ 𝐎𝐰𝐧𝐞𝐫    : ${settings.botOwner || 'Tresfor Wrld'}`,
            `✩ 𝐘𝐨𝐮𝐓𝐮𝐛𝐞  : ${global.ytch || 'N/A'}`,
            `✩ 𝐀𝐜𝐭𝐢𝐯𝐞 : ${totalCommands} Commands`,
            `✩ 𝐒𝐭𝐚𝐭𝐮𝐬   : 🟢 Online 24/7`,
            `⚡ 𝐃𝐞𝐩𝐥𝐨𝐲 : anicadetech.web.app/bots`
        ],
        sections: [
            {
                title: `📂 COMMAND SECTIONS (${sections.length})`,
                items: sections.map(
                    (sec, idx) => `${idx + 1}. ${sec.title} (${sec.commands.length})`
                )
            }
        ]
    });
}

async function sectionsCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const prefix = settings.prefix || '.';
        const text = await getSectionsMenuText(prefix, message);
        const { mentions } = resolveSenderInfo(message);
        await sock.sendMessage(chatId, { text, ...getNewsletterContext(mentions) }, { quoted: message });
    } catch (error) {
        console.error('[HELP] Error in sections list:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                { text: '❌ Failed to load command sections.', ...getNewsletterContext() },
                { quoted: message }
            );
        } catch (_) {}
    }
}

async function getSectionMenuText(prefix = settings.prefix || '.', sectionQuery = '', message = null) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const sections = getMenuSections(prefix);
    const trimmedQuery = String(sectionQuery || '').trim();
    const { userDisplay } = resolveSenderInfo(message);
    const mode = resolveModeLabel();

    if (!trimmedQuery) {
        const available = sections.map((sec, idx) => `${idx + 1}. ${stripLeadingDecoration(sec.title)}`);
        return buildUnicodeFrame({
            botName,
            userDisplay,
            prefix,
            mode,
            showInfo: false,
            sections: [
                {
                    title: 'SECTION USAGE',
                    items: [
                        `Usage   : ${prefix}section <name or #>`,
                        `Example : ${prefix}section university`,
                        `Example : ${prefix}section 1`,
                        `Sections: ${available.join(', ')}`
                    ]
                }
            ]
        });
    }

    const matchedSection = findMatchingSection(sections, trimmedQuery);
    if (!matchedSection) {
        return buildUnicodeFrame({
            botName,
            userDisplay,
            prefix,
            mode,
            sections: [
                {
                    title: 'SECTION NOT FOUND',
                    items: [
                        `No match for : ${trimmedQuery}`,
                        `Use ${prefix}sections to view all sections.`
                    ]
                }
            ]
        });
    }

    return buildUnicodeFrame({
        botName,
        userDisplay,
        prefix,
        mode,
        sections: [
            {
                title: `${matchedSection.title} (${matchedSection.commands.length})`,
                items: matchedSection.commands.map((c) => c.cmd)
            }
        ]
    });
}

async function sectionCommand(sock, chatId, message, sectionQuery = '') {
    try {
        if (!sock || !chatId || !message?.key) return;
        const prefix = settings.prefix || '.';
        let resolvedQuery = String(sectionQuery || '').trim();

        if (!resolvedQuery) {
            const quotedText = extractQuotedText(message);
            if (quotedText) {
                resolvedQuery = quotedText;
            }
        }

        const text = await getSectionMenuText(prefix, resolvedQuery, message);
        const { mentions } = resolveSenderInfo(message);
        await sock.sendMessage(chatId, { text, ...getNewsletterContext(mentions) }, { quoted: message });
    } catch (error) {
        console.error('[HELP] Error in single section menu:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                { text: '❌ Failed to load section commands.', ...getNewsletterContext() },
                { quoted: message }
            );
        } catch (_) {}
    }
}

async function getNewCommandsMenuText(prefix = settings.prefix || '.', message = null) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const sections = getMenuSections(prefix);
    const allCommands = sections.flatMap((s) => s.commands);
    const newSection = buildNewCommandsSection(allCommands, Date.now());
    const { userDisplay } = resolveSenderInfo(message);
    const mode = resolveModeLabel();

    return buildUnicodeFrame({
        botName,
        userDisplay,
        prefix,
        mode,
        sections: [newSection]
    });
}

async function newCommandsCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const prefix = settings.prefix || '.';
        const text = await getNewCommandsMenuText(prefix, message);
        const { mentions } = resolveSenderInfo(message);
        await sock.sendMessage(chatId, { text, ...getNewsletterContext(mentions) }, { quoted: message });
    } catch (error) {
        console.error('[HELP] Error in new commands menu:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                { text: '❌ Failed to load new commands menu.', ...getNewsletterContext() },
                { quoted: message }
            );
        } catch (_) {}
    }
}

async function sendMenuSelector(sock, chatId, message, fullMenuText = null, imageBuffer = null) {
    const prefix = settings.prefix || '.';
    const sections = getMenuSections(prefix);
    const activeCount = sections.flatMap((sec) => sec.commands).length;
    const newCount = sections.flatMap((sec) => sec.commands)
        .filter((c) => c.addedAt && (Date.now() - new Date(c.addedAt).getTime()) < 30 * 24 * 60 * 60 * 1000).length;
    const options = [
        { id: 'menu:all', title: '📋 All Commands', description: `${activeCount} commands • full menu` },
        { id: 'menu:new', title: '🆕 New Commands', description: `${newCount} added in the last month` },
        ...sections.map((sec, i) => ({
            id: `menu:s${i + 1}`,
            title: [...sec.title].slice(0, 24).join(''),
            description: sectionDescription(sec)
        }))
    ];
    await sendOptionMenu(sock, chatId, {
        text: fullMenuText || `🤖 TRESFOR-XD Menu\n${activeCount} Commands • Online 24/7\nChoose a section:`,
        options,
        quoted: message,
        buttonText: '📂 Choose a Section',
        footerText: '👇 Tap Read more for all commands, or pick a section below',
        image: imageBuffer || undefined,
        rawBody: Boolean(fullMenuText)
    });
}

async function handleMenuSelection(sock, chatId, message) {
    const choice = getChoice(message, 'menu');
    if (!choice) return false;
    const prefix = settings.prefix || '.';
    if (choice === 'all') {
        await helpCommand(sock, chatId, message, null, true);
        return true;
    }
    if (choice === 'new') {
        await newCommandsCommand(sock, chatId, message);
        return true;
    }
    const sections = getMenuSections(prefix);
    let section = null;
    if (/^s\d+$/.test(choice)) {
        section = sections[Number(choice.slice(1)) - 1];
    } else {
        // Typed replies: 1 = All Commands, 2.. = sections in selector order.
        const index = Number(choice);
        if (index === 1) {
            await helpCommand(sock, chatId, message, null, true);
            return true;
        }
        section = sections[index - 2];
    }
    if (!section) return false;
    // Render the chosen section directly — title matching can miss
    // emoji/decorated titles and silently send the wrong thing.
    const { userDisplay, mentions } = resolveSenderInfo(message);
    const text = buildUnicodeFrame({
        botName: settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃',
        userDisplay,
        prefix,
        mode: resolveModeLabel(),
        sections: [{ title: section.title, items: section.commands.map((c) => c.cmd) }]
    });
    await sock.sendMessage(chatId, { text, ...getNewsletterContext(mentions) }, { quoted: message });
    return true;
}

async function helpCommand(sock, chatId, message, _channelLink = null, forceFull = false) {
    let helpMessage = '';

    try {
        if (!sock || !chatId || !message?.key) return;


        const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
        const version = settings.version || '2.0';
        const owner = settings.botOwner || 'Tresfor Wrld';
        const ytChannel = global.ytch || 'N/A';
        const prefix = settings.prefix || '.';
        const { userDisplay, mentions } = resolveSenderInfo(message);
        const mode = resolveModeLabel();

        const sections = getMenuSections(prefix);
        const nowMs = Date.now();

        const activeCommands = sections.flatMap((s) => s.commands);
        const activeCount = activeCommands.length;

        const categorySections = sections.map((sec) => ({
            title: sec.title,
            items: sec.commands.map((c) => c.cmd)
        }));

        const bottomNewSection = buildNewCommandsSection(activeCommands, nowMs);

        // Visible part = bot-details header only (ends at Status: Online);
        // every command section sits behind WhatsApp's Read more fold.
        helpMessage = buildFoldedMenuText({
            botName,
            userDisplay,
            prefix,
            mode,
            infoLines: [
                `✩ 𝐁𝐨𝐭     : ${botName}`,
                `✩ 𝐏𝐨𝐰𝐞𝐫𝐞𝐝 : ANICADE™ TECH`,
                `✩ 𝐕𝐞𝐫𝐬𝐢𝐨𝐧  : ${version}`,
                `✩ 𝐎𝐰𝐧𝐞𝐫    : ${owner}`,
                `✩ 𝐘𝐨𝐮𝐓𝐮𝐛𝐞  : ${ytChannel}`,
                `✩ 𝐀𝐜𝐭𝐢𝐯𝐞 : ${activeCount} Commands`,
                `✩ 𝐒𝐭𝐚𝐭𝐮𝐬   : 🟢 Online 24/7`,
                `⚡ 𝐃𝐞𝐩𝐥𝐨𝐲 : anicadetech.web.app/bots`
            ],
            sections: [
                ...categorySections,
                bottomNewSection
            ]
        });

        const candidatePaths = [
            path.join(__dirname, '../assests/bot_image.jpg'),
            path.join(__dirname, '../assets/bot_image.jpg')
        ];
        const imagePath = candidatePaths.find((p) => fs.existsSync(p));
        const imageBuffer = imagePath ? fs.readFileSync(imagePath) : null;

        if (forceFull) {
            // Selector "All Commands": plain full menu, no selector again.
            if (imageBuffer) {
                await sock.sendMessage(chatId, {
                    image: imageBuffer,
                    caption: helpMessage,
                    ...getNewsletterContext(mentions)
                }, { quoted: message });
            } else {
                await sock.sendMessage(chatId, {
                    text: helpMessage,
                    ...getNewsletterContext(mentions)
                }, { quoted: message });
            }
        } else {
            // One single message: full menu as the body, bot image as
            // header, section selector attached as the button.
            await sendMenuSelector(sock, chatId, message, helpMessage, imageBuffer);
        }
    } catch (error) {
        console.error('[HELP] Error in help command:', error?.message || error);
        try {
            const fallbackMenu = typeof helpMessage === 'string' && helpMessage.length
                ? helpMessage
                : '❌ Failed to display help menu.';
            await sock.sendMessage(
                chatId,
                { text: fallbackMenu, ...getNewsletterContext() },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[HELP] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = helpCommand;
module.exports.newCommandsCommand = newCommandsCommand;
module.exports.getNewCommandsMenuText = getNewCommandsMenuText;
module.exports.sectionsCommand = sectionsCommand;
module.exports.getSectionsMenuText = getSectionsMenuText;
const COMMAND_INFO = {
    song: ['Downloads a song as audio. Shows cover photo, then tap Audio MP3, Audio File or Voice Note.', '.song shape of you', 'Also works replying .song to a YouTube link'],
    play: ['Plays/downloads a song directly as audio with cover photo.', '.play shape of you', 'Reply .play to a link or title too'],
    music: ['Music search with cover photo and tappable format options.', '.music shape of you', ''],
    spotify: ['Finds a Spotify track and delivers the audio.', '.spotify shape of you', ''],
    video: ['Downloads the official music video (not lyrics) as a playable WhatsApp video.', '.video shape of you ed sheeran', 'Reply .video to a YouTube link too'],
    yvideo: ['Downloads a YouTube video by name or link.', '.yvideo anime fight amv', ''],
    tt: ['TikTok downloader. Tap Video, Audio or Document.', '.tt <tiktok link>', 'Or reply .tt to a TikTok link'],
    ttt: ['Tic-tac-toe game. Tap a position to play.', '.ttt bot', '.ttt @user to challenge a friend'],
    menu: ['Shows all commands with a section selector.', '.menu', '.command? explains any command, e.g. .song?'],
    help: ['Shows all commands with a section selector.', '.help', ''],
    add: ['Adds a person to the group (bot must be admin). If WhatsApp blocks it, sends an invite link.', '.add 2607xxxxxxxx', ''],
    kick: ['Removes a member from the group (admin only).', '.kick @user', '.kick 2607xxxxxxxx also works'],
    vv: ['Unlocks a view-once photo/video. Reply to the view-once message.', '.vv (reply to view-once)', ''],
    viewonce: ['Unlocks a view-once photo/video. Reply to it.', '.viewonce (reply)', ''],
    movie: ['Finds a full public-domain movie file to download.', '.movie <title>', ''],
    docfind: ['Finds academic documents/papers, full text as plain text, PDF or doc. No links shown.', '.docfind <topic>', ''],
    gpt: ['Asks AI a question.', '.gpt explain photosynthesis', ''],
    ai: ['Asks AI a question.', '.ai explain photosynthesis', ''],
    sticker: ['Turns a photo/video into a sticker. Reply to media or send with caption.', '.sticker (reply to photo)', ''],
    minibot: ['Pair your own mini bot linked to TRESFOR-XD.', '.minibot pair 2607xxxxxxxx', ''],
    linksite: ['Deploy TRESFOR-XD on Render: create account, deploy, submit SESSION_ID.', '.linksite', ''],
    update: ['Updates the bot to the latest version and restarts (owner).', '.update', '.checkupdate shows if an update exists'],
    antichannelfwd: ['Toggle deleting forwarded channel messages in the group.', '.antichannelfwd on', '.antichannelfwd off to allow them'],
    history: ['Toggle sending group message history to new members.', '.history on', '.history off to disable'],
    autopoll: ['Creates polls automatically or instantly.', '.autopoll', ''],
    cpp: ['Couples profile pictures: splits one image into male/female halves.', '.cpp (reply to image)', ''],
    itquiz: ['IT quiz game with points and streaks. Tap an answer.', '.itquiz', '.scores shows leaderboard'],
    scores: ['Game leaderboard.', '.scores', ''],
    calc: ['Calculator.', '.calc 25*4+10', ''],
    convert: ['Unit converter.', '.convert 10 km to miles', ''],
    ping: ['Checks bot speed/response.', '.ping', ''],
    alive: ['Checks the bot is online.', '.alive', '']
};

async function explainCommand(sock, chatId, message, name) {
    const prefix = settings.prefix || '.';
    const clean = String(name || '').toLowerCase().replace(/^\./, '').replace(/\?$/, '');
    const sections = getMenuSections(prefix);
    let hit = null, hitSec = null;
    for (const sec of sections) {
        const found = sec.commands.find((c) => {
            const cmdName = String(c.cmd).replace(/^\./, '').split(/[\s<\[]/)[0].toLowerCase();
            return cmdName === clean;
        });
        if (found) { hit = found; hitSec = sec; break; }
    }
    const info = COMMAND_INFO[clean];
    if (hit || info) {
        const items = [
            `Command : ${hit ? hit.cmd : prefix + clean}`,
            ...(hitSec ? [`Section : ${hitSec.title}`] : []),
            `Does    : ${info ? info[0] : 'Runs the ' + clean + ' feature from the ' + (hitSec ? hitSec.title : 'menu') + ' section.'}`,
            `Usage   : ${info && info[1] ? info[1] : (hit ? hit.cmd : prefix + clean)}`,
            ...(info && info[2] ? [`Options : ${info[2]}`] : []),
            'Tip     : send it without ? to run it'
        ];
        const text = buildUnicodeFrame({
            botName: settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃',
            userDisplay: resolveSenderInfo(message).userDisplay,
            prefix,
            mode: resolveModeLabel(),
            sections: [{ title: '❓ COMMAND HELP', items }]
        });
        await sock.sendMessage(chatId, { text }, { quoted: message });
        return true;
    }
    // Suggest close matches for unknown commands.
    const all = sections.flatMap((sec) => sec.commands.map((c) => String(c.cmd).replace(/^\./, '').split(/[\s<\[]/)[0].toLowerCase()));
    const close = [...new Set(all)].filter((c) => c.startsWith(clean.slice(0, 3)) || c.includes(clean)).slice(0, 5);
    await sock.sendMessage(chatId, {
        text: `❓ *.${clean}* is not a command I know.${close.length ? '\nDid you mean: ' + close.map((c) => '*.' + c + '?*').join(' ') : ''}\nSend *.menu* to see all commands. *.command?* (e.g. *.song?*) explains any command.`
    }, { quoted: message });
    return true;
}

module.exports.sectionCommand = sectionCommand;
module.exports.explainCommand = explainCommand;
module.exports.getSectionMenuText = getSectionMenuText;
module.exports.handleMenuSelection = handleMenuSelection;
module.exports.sendMenuSelector = sendMenuSelector;
module.exports.buildFoldedMenuText = buildFoldedMenuText;
module.exports.READ_MORE_FOLD = READ_MORE_FOLD;
module.exports.sectionDescription = sectionDescription;
module.exports.buildTopBoxLines = buildTopBoxLines;
module.exports.formatRuntime = formatRuntime;
module.exports.getMenuSections = getMenuSections;
