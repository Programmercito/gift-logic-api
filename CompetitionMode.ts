import { SimulatedChatScheduler } from './SimulatedChatScheduler';
import { CompetitionVoteStore } from './CompetitionVoteStore';

const normalize = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const VOTES_PER_DIAMOND = 3;

export class CompetitionMode {
    private readonly normalizedNames: string[];

    constructor(
        private readonly scheduler: SimulatedChatScheduler,
        names: string[],
        private readonly pauseSeconds: number,
        private readonly voteStore: CompetitionVoteStore,
    ) {
        this.normalizedNames = names.map(normalize);
    }

    handleChat(sender: string, text: string, durationSeconds: number, userKey?: string, eventId?: string): Promise<void> | undefined {
        const normalizedText = normalize(text);
        const voteText = normalizedText.replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, '').trim();
        const isVote = this.normalizedNames.some(name =>
            voteText === name || voteText === `voto ${name}` ||
            voteText === `voto por ${name}` || voteText === `voto para ${name}`,
        );
        if (!isVote) {
            console.info(`[competencia] comentario de ${sender} ignorado (no es un voto válido): ${JSON.stringify(text.slice(0, 80))}`);
            return undefined;
        }

        const vote = this.voteStore.claimVote(userKey, eventId);
        if (!vote) {
            console.info(`[competencia] comentario duplicado ignorado: ${eventId}`);
            return undefined;
        }
        const repetitions = vote.diamonds > 0
            ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(vote.diamonds * VOTES_PER_DIAMOND))
            : 1;
        this.scheduler.pauseForRealEvent(this.pauseSeconds);
        console.info(`[competencia] voto de ${sender}; diamantes=${vote.diamonds}; repeticiones=${repetitions}; simulacion pausada ${this.pauseSeconds}s`);
        return this.scheduler.sendRealMessage(sender, normalizedText, durationSeconds, repetitions).then(() => {
            this.voteStore.finishVote(vote.claimId);
        }, error => {
            this.voteStore.releaseVote(vote.claimId, eventId);
            throw error;
        });
    }

    handleGift(sender: string | undefined, diamonds: number, userKey?: string, eventId?: string): void {
        console.info(`[competencia] regalo real de ${sender ?? 'TikTok'}`);
        if (diamonds <= 0) return;
        if (!userKey) {
            console.warn(`[competencia] regalo sin identidad: no se pueden asignar ${diamonds} diamantes`);
            return;
        }
        if (this.voteStore.addGift(userKey, diamonds, eventId)) {
            console.info(`[competencia] ${diamonds} diamantes guardados para el siguiente voto de ${sender ?? userKey}`);
        } else {
            console.info(`[competencia] regalo duplicado ignorado: ${eventId}`);
        }
    }
}
