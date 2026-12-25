// Keeps a small parent process alive so the bot can restart itself.
const { spawn } = require('child_process');

// Returns true in the parent (stop there), false in the child (run the bot).
module.exports = function launch() {
    if (process.env.BOT_CHILD) return false;

    let stopping = false; // true when the panel stops the server
    let quickExits = 0;

    const start = () => {
        const startedAt = Date.now();
        const child = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
            stdio: 'inherit',
            env: { ...process.env, BOT_CHILD: '1' }
        });
        global.__botChildRef = { child };
        const onInt = () => { stopping = true; child.kill('SIGINT'); };
        const onTerm = () => { stopping = true; child.kill('SIGTERM'); };
        process.on('SIGINT', onInt);
        process.on('SIGTERM', onTerm);
        child.on('exit', (code, signal) => {
            process.off('SIGINT', onInt);
            process.off('SIGTERM', onTerm);
            if (stopping) process.exit(0);

            // Restart whatever the exit code, but do not loop forever on a broken file.
            quickExits = Date.now() - startedAt < 30000 && code !== 100 ? quickExits + 1 : 0;
            if (quickExits >= 5) {
                console.error('[LAUNCHER] Bot keeps crashing on startup. Stopping.');
                process.exit(1);
            }
            console.log(`[LAUNCHER] Bot exited (${signal || code}). Restarting...`);
            setTimeout(start, 2000);
        });
    };

    start();
    return true;
};
