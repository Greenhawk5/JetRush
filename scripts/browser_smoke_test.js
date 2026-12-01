import { spawn } from 'node:child_process';
import path from 'node:path';

async function runBrowserTest() {
    console.log('Launching Headless Chrome for browser smoke test...');
    
    const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    const profileDir = path.resolve('temp_chrome_profile');
    const htmlPath = path.resolve('dist/index.html').replace(/\\/g, '/');
    const fileUrl = `file:///${htmlPath}`;
    
    const chromeProc = spawn(chromePath, [
        '--headless=new',
        '--remote-debugging-port=9222',
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-gpu',
        'about:blank'
    ]);
    
    // Wait for Chrome CDP port to open
    let connected = false;
    for (let i = 0; i < 20; i++) {
        await new Promise(r => setTimeout(r, 250));
        try {
            const res = await fetch('http://localhost:9222/json/version');
            if (res.ok) {
                connected = true;
                break;
            }
        } catch (e) {}
    }
    
    if (!connected) {
        chromeProc.kill();
        throw new Error('Failed to connect to Headless Chrome remote debugging port');
    }
    
    console.log('Connected to Chrome DevTools Protocol.');
    
    // Create new target
    const targetRes = await fetch('http://localhost:9222/json/new?' + encodeURIComponent(fileUrl), { method: 'PUT' });
    const target = await targetRes.json();
    console.log(`Opened target: ${target.url} (ws: ${target.webSocketDebuggerUrl})`);
    
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    
    const consoleLogs = [];
    const jsErrors = [];
    
    await new Promise((resolve, reject) => {
        ws.onopen = () => {
            console.log('WebSocket connected. Enabling Runtime and Page...');
            ws.send(JSON.stringify({ id: 1, method: 'Runtime.enable' }));
            ws.send(JSON.stringify({ id: 2, method: 'Page.enable' }));
        };
        
        ws.onmessage = (event) => {
            const msg = JSON.parse(event.data);
            if (msg.method === 'Runtime.consoleAPICalled') {
                const text = msg.params.args.map(a => a.value || a.description).join(' ');
                consoleLogs.push(text);
                console.log(`[BROWSER CONSOLE ${msg.params.type.toUpperCase()}]:`, text);
            }
            if (msg.method === 'Runtime.exceptionThrown') {
                const ex = msg.params.exceptionDetails;
                const errText = `${ex.text} ${ex.exception ? ex.exception.description : ''}`;
                jsErrors.push(errText);
                console.error('[BROWSER FATAL EXCEPTION]:', errText);
            }
            if (msg.id === 2) {
                // Page enabled, wait 2 seconds for full initialization
                setTimeout(async () => {
                    // Evaluate canvas and game state
                    ws.send(JSON.stringify({
                        id: 10,
                        method: 'Runtime.evaluate',
                        params: {
                            expression: `({
                                readyState: document.readyState,
                                hasCanvas: !!document.getElementById('gameCanvas'),
                                canvasW: document.getElementById('gameCanvas')?.width,
                                canvasH: document.getElementById('gameCanvas')?.height,
                                title: document.title
                            })`,
                            returnByValue: true
                        }
                    }));
                }, 2000);
            }
            if (msg.id === 10) {
                console.log('[BROWSER DOM INSPECTION RESULT]:', msg.result.result.value);
                resolve(msg.result.result.value);
            }
        };
        
        ws.onerror = (err) => reject(err);
        setTimeout(() => reject(new Error('Browser test timed out')), 10000);
    });
    
    ws.close();
    chromeProc.kill();
    
    console.log(`Smoke test finished. Total console logs: ${consoleLogs.length}, Fatal exceptions: ${jsErrors.length}`);
    if (jsErrors.length > 0) {
        throw new Error(`Browser smoke test failed with ${jsErrors.length} fatal exceptions: ${jsErrors.join('; ')}`);
    }
    console.log('✅ BROWSER SMOKE TEST PASSED WITH ZERO JAVASCRIPT EXCEPTIONS!');
}

runBrowserTest().catch(err => {
    console.error('Smoke test error:', err);
    process.exit(1);
});

