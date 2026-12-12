// commands/utilities.js - text tools and public lookups (no API keys)
const crypto = require('crypto');

const http = async (url) => {
  const axios = require('axios');
  const { data } = await axios.get(url, { timeout: 15000, headers: { 'User-Agent': 'TRESFOR-XD' } });
  return data;
};
const enc = encodeURIComponent;
const need = (arg, usage) => { if (!arg) throw new Error(`Usage: ${usage}`); return arg; };

const handlers = {
  hash: async (a) => {
    need(a, '.hash <text>');
    return ['md5', 'sha1', 'sha256'].map((k) => `*${k}:* ${crypto.createHash(k).update(a).digest('hex')}`).join('\n');
  },
  base64: async (a) => {
    need(a, '.base64 <text>  or  .base64 decode <text>');
    const m = a.match(/^decode\s+(\S+)$/i);
    return m ? Buffer.from(m[1], 'base64').toString('utf8') : Buffer.from(a, 'utf8').toString('base64');
  },
  binary: async (a) => {
    need(a, '.binary <text or binary>');
    if (/^[01]{8}(\s+[01]{8})*$/.test(a)) return Buffer.from(a.split(/\s+/).map((b) => parseInt(b, 2))).toString('utf8');
    return [...Buffer.from(a, 'utf8')].map((b) => b.toString(2).padStart(8, '0')).join(' ');
  },
  ascii: async (a) => [...need(a, '.ascii <text>')].map((c) => c.codePointAt(0)).join(' '),
  age: async (a, now = new Date()) => {
    const usage = '.age YYYY-MM-DD';
    const m = need(a, usage).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) throw new Error(`Usage: ${usage}`);
    const [y, mo, d] = m.slice(1).map(Number);
    const born = new Date(Date.UTC(y, mo - 1, d));
    if (born.getUTCMonth() !== mo - 1 || born > now) throw new Error('That date is not valid.');
    let years = now.getUTCFullYear() - y;
    if (now.getUTCMonth() < mo - 1 || (now.getUTCMonth() === mo - 1 && now.getUTCDate() < d)) years--;
    return `🎂 ${years} years old (${Math.floor((now - born) / 86400000)} days)`;
  },
  currency: async (a, get = http) => {
    const usage = '.currency 100 usd zmw';
    const m = need(a, usage).match(/^([\d.]+)\s+([a-z]{3})\s+(?:to\s+)?([a-z]{3})$/i);
    if (!m) throw new Error(`Usage: ${usage}`);
    const amount = Number(m[1]), from = m[2].toUpperCase(), to = m[3].toUpperCase();
    const data = await get(`https://open.er-api.com/v6/latest/${from}`);
    const rate = data?.rates?.[to];
    if (!Number.isFinite(amount) || !rate) throw new Error('Unknown currency or amount.');
    return `💱 ${amount} ${from} = *${(amount * rate).toFixed(2)} ${to}*`;
  },
  crypto: async (a, get = http) => {
    const id = need(a, '.crypto bitcoin').toLowerCase();
    const data = await get(`https://api.coingecko.com/api/v3/simple/price?ids=${enc(id)}&vs_currencies=usd&include_24hr_change=true`);
    const c = data?.[id];
    if (!c) throw new Error('Coin not found. Use the full name, e.g. ethereum.');
    return `🪙 *${id}*: $${c.usd}\n24h: ${Number(c.usd_24h_change || 0).toFixed(2)}%`;
  },
  earthquake: async (_a, get = http) => {
    const data = await get('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson');
    const rows = (data?.features || []).slice(0, 5).map((f) =>
      `• M${f.properties.mag} ${f.properties.place}\n  ${new Date(f.properties.time).toUTCString()}`);
    return rows.length ? `🌍 *Recent quakes (M4.5+)*\n${rows.join('\n')}` : 'No M4.5+ quakes in the last day.';
  },
  npm: async (a, get = http) => {
    const name = need(a, '.npm <package>').toLowerCase();
    const d = await get(`https://registry.npmjs.org/${enc(name)}/latest`);
    return `📦 *${d.name}* v${d.version}\n${d.description || ''}\nLicense: ${d.license || 'n/a'}\nhttps://www.npmjs.com/package/${d.name}`;
  },
  gitstalk: async (a, get = http) => {
    const user = need(a, '.gitstalk <username>');
    const d = await get(`https://api.github.com/users/${enc(user)}`);
    return `🐙 *${d.login}*${d.name ? ` (${d.name})` : ''}\n${d.bio || ''}\nRepos: ${d.public_repos}\nFollowers: ${d.followers}\n${d.html_url}`;
  },
};

async function utilitiesCommand(sock, chatId, message, command, arg = '') {
  const run = handlers[command];
  if (!run) return;
  let text;
  try {
    text = await run(arg.trim());
  } catch (err) {
    const status = err?.response?.status;
    text = status === 404 ? 'Not found.' : status ? `The service returned ${status}. Try again later.` : err.message;
  }
  await sock.sendMessage(chatId, { text }, { quoted: message });
}

module.exports = utilitiesCommand;
module.exports.handlers = handlers;
