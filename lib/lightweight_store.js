/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/lightweight_store.js
 * Description : Low-RAM message, contact, and chat store with bounded chat
 *               history, contact cap, and non-blocking file persistence.
 * ============================================================================ */

const fs = require('fs');
const STORE_FILE = './baileys_store.json';

// Config: keep last 20 messages per chat & cap stored chats/contacts for low RAM
let MAX_MESSAGES = 20;
const MAX_STORED_CHATS = 150;
const MAX_STORED_CONTACTS = 500;

try {
    const settings = require('../settings.js');
    if (settings.maxStoreMessages && typeof settings.maxStoreMessages === 'number') {
        MAX_MESSAGES = Math.max(5, settings.maxStoreMessages);
    }
} catch (_) {
    // Use default if settings not available
}

function normalizeJid(jid) {
    return String(jid || '').replace(/:\d+@/, '@').trim();
}

function compactMessage(msg) {
    if (!msg || typeof msg !== 'object') return msg;
    const clone = { ...msg };
    // Strip heavy base64/buffer fields if present on message payloads
    if (clone.message?.imageMessage?.jpegThumbnail && Buffer.isBuffer(clone.message.imageMessage.jpegThumbnail)) {
        clone.message = {
            ...clone.message,
            imageMessage: { ...clone.message.imageMessage, jpegThumbnail: undefined }
        };
    }
    return clone;
}

const store = {
    messages: {},
    contacts: {},
    chats: {},
    _isWriting: false,
    _boundEmitter: null,

    readFromFile(filePath = STORE_FILE) {
        try {
            if (fs.existsSync(filePath)) {
                const raw = fs.readFileSync(filePath, 'utf-8');
                if (!raw || !raw.trim()) return;
                const data = JSON.parse(raw);
                this.contacts = data.contacts && typeof data.contacts === 'object' ? data.contacts : {};
                this.chats = data.chats && typeof data.chats === 'object' ? data.chats : {};
                this.messages = data.messages && typeof data.messages === 'object' ? data.messages : {};
                this.cleanupData();
            }
        } catch (e) {
            console.warn('Failed to read store file:', e.message);
        }
    },

    writeToFile(filePath = STORE_FILE) {
        if (this._isWriting) return;
        this._isWriting = true;
        try {
            this.cleanupData();
            const payload = JSON.stringify({
                contacts: this.contacts,
                chats: this.chats,
                messages: this.messages
            });
            fs.writeFile(filePath, payload, (err) => {
                this._isWriting = false;
                if (err) {
                    console.warn('Failed to write store file:', err.message);
                }
            });
        } catch (e) {
            this._isWriting = false;
            console.warn('Failed to serialize store file:', e.message);
        }
    },

    cleanupData() {
        if (this.messages && typeof this.messages === 'object') {
            for (const jid of Object.keys(this.messages)) {
                const entry = this.messages[jid];
                if (Array.isArray(entry)) {
                    this.messages[jid] = entry.slice(-MAX_MESSAGES).map(compactMessage);
                } else if (entry && typeof entry === 'object') {
                    this.messages[jid] = Object.values(entry).slice(-MAX_MESSAGES).map(compactMessage);
                } else {
                    delete this.messages[jid];
                }
            }

            // Cap total tracked chat JIDs so memory cannot grow without bound
            const chatKeys = Object.keys(this.messages);
            if (chatKeys.length > MAX_STORED_CHATS) {
                const excess = chatKeys.length - MAX_STORED_CHATS;
                for (let i = 0; i < excess; i++) {
                    delete this.messages[chatKeys[i]];
                }
            }
        }

        if (this.contacts && typeof this.contacts === 'object') {
            const contactKeys = Object.keys(this.contacts);
            if (contactKeys.length > MAX_STORED_CONTACTS) {
                const excess = contactKeys.length - MAX_STORED_CONTACTS;
                for (let i = 0; i < excess; i++) {
                    delete this.contacts[contactKeys[i]];
                }
            }
        }

        if (this.chats && typeof this.chats === 'object') {
            const chatMetaKeys = Object.keys(this.chats);
            if (chatMetaKeys.length > MAX_STORED_CHATS) {
                const excess = chatMetaKeys.length - MAX_STORED_CHATS;
                for (let i = 0; i < excess; i++) {
                    delete this.chats[chatMetaKeys[i]];
                }
            }
        }
    },

    bind(ev) {
        if (!ev || typeof ev.on !== 'function') return;
        if (this._boundEmitter === ev) return;
        this._boundEmitter = ev;

        ev.on('messages.upsert', ({ messages }) => {
            if (!Array.isArray(messages)) return;
            for (const msg of messages) {
                const jid = normalizeJid(msg?.key?.remoteJid);
                if (!jid) continue;
                const list = Array.isArray(this.messages[jid]) ? this.messages[jid] : [];
                list.push(compactMessage(msg));
                this.messages[jid] = list.length > MAX_MESSAGES ? list.slice(-MAX_MESSAGES) : list;
            }
        });

        ev.on('contacts.update', (contacts) => {
            if (!Array.isArray(contacts)) return;
            for (const contact of contacts) {
                if (contact?.id) {
                    const cleanId = normalizeJid(contact.id);
                    this.contacts[cleanId] = {
                        id: cleanId,
                        name: contact.notify || contact.name || ''
                    };
                }
            }
        });

        ev.on('chats.set', (chats) => {
            if (!Array.isArray(chats)) return;
            const nextChats = {};
            for (const chat of chats.slice(-MAX_STORED_CHATS)) {
                if (chat?.id) {
                    const cleanId = normalizeJid(chat.id);
                    nextChats[cleanId] = { id: cleanId, subject: chat.subject || '' };
                }
            }
            this.chats = nextChats;
        });
    },

    async loadMessage(jid, id) {
        if (!id) return null;
        const candidates = [jid, normalizeJid(jid)].filter(Boolean);
        for (const candidate of candidates) {
            const bucket = this.messages?.[candidate];
            if (Array.isArray(bucket)) {
                const found = bucket.find((m) => m?.key?.id === id);
                if (found) return found;
            }
        }

        // Fallback scan across stored chats in case JID format (@lid vs @s.whatsapp.net) differs
        if (this.messages && typeof this.messages === 'object') {
            for (const bucket of Object.values(this.messages)) {
                if (!Array.isArray(bucket)) continue;
                const found = bucket.find((m) => m?.key?.id === id);
                if (found) return found;
            }
        }

        return null;
    },

    getStats() {
        let totalMessages = 0;
        const totalContacts = Object.keys(this.contacts).length;
        const totalChats = Object.keys(this.chats).length;

        for (const chatMessages of Object.values(this.messages)) {
            if (Array.isArray(chatMessages)) {
                totalMessages += chatMessages.length;
            }
        }

        return {
            messages: totalMessages,
            contacts: totalContacts,
            chats: totalChats,
            maxMessagesPerChat: MAX_MESSAGES
        };
    }
};

module.exports = store;
