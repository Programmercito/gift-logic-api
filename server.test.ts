import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';

test('HTTP API authenticates, deduplicates deliveries and forwards credited chat to the visual API', async () => {
    const visualEvents: Array<Record<string, unknown>> = [];
    const visual = createServer(async (request, response) => {
        let body = '';
        for await (const chunk of request) body += String(chunk);
        visualEvents.push(JSON.parse(body));
        response.writeHead(200).end();
    });
    visual.listen(0, '127.0.0.1');
    await once(visual, 'listening');
    const visualPort = (visual.address() as { port: number }).port;
    const reservation = createServer();
    reservation.listen(0, '127.0.0.1');
    await once(reservation, 'listening');
    const port = (reservation.address() as { port: number }).port;
    await new Promise<void>(resolve => reservation.close(() => resolve()));

    const child = spawn(process.execPath, ['--import=tsx', 'server.ts'], {
        env: {
            ...process.env, LOGIC_API_PORT: String(port), LOGIC_API_TOKEN: 'test-token',
            EVENT_API_URL: `http://127.0.0.1:${visualPort}/event`, SQLITE_DATABASE_PATH: ':memory:',
            APP_MODE: 'messages', FREE_MESSAGES_ENABLED: 'false', DIAMONDS_PER_MESSAGE: '1',
            TELEGRAM_BOT_TOKEN: '', TELEGRAM_CHAT_ID: '',
        },
        stdio: ['ignore', 'ignore', 'pipe'],
    });
    let errors = '';
    child.stderr.on('data', chunk => { errors += String(chunk); });
    const url = `http://127.0.0.1:${port}`;
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer test-token' };
    try {
        let ready = false;
        for (let attempt = 0; attempt < 100; attempt++) {
            if (child.exitCode !== null) throw new Error(`Logic API exited: ${errors}`);
            try {
                ready = (await fetch(`${url}/status`, { headers })).ok;
                if (ready) break;
            } catch {
                await new Promise(resolve => setTimeout(resolve, 50));
            }
        }
        assert.ok(ready, `Logic API did not start: ${errors}`);
        assert.equal((await fetch(`${url}/status`)).status, 401);
        const gift = { type: 'gift', deliveryId: 'delivery-gift', eventId: 'gift-1', sender: '@fan', userKey: 'fan', gift: 'Rosa', count: 1, diamonds: 1 };
        const post = (path: string, body: unknown) => fetch(`${url}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
        assert.equal((await post('/events/gift', gift)).status, 202);
        assert.equal((await post('/events/follow', { type: 'follow', deliveryId: 'delivery-follow', eventId: 'follow-1', sender: '@fan' })).status, 202);
        assert.equal((await post('/events/chat', { type: 'chat', deliveryId: 'delivery-chat', eventId: 'chat-1', sender: '@fan', text: 'hola' })).status, 202);
        for (let attempt = 0; attempt < 100 && visualEvents.length < 2; attempt++) {
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        assert.equal(visualEvents.filter(event => event.action === 'gift').length, 1);
        assert.ok(visualEvents.some(event => event.action === 'text' && event.text === 'hola'));
        const status = await (await fetch(`${url}/status`, { headers })).json() as { credits: { pending: number } };
        assert.equal(status.credits.pending, 0);
        // Client ids are accepted but never used to reject or drop an event.
        assert.equal((await post('/events/chat', { text: 'sin id' })).status, 202);
        assert.equal((await post('/events/chat', { text: 'sin id' })).status, 202);
        assert.equal((await post('/events/chat', { eventId: 'x', deliveryId: 'x', text: 'mismo id' })).status, 202);
        assert.equal((await post('/events/chat', { eventId: 'x', deliveryId: 'x', text: 'mismo id otra vez' })).status, 202);
    } finally {
        if (child.exitCode === null) {
            child.kill();
            await once(child, 'exit');
        }
        await new Promise<void>(resolve => visual.close(() => resolve()));
    }
});
