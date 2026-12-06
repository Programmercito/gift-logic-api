import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { COMPETITION_NAMES, COMPETITION_PAUSE_SECONDS, FREE_MESSAGES_ENABLED, SIMULATED_MESSAGES, SIMULATED_SENDERS } from './config';

const maleHandles = ['luis', 'mateo', 'diego', 'tomas', 'nicolas', 'santiago', 'benjamin', 'thiago', 'joaquin', 'felipe', 'bruno', 'franco', 'gael', 'lautaro', 'simon', 'pablo', 'gabriel', 'andres', 'david', 'adrian'];
const femaleHandles = ['sofia', 'camila', 'valentina', 'martina', 'emilia', 'isabella', 'mia', 'catalina', 'olivia', 'ana', 'renata', 'julieta', 'abril', 'zoe', 'lucia', 'daniela', 'carolina', 'elena', 'paula', 'natalia'];
const maleNames = ['Luis', 'Mateo', 'Diego', 'Tomás', 'Nicolás', 'Santiago', 'Benjamín', 'Thiago', 'Joaquín', 'Felipe', 'Bruno', 'Franco', 'Gael', 'Lautaro', 'Simón', 'Pablo', 'Gabriel', 'Andrés', 'David', 'Adrián'];
const femaleNames = ['Sofía', 'Camila', 'Valentina', 'Martina', 'Emilia', 'Isabella', 'Mía', 'Catalina', 'Olivia', 'Ana', 'Renata', 'Julieta', 'Abril', 'Zoe', 'Lucía', 'Daniela', 'Carolina', 'Elena', 'Paula', 'Natalia'];
const latinAmericanCountries = [
    'Argentina', 'Bolivia', 'Brasil', 'Chile', 'Colombia', 'Costa Rica', 'Cuba', 'República Dominicana',
    'Ecuador', 'El Salvador', 'Guatemala', 'Honduras', 'México', 'Nicaragua', 'Panamá', 'Paraguay', 'Perú',
    'Uruguay', 'Venezuela',
];
const normalize = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es');
const wordsIn = (value: string) => new Set(normalize(value).split(/[^\p{L}\p{N}]+/u));

test('loads varied simulated messages with separate sender identities', () => {
    assert.equal(FREE_MESSAGES_ENABLED, true);
    assert.equal(SIMULATED_MESSAGES.length, 1000);
    assert.equal(SIMULATED_SENDERS.length, 1000);
    assert.equal(new Set(SIMULATED_MESSAGES).size, 1000);
    assert.equal(new Set(SIMULATED_SENDERS).size, 1000);
    assert.ok(SIMULATED_MESSAGES.every(message => !/\p{Extended_Pictographic}/u.test(message)));
    assert.ok(SIMULATED_MESSAGES.every(message => message.split(/\s+/).length <= 14));
    assert.ok(SIMULATED_MESSAGES.every(message => !/@[\w]+/u.test(message)));
    assert.ok(SIMULATED_SENDERS.every((sender, index) => {
        const senderName = sender.toLowerCase().slice(1).split('_')[0];
        const words = wordsIn(SIMULATED_MESSAGES[index]);
        const senderIsMale = maleHandles.includes(senderName);
        const senderIsFemale = femaleHandles.includes(senderName);
        const recipientIsMale = maleNames.some(name => words.has(normalize(name)));
        const recipientIsFemale = femaleNames.some(name => words.has(normalize(name)));
        return senderIsMale
            ? recipientIsFemale && !words.has(senderName)
            : senderIsFemale && recipientIsMale && !words.has(senderName);
    }));
    assert.ok(SIMULATED_SENDERS.every((sender, index) => {
        const senderName = sender.toLowerCase().slice(1).split('_')[0];
        return index % 2 === 0 ? maleHandles.includes(senderName) : femaleHandles.includes(senderName);
    }));
    assert.ok(SIMULATED_MESSAGES.slice(700).every(message =>
        latinAmericanCountries.some(country => normalize(message).includes(normalize(country)))
            && [...maleNames, ...femaleNames].some(name => wordsIn(message).has(normalize(name))),
    ));
    assert.ok(new Set(SIMULATED_MESSAGES.map(message => message.split(/\s+/).slice(0, 3).join(' '))).size >= 300);
    assert.ok(new Set(SIMULATED_MESSAGES.flatMap(message =>
        message.toLocaleLowerCase('es').split(/[^\p{L}\p{N}]+/u),
    )).size > 100);
});

test('uses Lucifer and Jesus as the configured competition names', () => {
    assert.deepEqual(COMPETITION_NAMES, ['Lucifer', 'Jesus']);
});

test('pauses competition simulation for three minutes by default', () => {
    assert.equal(COMPETITION_PAUSE_SECONDS, 180);
});

test('competition settings validate mode, names, and interval bounds', () => {
    const loadConfig = (settings: Record<string, string>) => spawnSync(
        process.execPath,
        ['--import=tsx', '--input-type=module', '--eval', "import { APP_MODE, COMPETITION_NAMES } from './config.ts'; console.log(JSON.stringify([APP_MODE, COMPETITION_NAMES]));"],
        { encoding: 'utf8', env: { ...process.env, ...settings } },
    );
    const valid = loadConfig({
        APP_MODE: 'competition', COMPETITION_NAME_1: 'Equipo A', COMPETITION_NAME_2: 'Equipo B',
        COMPETITION_MIN_INTERVAL_SECONDS: '2', COMPETITION_MAX_INTERVAL_SECONDS: '8',
    });
    assert.equal(valid.status, 0, valid.stderr);
    assert.deepEqual(JSON.parse(valid.stdout), ['competition', ['Equipo A', 'Equipo B']]);

    const bombCompetition = loadConfig({
        APP_MODE: 'competition_bombs', COMPETITION_NAME_1: 'Equipo A', COMPETITION_NAME_2: 'Equipo B',
    });
    assert.equal(bombCompetition.status, 0, bombCompetition.stderr);
    assert.deepEqual(JSON.parse(bombCompetition.stdout), ['competition_bombs', ['Equipo A', 'Equipo B']]);

    for (const [settings, expected] of [
        [{ APP_MODE: 'unknown' }, 'APP_MODE must be'],
        [{ APP_MODE: 'competition', COMPETITION_NAME_1: 'messi', COMPETITION_NAME_2: 'MESSI' }, 'names must be different'],
        [{ APP_MODE: 'competition', COMPETITION_MIN_INTERVAL_SECONDS: '9', COMPETITION_MAX_INTERVAL_SECONDS: '2' }, 'must not exceed'],
        [{ APP_MODE: 'competition', COMPETITION_PAUSE_SECONDS: '0' }, 'COMPETITION_PAUSE_SECONDS must be'],
    ] as const) {
        const result = loadConfig(settings);
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, new RegExp(expected));
    }
});
