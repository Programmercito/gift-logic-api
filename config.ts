function requiredSetting(name: string): string {
    const value = process.env[name];
    if (value === undefined || value.trim() === '') throw new Error(`${name} must be set in .env`);
    return value.trim();
}

function numberSetting(name: string): number {
    const value = requiredSetting(name);
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) throw new Error(`${name} must be a number`);
    return parsed;
}

function positiveNumberSetting(name: string): number {
    const value = numberSetting(name);
    if (value <= 0) throw new Error(`${name} must be greater than zero`);
    return value;
}

function booleanSetting(name: string): boolean {
    const value = requiredSetting(name).toLowerCase();
    if (value === 'true') return true;
    if (value === 'false') return false;
    throw new Error(`${name} must be true or false`);
}

function optionalSetting(name: string, defaultValue: string): string {
    const value = process.env[name];
    if (value === undefined) return defaultValue;
    if (!value.trim()) throw new Error(`${name} must not be empty`);
    return value.trim();
}

function optionalPositiveNumberSetting(name: string, defaultValue: number): number {
    const value = Number(optionalSetting(name, String(defaultValue)));
    if (!Number.isFinite(value) || value <= 0 || value * 1000 > 2_147_483_647) {
        throw new Error(`${name} must be a positive number within the timer limit`);
    }
    return value;
}

const mode = optionalSetting('APP_MODE', 'messages').toLowerCase();
if (mode !== 'messages' && mode !== 'competition' && mode !== 'competition_bombs') {
    throw new Error('APP_MODE must be messages, competition or competition_bombs');
}
export const APP_MODE: 'messages' | 'competition' | 'competition_bombs' = mode;
export const COMPETITION_NAMES = [
    optionalSetting('COMPETITION_NAME_1', 'Lucifer'),
    optionalSetting('COMPETITION_NAME_2', 'Jesus'),
];
export const COMPETITION_MIN_INTERVAL_SECONDS = optionalPositiveNumberSetting('COMPETITION_MIN_INTERVAL_SECONDS', 5);
export const COMPETITION_MAX_INTERVAL_SECONDS = optionalPositiveNumberSetting('COMPETITION_MAX_INTERVAL_SECONDS', 15);
export const COMPETITION_PAUSE_SECONDS = optionalPositiveNumberSetting('COMPETITION_PAUSE_SECONDS', 180);
export const COMPETITION_SIMULATED_MAX_REPETITIONS = optionalPositiveNumberSetting('COMPETITION_SIMULATED_MAX_REPETITIONS', 10);
if (!Number.isInteger(COMPETITION_SIMULATED_MAX_REPETITIONS)) {
    throw new Error('COMPETITION_SIMULATED_MAX_REPETITIONS must be an integer');
}
if (APP_MODE === 'competition' || APP_MODE === 'competition_bombs') {
    if (COMPETITION_NAMES[0].toLowerCase() === COMPETITION_NAMES[1].toLowerCase()) {
        throw new Error('Competition names must be different');
    }
    if (COMPETITION_MIN_INTERVAL_SECONDS > COMPETITION_MAX_INTERVAL_SECONDS) {
        throw new Error('COMPETITION_MIN_INTERVAL_SECONDS must not exceed COMPETITION_MAX_INTERVAL_SECONDS');
    }
}

export const DIAMONDS_PER_MESSAGE = numberSetting('DIAMONDS_PER_MESSAGE');
export const EVENT_API_URL = requiredSetting('EVENT_API_URL');
const databasePath = requiredSetting('SQLITE_DATABASE_PATH');
export const SQLITE_DATABASE_PATH = databasePath === ':memory:' ? databasePath :
    resolve(fileURLToPath(new URL('../gift-detector/', import.meta.url)), databasePath);
export const COMMENT_DURATION_SECONDS = numberSetting('COMMENT_DURATION_SECONDS');
// Duration for real messages sent with a donation credit; free chats use COMMENT_DURATION_SECONDS.
export const DONATION_MESSAGE_DURATION_SECONDS = positiveNumberSetting('DONATION_MESSAGE_DURATION_SECONDS');
export const SIMULATED_MESSAGE_INTERVAL_SECONDS = positiveNumberSetting('SIMULATED_MESSAGE_INTERVAL_SECONDS');
export const MAX_PENDING_MESSAGES = positiveNumberSetting('MAX_PENDING_MESSAGES');
export const MAX_VISIBLE_MESSAGES = positiveNumberSetting('MAX_VISIBLE_MESSAGES');
export const FREE_MESSAGES_ENABLED = booleanSetting('FREE_MESSAGES_ENABLED');
export const ADMIN_REMINDER_INTERVAL_MINUTES = positiveNumberSetting('ADMIN_REMINDER_INTERVAL_MINUTES');
export const ADMIN_REMINDER_DURATION_SECONDS = positiveNumberSetting('ADMIN_REMINDER_DURATION_SECONDS');
export const ADMIN_REMINDER_MESSAGE = requiredSetting('ADMIN_REMINDER_MESSAGE');
export const SIMULATED_MESSAGES = Array.from({ length: 1000 }, (_, index) =>
    process.env[`mensaje_${index + 1}`]?.trim(),
).filter((message): message is string => Boolean(message));
export const SIMULATED_SENDERS = Array.from({ length: 1000 }, (_, index) =>
    process.env[`remitente_${index + 1}`]?.trim(),
).filter((sender): sender is string => Boolean(sender));
export const EULER_API_KEY = process.env.API_KEY || undefined;
export const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || undefined;
export const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || undefined;
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

