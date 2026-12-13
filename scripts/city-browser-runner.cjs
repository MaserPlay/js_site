const { spawn, execFile } = require('node:child_process');
const { join } = require('node:path');
const task = join(__dirname, 'city-browser-runner.ps1');
const launchArgs = ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', task];

function startTestBrowser(executable, args, options = {}) {
    const { env = process.env, timeoutMs = 180000, ...rest } = options;
    if (process.platform !== 'win32') throw new Error('The city browser runner requires Windows.');
    if (!Number.isInteger(timeoutMs) || timeoutMs < 250 || timeoutMs > 300000)
        throw new RangeError('Set a browser test timeout between 250 and 300000 ms.');
    const spec = Buffer.from(JSON.stringify({
        owner: process.pid, executable, arguments: args, timeoutMs,
    })).toString('base64');
    const worker = env.CITY_TEST_POWERSHELL || 'pwsh.exe';
    const workerEnv = { ...env, CITY_TEST_BROWSER_SPEC: spec };
    const child = spawn(worker, launchArgs, { ...rest, windowsHide: true, env: workerEnv });
    child.browserClosed = new Promise(resolve => {
        child.once('error', error => resolve({ error }));
        child.once('close', (code, signal) => resolve({ code, signal }));
    });
    child.verifyBrowserClosed = () => new Promise((resolve, reject) => {
        execFile(worker, [...launchArgs, '-VerifyOnly'],
            { windowsHide: true, env: workerEnv, timeout: 12000 },
            (error, stdout, stderr) => {
                if (error) reject(new Error('Could not verify test browser closure: ' + (stderr || error.message)));
                else resolve();
            });
    });
    return child;
}

async function stopTestBrowser(child) {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await child.browserClosed;
    await child.verifyBrowserClosed();
}

module.exports = { startTestBrowser, stopTestBrowser };
