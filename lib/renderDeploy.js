'use strict';
// Deploy flow: health page, SESSION_ID submit, linked DM. Users deploy on KataBump; no Render account needed.
const fs = require('fs');
const path = require('path');

const DEPLOY_URL = 'https://anicadetech.xyz/bots';
const KATABUMP_SIGNUP_URL = 'https://rl.katabump.fr/497e26';
const LINK_SITE_URL = 'https://tresfor-xd-link.onrender.com';
const GITHUB_URL = 'https://github.com/TresforWrld/TRESFOR-XD';
const SITE_BOTS_URL = 'https://anicadetech.xyz/bots';
const NEWSLETTER_JID = '120363426535495815@newsletter';
const NEWSLETTER_NAME = 'TRESFOR-XD • ANICADE™ TECH';

function validateSessionId(input) {
    const raw = String(input || '').trim();
    if (!raw) return { ok: false, error: 'SESSION_ID is empty.' };
    const b64 = raw.replace(/^TRESFOR-XD:~?/, '').replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/=_-]+$/.test(b64) || b64.length < 40) {
        return { ok: false, error: 'That does not look like a SESSION_ID (expected TRESFOR-XD:~ followed by base64).' };
    }
    let credsText;
    try { credsText = Buffer.from(b64, 'base64').toString('utf8'); }
    catch (_) { return { ok: false, error: 'SESSION_ID is not valid base64.' }; }
    let creds;
    try { creds = JSON.parse(credsText); }
    catch (_) { return { ok: false, error: 'SESSION_ID does not decode to valid credentials JSON.' }; }
    if (!creds || typeof creds !== 'object' || !(creds.noiseKey || creds.signedIdentityKey || creds.registrationId !== undefined || creds.me || creds.account)) {
        return { ok: false, error: 'Decoded SESSION_ID is missing WhatsApp credential fields.' };
    }
    return { ok: true, credsText, creds, sessionId: 'TRESFOR-XD:~' + Buffer.from(credsText, 'utf8').toString('base64') };
}

function sessionIdFromCredsFile(credsPath) {
    try {
        const text = fs.readFileSync(credsPath, 'utf8');
        JSON.parse(text);
        return 'TRESFOR-XD:~' + Buffer.from(text, 'utf8').toString('base64');
    } catch (_) { return ''; }
}

function saveSubmittedSession(input, baseDir) {
    const v = validateSessionId(input);
    if (!v.ok) return v;
    const dir = path.join(baseDir || process.cwd(), 'session');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'creds.json'), v.credsText);
    fs.writeFileSync(path.join(dir, '.restart-request'), String(Date.now()));
    return { ok: true, sessionId: v.sessionId };
}

function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function healthPageHtml({ hasSession, sessionId, message, error } = {}) {
    const steps = `
      <ol class="steps">
        <li><b>Create your KataBump account</b> via <a href="${KATABUMP_SIGNUP_URL}" target="_blank" rel="noopener">this referral link</a> so the referral is applied, then create a free Node.js server. You do NOT need a Render account.</li>
        <li><b>GitHub is optional</b> — only if you want to <a href="${GITHUB_URL}" target="_blank" rel="noopener">star or fork the repository</a>.</li>
        <li><b>Get your SESSION_ID:</b> open the <a href="${LINK_SITE_URL}" target="_blank" rel="noopener">linking site</a>, enter your WhatsApp number and get your SESSION_ID / pairing code.</li>
        <li><b>Deploy on KataBump:</b> upload the TRESFOR-XD files to your server, set your SESSION_ID, press Start, then send <b>.menu</b> on WhatsApp to test.</li>
        <li><b>Follow the TRESFOR-XD channel</b> on WhatsApp for updates — the bot sends you the follow prompt once linked.</li>
      </ol>`;
    const sessionBlock = hasSession && sessionId ? `
      <section class="card">
        <h2>Your SESSION_ID</h2>
        <p class="warn">Keep this private — anyone with it can run your bot. Save it as the <b>SESSION_ID</b> environment variable on your KataBump server so it survives restarts.</p>
        <textarea id="sid" readonly rows="4">${esc(sessionId)}</textarea>
        <button type="button" onclick="navigator.clipboard&&navigator.clipboard.writeText(document.getElementById('sid').value);this.textContent='Copied'">Copy SESSION_ID</button>
      </section>` : '';
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>TRESFOR-XD — ANICADE TECH</title>
<style>body{margin:0;font-family:system-ui,sans-serif;background:#0B1C2D;color:#F5F7FA;padding:24px}main{max-width:640px;margin:auto}h1{color:#00BFFF}.card{background:rgba(15,30,48,.88);border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:20px;margin:18px 0}a{color:#00BFFF}.steps li{margin:14px 0;line-height:1.5}textarea{width:100%;box-sizing:border-box;background:#071422;color:#F5F7FA;border:1px solid rgba(255,255,255,.15);border-radius:10px;padding:12px}button{background:#00BFFF;color:#04121f;border:0;border-radius:10px;padding:12px 18px;font-weight:700;margin-top:12px;cursor:pointer}.warn{color:#C6A85C}.ok{color:#7CFC9A}.err{color:#ff8a8a}button:disabled{opacity:.45;cursor:not-allowed}.agree{display:flex;gap:10px;align-items:flex-start;margin:14px 0;font-size:14px;line-height:1.55;cursor:pointer}.agree input{width:20px;height:20px;flex:none;margin-top:1px;accent-color:#00BFFF;cursor:pointer}.terms{color:#94A3B8;font-size:14px;line-height:1.65}.terms ul{margin:8px 0;padding-left:20px}footer{text-align:center;color:#94A3B8;font-size:13px;line-height:1.9;padding:18px 0 6px}</style></head>
<body><main>
<h1>TRESFOR-XD</h1>
<p>${hasSession ? 'Bot is linked and running. Send <b>.menu</b> to the bot on WhatsApp.' : 'Bot is deployed but not linked yet. Follow these steps:'}</p>
${message ? `<p class="ok">${esc(message)}</p>` : ''}${error ? `<p class="err">${esc(error)}</p>` : ''}
<section class="card"><h2>Deploy steps</h2>${steps}</section>
${sessionBlock}
<section class="card"><h2>Submit your SESSION_ID</h2>
<p>Paste your SESSION_ID here and the bot will save it and restart automatically. Also add it as the SESSION_ID environment variable on your KataBump server for persistence.</p>
<form method="POST" action="/submit-session" onsubmit="if(!document.getElementById('agreeTerms').checked){document.getElementById('agreeMsg').textContent='Please tick the box to agree to the Terms of Use first.';return false;}return true;">
<textarea name="sessionId" rows="4" placeholder="TRESFOR-XD:~..." required></textarea>
<label class="agree" for="agreeTerms"><input type="checkbox" id="agreeTerms" name="agree" value="1" onchange="document.getElementById('submitBtn').disabled=!this.checked;if(this.checked)document.getElementById('agreeMsg').textContent='';">
<span>I agree to the <a href="#terms">Terms of Use</a>. This is my own WhatsApp number and I will keep my SESSION_ID private.</span></label>
<p class="err" id="agreeMsg"></p>
<button type="submit" id="submitBtn" disabled>Submit SESSION_ID</button></form></section>
<section class="card terms" id="terms"><h2 style="color:#F5F7FA">Terms of Use</h2>
<p>By submitting a SESSION_ID and running TRESFOR-XD you agree:</p>
<ul>
<li>You may only link a WhatsApp number that belongs to you.</li>
<li>Your SESSION_ID gives full access to your WhatsApp account. Keep it private and never share it.</li>
<li>Do not use the bot for spam, bulk unsolicited messages, harassment, fraud or any unlawful activity.</li>
<li>Automated use of WhatsApp may lead to restrictions or a ban of your number. You use this bot at your own risk.</li>
<li>The bot is provided as-is, without warranty. Features may change or stop working at any time.</li>
<li>TRESFOR-XD is not affiliated with WhatsApp Inc. or Meta.</li>
</ul>
<p>If you do not agree, do not submit your SESSION_ID.</p></section>
<p><a href="${SITE_BOTS_URL}">ANICADE TECH — bots page</a></p>
<footer>
<a href="#terms">Terms of Use</a><br>
© 2026 ANICADE™ TECH<br>
© ᴘᴏᴡᴇʀᴇᴅ ʙʏ ᴛʀᴇꜱꜰᴏʀ-xᴅ
</footer>
</main></body></html>`;
}

function buildLinkedMessage({ sessionId, time, formatUniversalText } = {}) {
    const framed = [
        '✅ 𝐋𝐢𝐧𝐤𝐞𝐝 𝐒𝐮𝐜𝐜𝐞𝐬𝐬𝐟𝐮𝐥𝐥𝐲!',
        '🤖 𝐁𝐨𝐭 𝐂𝐨𝐧𝐧𝐞𝐜𝐭𝐞𝐝 𝐚𝐧𝐝 𝐑𝐞𝐚𝐝𝐲!',
        `⏰ 𝐓𝐢𝐦𝐞 : ${time || new Date().toLocaleString()}`,
        '📢 𝐅𝐨𝐥𝐥𝐨𝐰 𝐭𝐡𝐞 𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃 𝐜𝐡𝐚𝐧𝐧𝐞𝐥 for updates — tap the channel preview on this message.',
    ].join('\n');
    // Links + SESSION_ID stay OUTSIDE the frame so they are not wrapped/broken.
    const plain = [
        '⚡ *Deploy your bot (guide):*',
        DEPLOY_URL,
        '',
        '👤 *Create KataBump account (referral applied):*',
        KATABUMP_SIGNUP_URL,
        '',
        '🔗 *Get your SESSION_ID:*',
        LINK_SITE_URL,
        '',
        '⭐ *GitHub (optional — star/fork):*',
        GITHUB_URL,
    ];
    if (sessionId) plain.push('', '🔐 *Your SESSION_ID* (keep private — save it as SESSION_ID on your KataBump server):', sessionId);
    const head = typeof formatUniversalText === 'function'
        ? formatUniversalText(framed, { botName: 'TRESFOR-XD' })
        : framed + '\n\n> *© ᴘᴏᴡᴇʀᴇᴅ ʙʏ ᴛʀᴇꜱꜰᴏʀ-xᴅ*';
    return {
        text: head + '\n\n' + plain.join('\n'),
        contextInfo: {
            forwardingScore: 1,
            isForwarded: true,
            forwardedNewsletterMessageInfo: {
                newsletterJid: NEWSLETTER_JID,
                newsletterName: NEWSLETTER_NAME,
                serverMessageId: 101,
            },
        },
    };
}

module.exports = { DEPLOY_URL, KATABUMP_SIGNUP_URL, LINK_SITE_URL, GITHUB_URL, SITE_BOTS_URL, NEWSLETTER_JID, NEWSLETTER_NAME, validateSessionId, sessionIdFromCredsFile, saveSubmittedSession, healthPageHtml, buildLinkedMessage };
