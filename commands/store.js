/* Tiny JSON persistence helper: data/<name>.json, debounced atomic writes. */
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '../data');
const stores = new Map();

function createStore(name, defaults = {}) {
    if (stores.has(name)) return stores.get(name);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const file = path.join(DATA_DIR, `${name}.json`);

    let data;
    try {
        data = { ...JSON.parse(JSON.stringify(defaults)), ...JSON.parse(fs.readFileSync(file, 'utf8')) };
    } catch (_) {
        data = JSON.parse(JSON.stringify(defaults));
    }

    let timer = null;
    const store = {
        data,
        save() {
            clearTimeout(timer);
            timer = setTimeout(() => {
                fs.writeFile(`${file}.tmp`, JSON.stringify(data, null, 2), (err) => {
                    if (!err) fs.rename(`${file}.tmp`, file, () => {});
                });
            }, 300);
        }
    };
    stores.set(name, store);
    return store;
}

module.exports = { createStore, DATA_DIR };
