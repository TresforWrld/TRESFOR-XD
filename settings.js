/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : settings.js
 * Description : Centralized configuration for TRESFOR-XD v2.0 with CAT
 *               (Africa/Lusaka) timezone set as default.
 * ============================================================================ */

const settings = {
  packname: '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃',
  author: '‎',
  botName: "𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃",
  botOwner: 'Tresfor Wrld', // Your name
  ownerNumber: '260955078098', // Set your number here without + symbol, just add country code & number without any space
  timezone: 'Africa/Lusaka', // Central Africa Time (CAT, UTC+2)
  giphyApiKey: 'qnl7ssQChTdPjsKta2Ax2LMaGXz303tq',
  commandMode: "public",
  maxStoreMessages: 20,
  storeWriteInterval: 10000,
  description: "This is a bot for managing group commands and automating tasks.",
  version: "2.0",
  updateZipUrl: "https://github.com/tresforwrld/TRESFOR-XD/archive/refs/heads/main.zip",
};

process.env.TZ = settings.timezone || 'Africa/Lusaka';

module.exports = settings;
