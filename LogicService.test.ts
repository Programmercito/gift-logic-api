import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

test('competition sends only matching chats and consumes gifts for the correct voter', () => {
    const script = `
        const events = [];
        console.info = console.warn = console.error = () => {};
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
        await logic.handle({type:'chat', deliveryId:'4', eventId:'c2', sender:'@fan2', userKey:'fan2', text:'Jesus!'});
        await logic.handle({type:'chat', deliveryId:'5', eventId:'c3', sender:'@fan', userKey:'fan', text:'Me gusta Lucifer'});
        logic.stop();
        process.stdout.write(JSON.stringify({ events, beforeVote }));
    `;
    const result = spawnSync(process.execPath, ['--import=tsx', '--input-type=module', '--eval', script], {
        encoding: 'utf8',
        env: {
            ...process.env, APP_MODE: 'competition', COMPETITION_NAME_1: 'lucifer', COMPETITION_NAME_2: 'jesus',
            COMPETITION_MIN_INTERVAL_SECONDS: '1000', COMPETITION_MAX_INTERVAL_SECONDS: '1000',
            FREE_MESSAGES_ENABLED: 'false', MAX_VISIBLE_MESSAGES: '1', COMMENT_DURATION_SECONDS: '25',
            TELEGRAM_BOT_TOKEN: '', TELEGRAM_CHAT_ID: '', SQLITE_DATABASE_PATH: ':memory:',
        },
    });
    assert.equal(result.status, 0, result.stderr);
    const { events, beforeVote } = JSON.parse(result.stdout) as {
        events: Array<{ action: string; text?: string; gift?: string; diamonds?: number; repetitions?: number }>;
        beforeVote: { competition: { pendingDiamonds: number; pendingVoters: number; userPendingDiamonds: number } };
    };
    assert.equal(beforeVote.competition.pendingDiamonds, 35);
    assert.equal(beforeVote.competition.pendingVoters, 1);
    assert.equal(beforeVote.competition.userPendingDiamonds, 35);
    assert.deepEqual(events.filter(event => event.action === 'gift').map(event => [event.gift, event.diamonds]), [['Rosa', 30], ['Rosa', 5]]);
    assert.deepEqual(events.filter(event => ['voto para lucifer', 'jesus!'].includes(event.text ?? ''))
        .map(event => [event.text, event.repetitions]), [['voto para lucifer', 35], ['jesus!', 1]]);
    assert.ok(!events.some(event => event.text === 'hola'));
    assert.ok(!events.some(event => event.text === 'me gusta lucifer'));
});
