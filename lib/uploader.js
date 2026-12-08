// ../lib/uploader.js
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const FormData = require('form-data');

async function TelegraPh(filePath) {
    const form = new FormData();
    form.append('file', fs.createReadStream(filePath), {
        filename: path.basename(filePath)
    });

    const res = await axios.post('https://telegra.ph/upload', form, {
        headers: {
            ...form.getHeaders(),
            'User-Agent': 'Mozilla/5.0'
        },
        maxBodyLength: Infinity,
        maxContentLength: Infinity,
        timeout: 60000
    });

    const first = Array.isArray(res.data) ? res.data[0] : null;
    if (!first || !first.src) {
        throw new Error('Telegra.ph did not return a file path');
    }

    return `https://telegra.ph${first.src}`;
}

async function UploadFileUgu(filePath) {
    const form = new FormData();
    form.append('files[]', fs.createReadStream(filePath), {
        filename: path.basename(filePath)
    });

    const res = await axios.post('https://uguu.se/upload.php', form, {
        headers: {
            ...form.getHeaders(),
            'User-Agent': 'Mozilla/5.0'
        },
        maxBodyLength: Infinity,
        maxContentLength: Infinity,
        timeout: 60000
    });

    const fileObj = res.data?.files?.[0];
    const url = fileObj?.url || res.data?.url || '';
    if (!url) {
        throw new Error('Uguu did not return a URL');
    }

    return String(url).trim();
}

module.exports = { TelegraPh, UploadFileUgu };
