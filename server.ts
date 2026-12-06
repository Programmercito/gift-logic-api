import './logTimestamps';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { Inbox } from './Inbox';
import { isLiveEvent } from './LiveEvent';
import { LogicService } from './LogicService';
import { SQLITE_DATABASE_PATH } from './config';

const port = Number(process.env.LOGIC_API_PORT ?? '8790');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid LOGIC_API_PORT');
const token = process.env.LOGIC_API_TOKEN;
const logic = new LogicService();
const inbox = new Inbox(SQLITE_DATABASE_PATH, (event, inboxId) => logic.handle(event, inboxId));

const handleRequest = async (request: IncomingMessage, response: ServerResponse) => {
    console.info(`[http] ${request.method} ${request.url} desde ${request.socket.remoteAddress}`);
    const reply = (status: number, body: object) => {
        response.writeHead(status, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(body));
    };
    if (token && request.headers.authorization !== `Bearer ${token}`) {
        console.warn(`[evento] rechazado (401 token incorrecto o ausente): ${request.method} ${request.url}`);
        reply(401, { error: 'Unauthorized' });
        return;
    }
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (request.method === 'GET' && url.pathname === '/status') {
        const userKey = url.searchParams.get('userKey') ?? undefined;
        if (userKey !== undefined && (!userKey || userKey.length > 512)) {
            reply(400, { error: 'Invalid userKey' });
            return;
        }
        reply(200, logic.status(userKey));
        return;
    }
    if (request.method !== 'POST' || !['/events/chat', '/events/follow', '/events/gift'].includes(url.pathname)) {
        console.warn(`[evento] ruta no válida: ${request.method} ${request.url}`);
        reply(404, { error: 'Not found' });
        return;
    }
    try {
        let body = '';
        for await (const chunk of request) {
            body += String(chunk);
            if (Buffer.byteLength(body) > 16384) {
                reply(413, { error: 'Request too large' });
                return;
            }
        }
        let event: unknown;
        try {
            event = JSON.parse(body);
        } catch {
            console.warn(`[evento] rechazado (JSON inválido): ${body.slice(0, 200)}`);
            reply(400, { error: 'Invalid JSON' });
            return;
        }
        // Client ids are left untouched and unused; only type, sender and userKey get defaults.
        if (event && typeof event === 'object' && !Array.isArray(event)) {
            const raw = event as Record<string, unknown>;
            // Gifts and votes are matched by user: without an explicit userKey, the sender's handle identifies them.
            const handle = typeof raw.sender === 'string' ? raw.sender.trim().replace(/^@/, '').toLowerCase() : '';
            event = {
                ...raw,
                type: raw.type ?? url.pathname.slice('/events/'.length),
                ...(url.pathname === '/events/chat' ? { sender: raw.sender ?? '@TikTok' } : {}),
                ...(raw.userKey === undefined && handle ? { userKey: `handle:${handle}` } : {}),
            };
        }
        if (!isLiveEvent(event) || url.pathname !== `/events/${event.type}`) {
            console.warn(`[evento] rechazado (formato inválido) en ${url.pathname}: ${body.slice(0, 200)}`);
            reply(400, { error: 'Invalid event' });
            return;
        }
        inbox.accept(event);
        console.info(`[evento] ${event.type} recibido${event.type === 'chat' ? `: sender=${event.sender} text=${JSON.stringify(event.text.slice(0, 80))}` : ''}`);
        reply(202, { accepted: true });
    } catch (error) {
        console.error('Failed to accept event:', error);
        if (!response.headersSent) reply(500, { error: 'Could not accept event' });
    }
};

// "localhost" resolves to ::1 on many Windows clients, so listen on both loopback addresses.
const servers = [
    { server: createServer(handleRequest), host: '127.0.0.1', required: true },
    { server: createServer(handleRequest), host: '::1', required: false },
];
for (const { server, host, required } of servers) {
    server.on('error', error => {
        if (required) throw error;
        console.warn(`Could not listen on ${host}:`, error.message);
    });
    server.listen(port, host, () => {
        if (required) {
            logic.start();
            inbox.start();
        }
        console.info(`Logic API listening on http://${host.includes(':') ? `[${host}]` : host}:${port}`);
    });
}
