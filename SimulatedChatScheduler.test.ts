import assert from 'node:assert/strict';
import test from 'node:test';
import { SimulatedChatScheduler, type ScheduleTimeout } from './SimulatedChatScheduler';
import { CompetitionMode } from './CompetitionMode';
import { CompetitionVoteStore } from './CompetitionVoteStore';

class ManualTimeouts {
    private now = 0;
    private readonly tasks: Array<{ callback: () => void; dueAt: number; delayMs: number; canceled: boolean }> = [];

    readonly schedule: ScheduleTimeout = (callback, delayMs) => {
        const task = { callback, dueAt: this.now + delayMs, delayMs, canceled: false };
        this.tasks.push(task);
        return () => { task.canceled = true; };
    };

    get nowMs(): number {
        return this.now;
    }

    runNext(): number {
        let nextIndex = -1;
        for (let index = 0; index < this.tasks.length; index += 1) {
            if (this.tasks[index].canceled) continue;
            if (nextIndex === -1 || this.tasks[index].dueAt < this.tasks[nextIndex].dueAt) nextIndex = index;
        }
        if (nextIndex === -1) throw new Error('No scheduled timeout to run');
        const [task] = this.tasks.splice(nextIndex, 1);
        this.now = task.dueAt;
        task.callback();
        return task.delayMs;
    }
}

const flushPromises = () => new Promise<void>(resolve => setImmediate(resolve));

const deterministicRandom = () => {
    const values = [0, 0.25, 0.5, 0.75];
    let index = 0;
    return () => values[index++ % values.length];
};

test('shows up to three messages concurrently, adding one every five seconds', async () => {
    const timeouts = new ManualTimeouts();
    const sent: Array<[string, string, number, number]> = [];
    const scheduler = new SimulatedChatScheduler(
        async (sender, text, duration) => { sent.push([sender, text, duration, timeouts.nowMs]); },
        ['Message one', 'Message two', 'Message three', 'Message four'],
        ['@sender_001', '@sender_002', '@sender_003', '@sender_004'],
        25,
        5_000,
        deterministicRandom(),
        timeouts.schedule,
        1,
        3,
    );

    scheduler.start();
    await flushPromises();
    assert.deepEqual(sent.map(([, text, , at]) => [text, at]), [['Message one', 0]]);

    timeouts.runNext();
    await flushPromises();
    timeouts.runNext();
    await flushPromises();
    assert.deepEqual(sent.map(([, text, , at]) => [text, at]), [
        ['Message one', 0],
        ['Message two', 5_000],
        ['Message three', 10_000],
    ]);
    assert.equal(sent.filter(([, , duration]) => duration === 25).length, 3);

    timeouts.runNext(); // Slot still full at 15 seconds.
    await flushPromises();
    timeouts.runNext(); // Slot still full at 20 seconds.
    await flushPromises();
    assert.equal(sent.length, 3);

    while (sent.length < 4) {
        timeouts.runNext();
        await flushPromises();
    }
    assert.deepEqual(sent[3], ['@sender_004', 'Message four', 25, 25_000]);
    assert.ok(sent.every(([, , duration]) => duration === 25));
    scheduler.stop();
});

test('real messages take the next visible slots and pause simulated enqueues', async () => {
    const timeouts = new ManualTimeouts();
    const sent: Array<[string, string, number, number]> = [];
    const scheduler = new SimulatedChatScheduler(
        async (sender, text, duration) => { sent.push([sender, text, duration, timeouts.nowMs]); },
        ['Simulated one', 'Simulated two', 'Simulated three', 'Simulated four'],
        ['@sim_001', '@sim_002', '@sim_003', '@sim_004'],
        25,
        5_000,
        deterministicRandom(),
        timeouts.schedule,
        1,
        3,
    );

    scheduler.start();
    await flushPromises();
    timeouts.runNext();
    await flushPromises();
    timeouts.runNext();
    await flushPromises();
    assert.equal(sent.length, 3);

    let firstRealFinished = false;
    let secondRealFinished = false;
    const firstReal = scheduler.sendRealMessage('@ana_0001', 'Real one').then(() => { firstRealFinished = true; });
    const secondReal = scheduler.sendRealMessage('@luis_0002', 'Real two').then(() => { secondRealFinished = true; });
    await flushPromises();

    while (sent.length < 5) {
        timeouts.runNext();
        await flushPromises();
    }
    assert.deepEqual(sent.slice(3), [
        ['@ana_0001', 'Real one', 25, 25_000],
        ['@luis_0002', 'Real two', 25, 30_000],
    ]);
    scheduler.stop();
    while (!firstRealFinished || !secondRealFinished) {
        timeouts.runNext();
        await flushPromises();
    }
    await Promise.all([firstReal, secondReal]);
});

test('does not apply the simulated pending limit to real messages', async () => {
    const timeouts = new ManualTimeouts();
    const sent: Array<[string, string, number, number]> = [];
    const scheduler = new SimulatedChatScheduler(
        async (sender, text, duration) => { sent.push([sender, text, duration, timeouts.nowMs]); },
        ['Simulated one', 'Simulated two', 'Simulated three'],
        ['@sim_001', '@sim_002', '@sim_003'],
        25,
        5_000,
        deterministicRandom(),
        timeouts.schedule,
        1,
        3,
    );

    scheduler.start();
    await flushPromises();
    timeouts.runNext();
    await flushPromises();
    timeouts.runNext();
    await flushPromises();
    assert.equal(sent.length, 3);

    const realMessages = [
        scheduler.sendRealMessage('@ana_0001', 'Priority real one'),
        scheduler.sendRealMessage('@luis_0002', 'Priority real two'),
        scheduler.sendRealMessage('@sofia_0003', 'Priority real three'),
    ];
    while (sent.length < 6) {
        timeouts.runNext();
        await flushPromises();
    }
    assert.deepEqual(sent.slice(3), [
        ['@ana_0001', 'Priority real one', 25, 25_000],
        ['@luis_0002', 'Priority real two', 25, 30_000],
        ['@sofia_0003', 'Priority real three', 25, 35_000],
    ]);

    scheduler.stop();
    await Promise.all(realMessages);
});

test('admin shares visible slots and keeps its configured sixty-second duration', async () => {
    const timeouts = new ManualTimeouts();
    const sent: Array<[string, string, number, number]> = [];
    const scheduler = new SimulatedChatScheduler(
        async (sender, text, duration) => { sent.push([sender, text, duration, timeouts.nowMs]); },
        ['Simulated one', 'Simulated two', 'Simulated three'],
        ['@sim_001', '@sim_002', '@sim_003'],
        25,
        5_000,
        deterministicRandom(),
        timeouts.schedule,
        2,
        3,
    );

    scheduler.start();
    await flushPromises();
    timeouts.runNext();
    await flushPromises();
    timeouts.runNext();
    await flushPromises();
    let adminFinished = false;
    let realFinished = false;
    const admin = scheduler.enqueueMessage('@admin', 'Admin reminder', 60).then(() => { adminFinished = true; });
    const real = scheduler.sendRealMessage('@ana_0001', 'Real chat').then(() => { realFinished = true; });
    await flushPromises();

    while (sent.length < 4) {
        timeouts.runNext();
        await flushPromises();
    }
    assert.deepEqual(sent[3], ['@ana_0001', 'Real chat', 25, 25_000]);
    while (sent.length < 5) {
        timeouts.runNext();
        await flushPromises();
    }
    assert.deepEqual(sent[4], ['@admin', 'Admin reminder', 60, 50_000]);

    scheduler.stop();
    while (!adminFinished || !realFinished) {
        timeouts.runNext();
        await flushPromises();
        if (timeouts.nowMs > 200_000) throw new Error('Queued admin reminder did not finish');
    }
    await Promise.all([admin, real]);
});

test('real chat arriving before start is delivered before simulated text', async () => {
    const timeouts = new ManualTimeouts();
    const sent: string[] = [];
    const scheduler = new SimulatedChatScheduler(
        async (_sender, text) => { sent.push(text); },
        ['Simulated message'],
        ['@simulado_001'],
        5,
        5_000,
        Math.random,
        timeouts.schedule,
        1,
        3,
    );

    const real = scheduler.sendRealMessage('@ana', 'Real message');
    await flushPromises();
    assert.deepEqual(sent, ['Real message']);
    scheduler.start();
    while (sent.length < 2) {
        timeouts.runNext();
        await flushPromises();
    }
    await real;
    assert.deepEqual(sent, ['Real message', 'Simulated message']);
    scheduler.stop();
});

test('gift events pause simulated enqueues but allow real chat into a free slot', async () => {
    const timeouts = new ManualTimeouts();
    const sent: Array<[string, string, number, number]> = [];
    const scheduler = new SimulatedChatScheduler(
        async (sender, text, duration) => { sent.push([sender, text, duration, timeouts.nowMs]); },
        ['Simulated one', 'Simulated two', 'Simulated three'],
        ['@sim_001', '@sim_002', '@sim_003'],
        5,
        5_000,
        deterministicRandom(),
        timeouts.schedule,
        1,
        3,
    );

    scheduler.start();
    await flushPromises();
    const resumeGift = scheduler.pauseForRealEvent(10);
    const real = scheduler.sendRealMessage('@ana_0001', 'Credited real message');
    await flushPromises();
    assert.deepEqual(sent.map(([, text]) => text), ['Simulated one', 'Credited real message']);

    while (timeouts.nowMs < 10_000) {
        timeouts.runNext();
        await flushPromises();
    }
    resumeGift();
    while (sent.length < 3) {
        timeouts.runNext();
        await flushPromises();
    }
    assert.deepEqual(sent[2], ['@sim_002', 'Simulated two', 5, 10_000]);
    await real;
    scheduler.stop();
});

test('disabling free messages leaves real and admin queueing enabled', async () => {
    const timeouts = new ManualTimeouts();
    const sent: Array<[string, string, number]> = [];
    const scheduler = new SimulatedChatScheduler(
        async (sender, text, duration) => { sent.push([sender, text, duration]); },
        ['Free message'],
        ['@sim_001'],
        5,
        5_000,
        Math.random,
        timeouts.schedule,
        1,
        3,
        false,
    );

    scheduler.start();
    assert.deepEqual(sent, []);
    const real = scheduler.sendRealMessage('@ana_0001', 'Real chat');
    const admin = scheduler.enqueueMessage('@admin', 'Admin reminder', 60);
    await flushPromises();
    assert.deepEqual(sent, [['@ana_0001', 'Real chat', 5]]);

    timeouts.runNext();
    await flushPromises();
    await real;
    await flushPromises();
    assert.deepEqual(sent, [
        ['@ana_0001', 'Real chat', 5],
        ['@admin', 'Admin reminder', 60],
    ]);

    let adminFinished = false;
    void admin.then(() => { adminFinished = true; });
    while (!adminFinished) {
        timeouts.runNext();
        await flushPromises();
    }
    assert.deepEqual(sent.map(([, text]) => text), ['Real chat', 'Admin reminder']);
    scheduler.stop();
});

test('competition uses random intervals, names and senders, including repeated names', async () => {
    const timeouts = new ManualTimeouts();
    const sent: Array<[string, string, number]> = [];
    const values = [0, 0.9, 0.5, 0.5, 0, 0, 0.5, 1 - Number.EPSILON, 0.9, 0, 0.5, 0];
    let randomIndex = 0;
    const scheduler = new SimulatedChatScheduler(
        async (sender, text) => { sent.push([sender, text, timeouts.nowMs]); },
        ['messi', 'cr7'], ['@one', '@two'], 1, 5_000,
        () => values[randomIndex++ % values.length], timeouts.schedule, 1, 3, true,
        { maxIntervalMs: 15_000, allowRepeatedMessages: true, randomSender: true, maxRepetitions: 10 },
    );

    scheduler.start();
    await flushPromises();
    assert.deepEqual(sent, [['@two', 'messi', 0]]);
    assert.equal(timeouts.runNext(), 1_000);
    await flushPromises();
    assert.equal(timeouts.runNext(), 10_000);
    await flushPromises();
    assert.deepEqual(sent[1], ['@one', 'messi', 10_000]);
    assert.equal(timeouts.runNext(), 1_000);
    await flushPromises();
    assert.ok(timeouts.runNext() >= 14_999);
    await flushPromises();
    assert.deepEqual(sent[2].slice(0, 2), ['@one', 'cr7']);
    assert.ok(sent[2][2] >= 24_999 && sent[2][2] <= 25_000);
    scheduler.stop();
});

test('competition sends simulated and real messages without waiting for visible slots', async () => {
    const timeouts = new ManualTimeouts();
    const sent: Array<[string, number]> = [];
    const scheduler = new SimulatedChatScheduler(
        async (_sender, text) => { sent.push([text, timeouts.nowMs]); },
        ['messi'], ['@sim'], 25, 5_000,
        () => 0, timeouts.schedule, 1, 1, true,
        { maxIntervalMs: 5_000, allowRepeatedMessages: true, randomSender: true, maxRepetitions: 1 },
        false,
    );

    scheduler.start();
    await flushPromises();
    timeouts.runNext();
    await flushPromises();
    timeouts.runNext();
    await flushPromises();
    assert.deepEqual(sent, [['messi', 0], ['messi', 5_000], ['messi', 10_000]]);

    await Promise.all([
        scheduler.sendRealMessage('@fan1', 'voto 1'),
        scheduler.sendRealMessage('@fan2', 'voto 2'),
    ]);
    assert.deepEqual(sent.slice(3), [['voto 1', 10_000], ['voto 2', 10_000]]);
    scheduler.stop();
});

test('A and B votes pause simulation and are forwarded in lowercase', async () => {
    for (const [choice, normalizedChoice] of [['A', 'a'], ['B', 'b']] as const) {
        const timeouts = new ManualTimeouts();
        const sent: Array<[string, string, number]> = [];
        const scheduler = new SimulatedChatScheduler(
            async (sender, text) => { sent.push([sender, text, timeouts.nowMs]); },
            ['A', 'B'], ['@sim'], 1, 10_000,
            () => 0, timeouts.schedule, 1, 3, true,
            { maxIntervalMs: 10_000, allowRepeatedMessages: true, randomSender: true, maxRepetitions: 1 },
            false,
        );
        const store = new CompetitionVoteStore(':memory:');
        const competition = new CompetitionMode(scheduler, 120, store);

        scheduler.start();
        await flushPromises();
        await competition.handleChat('@fan', choice, 1, `${choice}-fan`, `${choice}-chat`);

        while (sent.filter(([sender]) => sender === '@sim').length < 2) {
            timeouts.runNext();
            await flushPromises();
        }

        assert.deepEqual(
            sent.filter(([sender]) => sender === '@sim').map(([, text, at]) => [text, at]),
            [['A', 0], ['A', 120_000]],
        );
        assert.ok(sent.some(([sender, text]) => sender === '@fan' && text === normalizedChoice));
        scheduler.stop();
        store.close();
    }
});

test('configured competitor names and phrases are not valid votes', async () => {
    const timeouts = new ManualTimeouts();
    const sent: Array<[string, number]> = [];
    const scheduler = new SimulatedChatScheduler(
        async (sender) => { sent.push([sender, timeouts.nowMs]); },
        ['A'], ['@sim'], 1, 10_000,
        () => 0, timeouts.schedule, 1, 3, true,
        { maxIntervalMs: 10_000, allowRepeatedMessages: true, randomSender: true, maxRepetitions: 1 },
        false,
    );
    const store = new CompetitionVoteStore(':memory:');
    const competition = new CompetitionMode(scheduler, 120, store);

    scheduler.start();
    await flushPromises();
    assert.equal(competition.handleChat('@fan', 'Lucifer', 1, 'fan', 'chat-1'), undefined);
    assert.equal(competition.handleChat('@fan', 'Voto A', 1, 'fan', 'chat-2'), undefined);
    assert.equal(competition.handleChat('@fan', 'AB', 1, 'fan', 'chat-3'), undefined);

    while (sent.filter(([sender]) => sender === '@sim').length < 2) {
        timeouts.runNext();
        await flushPromises();
    }

    assert.deepEqual(sent.filter(([sender]) => sender === '@sim'), [['@sim', 0], ['@sim', 10_000]]);
    scheduler.stop();
    store.close();
});

test('accepts uppercase or lowercase A/B with surrounding punctuation', async () => {
    const timeouts = new ManualTimeouts();
    const sent: string[] = [];
    const scheduler = new SimulatedChatScheduler(
        async (_sender, text) => { sent.push(text); },
        ['Jesús'], ['@sim'], 1, 10_000, () => 0, timeouts.schedule, 1, 3, false, undefined, false,
    );
    const store = new CompetitionVoteStore(':memory:');
    const competition = new CompetitionMode(scheduler, 120, store);

    await competition.handleChat('@fan', 'A!', 1, 'u1', 'c1');
    await competition.handleChat('@fan', 'b', 1, 'u2', 'c2');
    assert.equal(competition.handleChat('@fan', 'Jesus', 1, 'u3', 'c3'), undefined);

    assert.deepEqual(sent, ['a!', 'b']);
    store.close();
});

test('competition restores a failed vote so the same chat can retry with its diamonds', async () => {
    const timeouts = new ManualTimeouts();
    const sent: Array<number | undefined> = [];
    let fail = true;
    const scheduler = new SimulatedChatScheduler(
        async (_sender, _text, _duration, repetitions) => {
            sent.push(repetitions);
            if (fail) throw new Error('API unavailable');
        },
        [], [], 1, 10_000, () => 0, timeouts.schedule,
    );
    const store = new CompetitionVoteStore(':memory:');
    const competition = new CompetitionMode(scheduler, 120, store);
    competition.handleGift('@fan', 1, 'fan', 'gift-1');
    await assert.rejects(competition.handleChat('@fan', 'A', 1, 'fan', 'chat-1')!, /API unavailable/);
    fail = false;
    await competition.handleChat('@fan', 'A', 1, 'fan', 'chat-1');
    assert.deepEqual(sent, [3, 3]);
    store.close();
});
