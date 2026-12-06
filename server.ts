import { createServer } from 'node:http';
import { Inbox } from './Inbox';
import { isLiveEvent } from './LiveEvent';
import { LogicService } from './LogicService';
import { SQLITE_DATABASE_PATH } from './config';

const port = Number(process.env.LOGIC_API_PORT ?? '8790');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid LOGIC_API_PORT');
const token = process.env.LOGIC_API_TOKEN;
const logic = new LogicService();
const inbox = new Inbox(SQLITE_DATABASE_PATH, event => logic.handle(event));

const server = createServer(async (request, response) => {
    const reply = (status: number, body: object) => {
        response.writeHead(status, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(body));
    };
    if (token && request.headers.authorization !== `Bearer ${token}`) {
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
    if (request.method !== 'POST' || (url.pathname !== '/events/chat' && url.pathname !== '/events/gift')) {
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
            reply(400, { error: 'Invalid JSON' });
            return;
        }
        if (!isLiveEvent(event) || url.pathname !== `/events/${event.type}`) {
            reply(400, { error: 'Invalid event' });
            return;
        }
        try {
            const accepted = inbox.accept(event);
            reply(accepted ? 202 : 200, { accepted: true, duplicate: !accepted });
        } catch (error) {
            if (error instanceof Error && error.message === 'Delivery ID already used for a different event') {
                reply(409, { error: error.message });
                return;
            }
            throw error;
        }
    } catch (error) {
        console.error('Failed to accept event:', error);
        if (!response.headersSent) reply(500, { error: 'Could not accept event' });
    }
});

server.listen(port, '127.0.0.1', () => {
    logic.start();
    inbox.start();
    console.info(`Logic API listening on http://127.0.0.1:${port}`);
});
