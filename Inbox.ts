import { DatabaseSync } from 'node:sqlite';
import type { LiveEvent } from './LiveEvent';

export class Inbox {
    private readonly database: DatabaseSync;
    private readonly active = new Set<string>();
    private readonly retries = new Map<string, ReturnType<typeof setTimeout>>();
    private closed = false;

    constructor(path: string, private readonly handle: (event: LiveEvent) => Promise<void>) {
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
        const rows = this.database.prepare('SELECT payload FROM incoming_events WHERE completed = 0 ORDER BY rowid').all() as { payload: string }[];
        for (const row of rows) this.dispatch(JSON.parse(row.payload) as LiveEvent);
    }

    accept(event: LiveEvent): boolean {
        const payload = JSON.stringify(event);
        const result = this.database.prepare(
            'INSERT OR IGNORE INTO incoming_events (delivery_id, payload) VALUES (?, ?)',
        ).run(event.deliveryId, payload);
        if (Number(result.changes) === 0) {
            const existing = this.database.prepare('SELECT payload FROM incoming_events WHERE delivery_id = ?')
                .get(event.deliveryId) as { payload: string };
            if (existing.payload !== payload) throw new Error('Delivery ID already used for a different event');
            return false;
        }
        this.dispatch(event);
        return true;
    }

    close(): void {
        this.closed = true;
        for (const timer of this.retries.values()) clearTimeout(timer);
        this.database.close();
    }

    private dispatch(event: LiveEvent): void {
        if (this.closed || this.active.has(event.deliveryId)) return;
        this.active.add(event.deliveryId);
        void this.handle(event).then(() => {
            if (!this.closed) this.database.prepare('UPDATE incoming_events SET completed = 1 WHERE delivery_id = ?').run(event.deliveryId);
        }).catch(error => {
            console.error(`Failed to process delivery ${event.deliveryId}; retrying:`, error);
            if (!this.closed) {
                this.retries.set(event.deliveryId, setTimeout(() => {
                    this.retries.delete(event.deliveryId);
                    this.dispatch(event);
                }, 5000));
            }
        }).finally(() => this.active.delete(event.deliveryId));
    }
}
