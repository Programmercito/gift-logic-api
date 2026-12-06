import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export class CompetitionVoteStore {
    private readonly database: DatabaseSync;

    constructor(databasePath: string) {
        this.database = new DatabaseSync(databasePath);
        this.database.exec(`
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS competition_gifts (
                id INTEGER PRIMARY KEY,
                user_key TEXT NOT NULL,
                diamonds REAL NOT NULL,
                claim_id TEXT
            );
            CREATE INDEX IF NOT EXISTS competition_gifts_pending ON competition_gifts (user_key, claim_id);
            CREATE TABLE IF NOT EXISTS competition_gift_events (event_id TEXT PRIMARY KEY);
            CREATE TABLE IF NOT EXISTS competition_chats (event_id TEXT PRIMARY KEY);
            CREATE TABLE IF NOT EXISTS competition_vote_claims (claim_id TEXT PRIMARY KEY, event_id TEXT);
            DELETE FROM competition_chats WHERE event_id IN (SELECT event_id FROM competition_vote_claims);
            UPDATE competition_gifts SET claim_id = NULL WHERE claim_id IS NOT NULL;
            DELETE FROM competition_vote_claims;
        `);
    }

    addGift(userKey: string, diamonds: number, eventId?: string): boolean {
        if (!Number.isFinite(diamonds) || diamonds <= 0) return false;
        return this.inTransaction(() => {
            if (eventId) {
                const result = this.database.prepare(
                    'INSERT OR IGNORE INTO competition_gift_events (event_id) VALUES (?)',
                ).run(eventId);
                if (Number(result.changes) !== 1) return false;
            }
            this.database.prepare('INSERT INTO competition_gifts (user_key, diamonds) VALUES (?, ?)').run(userKey, diamonds);
            return true;
        });
    }

    getStatus(userKey?: string): { pendingDiamonds: number; pendingVoters: number; inFlightDiamonds: number; userPendingDiamonds?: number } {
        const row = this.database.prepare(`
            SELECT COALESCE(SUM(CASE WHEN claim_id IS NULL THEN diamonds ELSE 0 END), 0) AS pendingDiamonds,
                   COUNT(DISTINCT CASE WHEN claim_id IS NULL THEN user_key END) AS pendingVoters,
                   COALESCE(SUM(CASE WHEN claim_id IS NOT NULL THEN diamonds ELSE 0 END), 0) AS inFlightDiamonds
            FROM competition_gifts
        `).get() as { pendingDiamonds: number; pendingVoters: number; inFlightDiamonds: number };
        if (!userKey) return row;
        const user = this.database.prepare(
            'SELECT COALESCE(SUM(diamonds), 0) AS total FROM competition_gifts WHERE user_key = ? AND claim_id IS NULL',
        ).get(userKey) as { total: number };
        return { ...row, userPendingDiamonds: Number(user.total) };
    }

    claimVote(userKey: string | undefined, eventId?: string): { claimId: string; repetitions: number } | undefined {
        return this.inTransaction(() => {
            if (eventId) {
                const result = this.database.prepare('INSERT OR IGNORE INTO competition_chats (event_id) VALUES (?)').run(eventId);
                if (Number(result.changes) !== 1) return undefined;
            }
            const claimId = randomUUID();
            this.database.prepare('INSERT INTO competition_vote_claims (claim_id, event_id) VALUES (?, ?)').run(claimId, eventId ?? null);
            if (userKey) {
                this.database.prepare(
                    'UPDATE competition_gifts SET claim_id = ? WHERE user_key = ? AND claim_id IS NULL',
                ).run(claimId, userKey);
            }
            const row = this.database.prepare(
                'SELECT COALESCE(SUM(diamonds), 0) AS total FROM competition_gifts WHERE claim_id = ?',
            ).get(claimId) as { total: number };
            return { claimId, repetitions: Number(row.total) || 1 };
        });
    }

    finishVote(claimId: string): void {
        this.inTransaction(() => {
            this.database.prepare('DELETE FROM competition_gifts WHERE claim_id = ?').run(claimId);
            this.database.prepare('DELETE FROM competition_vote_claims WHERE claim_id = ?').run(claimId);
        });
    }

    releaseVote(claimId: string, eventId?: string): void {
        this.inTransaction(() => {
            this.database.prepare('UPDATE competition_gifts SET claim_id = NULL WHERE claim_id = ?').run(claimId);
            this.database.prepare('DELETE FROM competition_vote_claims WHERE claim_id = ?').run(claimId);
            if (eventId) this.database.prepare('DELETE FROM competition_chats WHERE event_id = ?').run(eventId);
        });
    }

    close(): void {
        this.database.close();
    }

    private inTransaction<T>(action: () => T): T {
        this.database.exec('BEGIN IMMEDIATE');
        try {
            const result = action();
            this.database.exec('COMMIT');
            return result;
        } catch (error) {
            this.database.exec('ROLLBACK');
            throw error;
        }
    }
}
