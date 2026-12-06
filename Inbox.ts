import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { LiveEvent } from './LiveEvent';

// Client ids (eventId/deliveryId) are never used to reject or merge events: each accepted event gets its own internal id.
export class Inbox {
    private readonly database: DatabaseSync;
    private readonly active = new Set<string>();
    private readonly retries = new Map<string, ReturnType<typeof setTimeout>>();
    private closed = false;

    constructor(path: string, private readonly handle: (event: LiveEvent, inboxId: string) => Promise<void>) {
        this.database = new DatabaseSync(path);
        this.database.exec(`
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS incoming_events (
                delivery_id TEXT PRIMARY KEY,
                payload TEXT NOT NULL,
                completed INTEGER NOT NULL DEFAULT 0
            );
        `);
    }

    start(): void {
        const rows = this.database.prepare('SELECT delivery_id, payload FROM incoming_events WHERE completed = 0 ORDER BY rowid').all() as
            { delivery_id: string; payload: string }[];
        for (const row of rows) this.dispatch(JSON.parse(row.payload) as LiveEvent, row.delivery_id);
    }

    accept(event: LiveEvent): void {
        const inboxId = randomUUID();
        this.database.prepare('INSERT INTO incoming_events (delivery_id, payload) VALUES (?, ?)').run(inboxId, JSON.stringify(event));
        this.dispatch(event, inboxId);
    }

    close(): void {
        this.closed = true;
        for (const timer of this.retries.values()) clearTimeout(timer);
        this.database.close();
    }

    private dispatch(event: LiveEvent, inboxId: string): void {
        if (this.closed || this.active.has(inboxId)) return;
        this.active.add(inboxId);
        void this.handle(event, inboxId).then(() => {
            if (!this.closed) this.database.prepare('UPDATE incoming_events SET completed = 1 WHERE delivery_id = ?').run(inboxId);
        }).catch(error => {
            console.error(`Failed to process event ${inboxId}; retrying:`, error);
            if (!this.closed) {
                this.retries.set(inboxId, setTimeout(() => {
                    this.retries.delete(inboxId);
                    this.dispatch(event, inboxId);
                }, 5000));
            }
        }).finally(() => this.active.delete(inboxId));
    }
}
