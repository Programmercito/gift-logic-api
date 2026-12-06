import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CreditStore } from './CreditStore';

test('marks an interrupted send as used after restart to avoid replaying an old chat', () => {
    const directory = mkdtempSync(join(tmpdir(), 'gift-detector-recovery-'));
    const databasePath = join(directory, 'credits.sqlite');
    let store: CreditStore | undefined;

    try {
        store = new CreditStore(databasePath);
        store.addDiamonds(10, 10);
        assert.notEqual(store.claimNextCredit(), null);
        assert.deepEqual(store.getCreditStatusCounts(), { pending: 0, sending: 1, used: 0 });
        store.close();
        store = undefined;

        store = new CreditStore(databasePath);
        assert.deepEqual(store.getCreditStatusCounts(), { pending: 0, sending: 0, used: 1 });
    } finally {
        store?.close();
        rmSync(directory, { recursive: true, force: true });
    }
});

test('credits a replayed gift only once across restarts', () => {
    const directory = mkdtempSync(join(tmpdir(), 'gift-credit-dedup-'));
    const databasePath = join(directory, 'credits.sqlite');
    let store = new CreditStore(databasePath);
    try {
        store.addDiamonds(5, 2, 'gift-1');
        store.close();
        store = new CreditStore(databasePath);
        store.addDiamonds(5, 2, 'gift-1');
        assert.equal(store.getPendingMessages(), 2);
        assert.equal(store.getPendingDiamonds(), 1);
        store.addDiamonds(1, 2, 'gift-2');
        assert.equal(store.getPendingMessages(), 3);
    } finally {
        store.close();
        rmSync(directory, { recursive: true, force: true });
    }
});
