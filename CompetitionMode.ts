import { SimulatedChatScheduler } from './SimulatedChatScheduler';
import { CompetitionVoteStore } from './CompetitionVoteStore';

export class CompetitionMode {
    private readonly normalizedNames: string[];

    constructor(
        private readonly scheduler: SimulatedChatScheduler,
        names: string[],
        private readonly pauseSeconds: number,
        private readonly voteStore: CompetitionVoteStore,
    ) {
        this.normalizedNames = names.map(name => name.toLowerCase());
    }

    handleChat(sender: string, text: string, durationSeconds: number, userKey?: string, eventId?: string): Promise<void> | undefined {
        const normalizedText = text.toLowerCase();
        if (!this.normalizedNames.some(name => normalizedText.includes(name))) return undefined;

        const vote = this.voteStore.claimVote(userKey, eventId);
        if (!vote) {
            console.info(`[competencia] comentario duplicado ignorado: ${eventId}`);
            return undefined;
        }
        this.scheduler.pauseForRealEvent(this.pauseSeconds);
        console.info(`[competencia] voto de ${sender}; repeticiones=${vote.repetitions}; simulacion pausada ${this.pauseSeconds}s`);
        return this.scheduler.sendRealMessage(sender, text, durationSeconds, vote.repetitions).then(() => {
            this.voteStore.finishVote(vote.claimId);
        }, error => {
            this.voteStore.releaseVote(vote.claimId, eventId);
            throw error;
        });
    }

    handleGift(sender: string | undefined, diamonds: number, userKey?: string, eventId?: string): void {
        this.scheduler.pauseForRealEvent(this.pauseSeconds);
        console.info(`[competencia] regalo real de ${sender ?? 'TikTok'}; simulacion pausada ${this.pauseSeconds}s`);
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
