import { CompetitionMode } from './CompetitionMode';
import { CompetitionVoteStore } from './CompetitionVoteStore';
import { DiamondMessageForwarder } from './DiamondMessageForwarder';
import { EventApiClient, GIFT_DURATION_SECONDS } from './EventApiClient';
import { PeriodicTextReminder } from './PeriodicTextReminder';
import { SimulatedChatScheduler } from './SimulatedChatScheduler';
import { TelegramApiClient } from './TelegramApiClient';
import type { LiveEvent } from './LiveEvent';
import {
    ADMIN_REMINDER_DURATION_SECONDS, ADMIN_REMINDER_INTERVAL_MINUTES, ADMIN_REMINDER_MESSAGE,
    APP_MODE, COMMENT_DURATION_SECONDS, COMPETITION_MAX_INTERVAL_SECONDS, COMPETITION_MIN_INTERVAL_SECONDS, COMPETITION_SIMULATED_MAX_REPETITIONS,
    COMPETITION_PAUSE_SECONDS, DIAMONDS_PER_MESSAGE, DONATION_MESSAGE_DURATION_SECONDS,
    FREE_MESSAGES_ENABLED, MAX_PENDING_MESSAGES, MAX_VISIBLE_MESSAGES, SIMULATED_MESSAGE_INTERVAL_SECONDS,
    SIMULATED_MESSAGES, SIMULATED_SENDERS, SQLITE_DATABASE_PATH, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID,
} from './config';

const ANSI_CYAN = '\u001b[36m';
const ANSI_RESET = '\u001b[0m';

export class LogicService {
    private readonly api = new EventApiClient();
    private readonly telegram = new TelegramApiClient(TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID);
    private readonly competition = APP_MODE === 'competition' || APP_MODE === 'competition_bombs';
    private readonly bombCompetition = APP_MODE === 'competition_bombs';
    private readonly messages = APP_MODE === 'messages';
    private readonly scheduler = new SimulatedChatScheduler(
        (sender, text, duration, repetitions, simulated) => this.competition
            ? this.api.sendCompetitionText(sender, text, repetitions ?? 1, simulated)
            : this.api.sendText(sender, text, duration),
        this.competition ? ['A', 'B'] : SIMULATED_MESSAGES,
        SIMULATED_SENDERS, COMMENT_DURATION_SECONDS,
        (this.competition ? COMPETITION_MIN_INTERVAL_SECONDS : SIMULATED_MESSAGE_INTERVAL_SECONDS) * 1000,
        Math.random, undefined, MAX_PENDING_MESSAGES, MAX_VISIBLE_MESSAGES,
        this.competition || FREE_MESSAGES_ENABLED,
        this.competition ? {
            maxIntervalMs: COMPETITION_MAX_INTERVAL_SECONDS * 1000,
            allowRepeatedMessages: true,
            randomSender: true,
            maxRepetitions: COMPETITION_SIMULATED_MAX_REPETITIONS,
        } : undefined,
        !this.competition,
    );
    private readonly voteStore = this.competition ? new CompetitionVoteStore(SQLITE_DATABASE_PATH) : undefined;
    private readonly competitionMode = this.voteStore
        ? new CompetitionMode(this.scheduler, COMPETITION_PAUSE_SECONDS, this.voteStore)
        : undefined;
    private readonly forwarder = this.messages ? new DiamondMessageForwarder(
        DIAMONDS_PER_MESSAGE,
        (sender, text, duration) => this.scheduler.sendRealMessage(sender, text, duration),
        SQLITE_DATABASE_PATH, FREE_MESSAGES_ENABLED, COMMENT_DURATION_SECONDS, DONATION_MESSAGE_DURATION_SECONDS,
    ) : undefined;
    private readonly reminder = new PeriodicTextReminder(
        (sender, text, duration) => this.scheduler.enqueueMessage(sender, text, duration),
        ADMIN_REMINDER_MESSAGE, ADMIN_REMINDER_INTERVAL_MINUTES, ADMIN_REMINDER_DURATION_SECONDS,
    );

    start(): void {
        console.info(`[modo] ${APP_MODE.toUpperCase()}`);
        if (!this.telegram.isConfigured()) console.warn('Telegram gift notifications are disabled.');
        if (this.messages) this.reminder.start();
        this.scheduler.start();
    }

    stop(): void {
        this.scheduler.stop();
        this.reminder.stop();
        this.forwarder?.close();
        this.voteStore?.close();
    }

    status(userKey?: string): object {
        return {
            mode: APP_MODE,
            credits: this.forwarder?.getCreditStatusCounts(),
            pendingDiamonds: this.forwarder?.getPendingDiamonds(),
            competition: this.voteStore?.getStatus(userKey),
        };
    }

    async handle(event: LiveEvent, inboxId?: string): Promise<void> {
        // The internal inbox id identifies the event; the id sent by the client is not trusted or required.
        const eventId = inboxId ?? event.eventId ?? event.deliveryId;
        if (event.type === 'follow') {
            if (!this.bombCompetition) return;
            try {
                await this.api.sendFollow(event.sender);
            } catch (error) {
                console.error('Failed to send follow alert to the event API:', error);
            }
            return;
        }
        if (event.type === 'chat') {
            console.info(
                `${ANSI_CYAN}[CHAT REAL ENTRÓ A LOGIC]${ANSI_RESET} ` +
                `sender=${JSON.stringify(event.sender)} text=${JSON.stringify(event.text.slice(0, 120))}`,
            );
            if (this.competitionMode) {
                await this.competitionMode.handleChat(event.sender, event.text, COMMENT_DURATION_SECONDS, event.userKey, eventId);
            } else {
                await this.forwarder!.handleChat(event.sender, event.text, eventId);
            }
            return;
        }

        if (this.competitionMode) this.competitionMode.handleGift(event.sender, event.diamonds, event.userKey, eventId);
        else if (this.messages) this.forwarder!.addDiamonds(event.diamonds, eventId);

        if (event.gift) {
            const resume = this.messages ? this.scheduler.pauseForRealEvent(GIFT_DURATION_SECONDS) : undefined;
            try {
                await this.api.sendGift(event.sender, event.gift, event.count, this.competition ? event.diamonds : undefined);
            } catch (error) {
                resume?.();
                console.error('Failed to send gift animation to the event API:', error);
            }
        }
        try {
            await this.telegram.sendGiftNotification(event.sender, event.gift ?? 'Regalo desconocido', event.count, event.diamonds);
        } catch (error) {
            console.error('Failed to send gift details to Telegram:', error);
        }
    }
}
