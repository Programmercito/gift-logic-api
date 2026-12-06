import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CompetitionVoteStore } from './CompetitionVoteStore';

function cleanup(path: string, directory: string): void {
    for (const file of [path, `${path}-wal`, `${path}-shm`]) {
        if (existsSync(file)) unlinkSync(file);
    }
    rmdirSync(directory);
}

test('persists gifts per user across restarts, sums them and consumes once', () => {
    const directory = mkdtempSync(join(tmpdir(), 'competition-votes-'));
    const path = join(directory, 'votes.sqlite');
    try {
        let store = new CompetitionVoteStore(path);
        assert.equal(store.addGift('ana', 10, 'gift-1'), true);
        assert.equal(store.addGift('ana', 5, 'gift-2'), true);
        assert.equal(store.addGift('ana', 10, 'gift-1'), false);
        store.addGift('luis', 7, 'gift-3');
        store.close();

        store = new CompetitionVoteStore(path);
        const ana = store.claimVote('ana', 'chat-1')!;
        assert.equal(ana.repetitions, 15);
        assert.equal(store.claimVote('ana', 'chat-1'), undefined);
        const nextAna = store.claimVote('ana', 'chat-2')!;
        assert.equal(nextAna.repetitions, 1);
        assert.equal(store.claimVote('luis')!.repetitions, 7);
        store.finishVote(ana.claimId);
        store.finishVote(nextAna.claimId);
        assert.equal(store.addGift('ana', 10, 'gift-1'), false);
        store.close();
    } finally {
        cleanup(path, directory);
    }
});

test('releases failed sends without losing gifts received while a vote is in flight', () => {
    const store = new CompetitionVoteStore(':memory:');
    store.addGift('ana', 10, 'gift-1');
    const first = store.claimVote('ana', 'chat-1')!;
    store.addGift('ana', 5, 'gift-2');
    store.releaseVote(first.claimId, 'chat-1');
    const retry = store.claimVote('ana', 'chat-1')!;
    assert.equal(retry.repetitions, 15);
    store.finishVote(retry.claimId);
    store.close();
});

test('recovers interrupted votes and their event IDs on restart', () => {
    const directory = mkdtempSync(join(tmpdir(), 'competition-recovery-'));
    const path = join(directory, 'votes.sqlite');
    try {
        let store = new CompetitionVoteStore(path);
        store.addGift('ana', 20, 'gift-1');
        assert.equal(store.claimVote('ana', 'chat-1')!.repetitions, 20);
        store.close();
        store = new CompetitionVoteStore(path);
        const recovered = store.claimVote('ana', 'chat-1')!;
        assert.equal(recovered.repetitions, 20);
        store.finishVote(recovered.claimId);
        store.close();
    } finally {
        cleanup(path, directory);
    }
});
