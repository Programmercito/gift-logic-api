import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

test('competition sends only matching chats and consumes gifts for the correct voter', () => {
    const script = `
        const events = [];
        const logs = [];
        console.info = (...args) => logs.push(args.join(' '));
        console.warn = console.error = () => {};
        globalThis.fetch = async (_url, options) => {
            events.push(JSON.parse(options.body));
            return { ok: true };
        };
        const { LogicService } = await import('./LogicService.ts');
        const logic = new LogicService();
        logic.start();
        await logic.handle({type:'chat', deliveryId:'0', eventId:'c0', sender:'@fan', userKey:'fan', text:'hola'});
        await logic.handle({type:'gift', deliveryId:'1', eventId:'g1', sender:'@fan', userKey:'fan', gift:'Rosa', count:3, diamonds:30});
        await logic.handle({type:'gift', deliveryId:'2', eventId:'g2', sender:'@fan', userKey:'fan', gift:'Rosa', count:1, diamonds:5});
        const beforeVote = logic.status('fan');
        await logic.handle({type:'chat', deliveryId:'3', eventId:'c1', sender:'@fan', userKey:'fan', text:'Voto para Lucifer'});
        await logic.handle({type:'chat', deliveryId:'4', eventId:'c2', sender:'@fan', userKey:'fan', text:'Voto A'});
        await logic.handle({type:'chat', deliveryId:'5', eventId:'c3', sender:'@fan', userKey:'fan', text:'Á'});
        await logic.handle({type:'chat', deliveryId:'6', eventId:'c4', sender:'@fan', userKey:'fan', text:'A y B'});
        await logic.handle({type:'chat', deliveryId:'7', eventId:'c5', sender:'@fan', userKey:'fan', text:'A!'});
        await logic.handle({type:'chat', deliveryId:'8', eventId:'c6', sender:'@fan2', userKey:'fan2', text:'Jesus!'});
        await logic.handle({type:'chat', deliveryId:'9', eventId:'c7', sender:'@fan2', userKey:'fan2', text:'b'});
        await logic.handle({type:'chat', deliveryId:'10', eventId:'c8', sender:'@fan', userKey:'fan', text:'Me gusta Lucifer'});
        logic.stop();
        process.stdout.write(JSON.stringify({ events, beforeVote, logs }));
    `;
    const result = spawnSync(process.execPath, ['--import=tsx', '--input-type=module', '--eval', script], {
        encoding: 'utf8',
        env: {
            ...process.env, APP_MODE: 'competition',
            COMPETITION_MIN_INTERVAL_SECONDS: '1000', COMPETITION_MAX_INTERVAL_SECONDS: '1000',
            FREE_MESSAGES_ENABLED: 'false', MAX_VISIBLE_MESSAGES: '1', COMMENT_DURATION_SECONDS: '25',
            TELEGRAM_BOT_TOKEN: '', TELEGRAM_CHAT_ID: '', SQLITE_DATABASE_PATH: ':memory:',
        },
    });
    assert.equal(result.status, 0, result.stderr);
    const { events, beforeVote, logs } = JSON.parse(result.stdout) as {
        events: Array<{ action: string; text?: string; gift?: string; diamonds?: number; repetitions?: number }>;
        beforeVote: { competition: { pendingDiamonds: number; pendingVoters: number; userPendingDiamonds: number } };
        logs: string[];
    };
    assert.equal(beforeVote.competition.pendingDiamonds, 35);
    assert.equal(beforeVote.competition.pendingVoters, 1);
    assert.equal(beforeVote.competition.userPendingDiamonds, 35);
    assert.deepEqual(events.filter(event => event.action === 'gift').map(event => [event.gift, event.diamonds]), [['Rosa', 30], ['Rosa', 5]]);
    assert.deepEqual(events.filter(event => ['a!', 'b'].includes(event.text ?? ''))
        .map(event => [event.text, event.repetitions]), [['a!', 105], ['b', 1]]);
    assert.ok(!events.some(event => event.text === 'voto para lucifer'));
    assert.ok(!events.some(event => event.text === 'voto a'));
    assert.ok(!events.some(event => event.text === 'a'));
    assert.ok(!events.some(event => event.text === 'á'));
    assert.ok(!events.some(event => event.text === 'a y b'));
    assert.ok(!events.some(event => event.text === 'jesus!'));
    assert.ok(!events.some(event => event.text === 'hola'));
    assert.ok(!events.some(event => event.text === 'me gusta lucifer'));
    assert.ok(logs.some(log => log.includes('\u001b[36m[CHAT REAL ENTRÓ A LOGIC]\u001b[0m') && log.includes('text="A!"')));
});

test('bomb competition applies gift diamonds only to the donor next valid vote', () => {
    const script = `
        const events = [];
        console.info = console.warn = console.error = () => {};
        globalThis.fetch = async (_url, options) => {
            events.push(JSON.parse(options.body));
            return { ok: true };
        };
        const { LogicService } = await import('./LogicService.ts');
        const logic = new LogicService();
        await logic.handle({type:'follow', deliveryId:'f1', eventId:'follow-1', sender:'@fan'});
        await logic.handle({type:'gift', deliveryId:'g1', eventId:'gift-1', sender:'@fan', userKey:'fan', gift:'León', count:2, diamonds:50});
        await logic.handle({type:'chat', deliveryId:'c1', eventId:'chat-1', sender:'@fan', userKey:'fan', text:'Lucifer'});
        await logic.handle({type:'chat', deliveryId:'c2', eventId:'chat-2', sender:'@fan', userKey:'fan', text:'A'});
        await logic.handle({type:'chat', deliveryId:'c3', eventId:'chat-3', sender:'@other', userKey:'other', text:'Jesus'});
        await logic.handle({type:'chat', deliveryId:'c4', eventId:'chat-4', sender:'@other', userKey:'other', text:'B'});
        logic.stop();
        process.stdout.write(JSON.stringify(events));
    `;
    const result = spawnSync(process.execPath, ['--import=tsx', '--input-type=module', '--eval', script], {
        encoding: 'utf8',
        env: {
            ...process.env, APP_MODE: 'competition_bombs',
            EVENT_API_URL: 'http://127.0.0.1:8787/event',
            COMPETITION_MIN_INTERVAL_SECONDS: '1000', COMPETITION_MAX_INTERVAL_SECONDS: '1000',
            FREE_MESSAGES_ENABLED: 'false', MAX_VISIBLE_MESSAGES: '1', COMMENT_DURATION_SECONDS: '25',
            SQLITE_DATABASE_PATH: ':memory:', TELEGRAM_BOT_TOKEN: '', TELEGRAM_CHAT_ID: '',
        },
    });
    assert.equal(result.status, 0, result.stderr);
    const sent = JSON.parse(result.stdout) as Array<Record<string, unknown>>;
    assert.ok(sent.some(event => event.action === 'follow' && event.sender === '@fan'));
    assert.ok(sent.some(event => event.action === 'gift' && event.diamonds === 50));
    assert.deepEqual(sent.filter(event => event.action === 'text').map(event => [event.text, event.repetitions]), [
        ['a', 150],
        ['b', 1],
    ]);
});
