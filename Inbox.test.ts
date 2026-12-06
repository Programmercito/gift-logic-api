import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Inbox } from './Inbox';

test('recovers unfinished events and never merges events that share a client id', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gift-inbox-'));
    const path = join(dir, 'inbox.sqlite');
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const event = { type: 'chat' as const, deliveryId: 'delivery-1', eventId: 'same', sender: '@fan', text: 'hello' };
    const first = new Inbox(path, async () => pending);
    first.accept(event);
    first.accept(event);
    first.accept({ ...event, text: 'different' });
    first.close();
    finish();
    await new Promise(resolve => setImmediate(resolve));
    const received: string[] = [];
    const second = new Inbox(path, async delivery => { received.push((delivery as { text: string }).text); });
    second.start();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(received, ['hello', 'hello', 'different']);
    second.close();
    rmSync(dir, { recursive: true, force: true });
});
