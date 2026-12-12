// Keeps a small parent process alive so the bot can restart itself.
const { spawn } = require('child_process');

// Returns true in the parent (stop there), false in the child (run the bot).
module.exports = function launch() {
    if (process.env.BOT_CHILD) return false;

    const start = () => {
        const child = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
            stdio: 'inherit',
            env: { ...process.env, BOT_CHILD: '1' }
        });
        const onInt = () => child.kill('SIGINT');
        const onTerm = () => child.kill('SIGTERM');
        process.on('SIGINT', onInt);
        process.on('SIGTERM', onTerm);
        child.on('exit', (code, signal) => {
            process.off('SIGINT', onInt);
            process.off('SIGTERM', onTerm);
            if (code === 100) return start(); // restart requested
            process.exit(signal ? 0 : code ?? 0);
        });
    };

    start();
    return true;
};
