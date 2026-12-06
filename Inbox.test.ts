import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Inbox } from './Inbox';

test('recovers unfinished deliveries and ignores a repeated delivery ID', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gift-inbox-'));
    const path = join(dir, 'inbox.sqlite');
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const event = { type: 'chat' as const, deliveryId: 'delivery-1', sender: '@fan', text: 'hello' };
    const first = new Inbox(path, async () => pending);
    assert.equal(first.accept(event), true);
    assert.equal(first.accept(event), false);
    assert.throws(() => first.accept({ ...event, text: 'different' }), /different event/);
    first.close();
    finish();
    await new Promise(resolve => setImmediate(resolve));
    const received: string[] = [];
    const second = new Inbox(path, async delivery => { received.push(delivery.deliveryId); });
    second.start();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(second.accept(event), false);
    assert.deepEqual(received, ['delivery-1']);
    second.close();
    rmSync(dir, { recursive: true, force: true });
});
