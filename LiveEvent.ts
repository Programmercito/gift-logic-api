export type LiveEvent =
    | { type: 'chat'; deliveryId: string; eventId?: string; sender: string; userKey?: string; text: string }
    | { type: 'gift'; deliveryId: string; eventId?: string; sender?: string; userKey?: string; gift?: string; count: number; diamonds: number };

export function isLiveEvent(value: unknown): value is LiveEvent {
    if (!value || typeof value !== 'object') return false;
    const event = value as Record<string, unknown>;
    const optionalString = (item: unknown) => item === undefined || (typeof item === 'string' && item.length > 0 && item.length <= 512);
    if (typeof event.deliveryId !== 'string' || !event.deliveryId || event.deliveryId.length > 128 ||
        !optionalString(event.eventId) || !optionalString(event.userKey)) return false;
    if (event.type === 'chat') {
        return typeof event.sender === 'string' && event.sender.length > 0 && event.sender.length <= 512 &&
            typeof event.text === 'string' && event.text.length > 0 && event.text.length <= 4096;
    }
    return event.type === 'gift' && optionalString(event.sender) && optionalString(event.gift) &&
        Number.isSafeInteger(event.count) && Number(event.count) > 0 &&
        typeof event.diamonds === 'number' && Number.isFinite(event.diamonds) && event.diamonds >= 0;
}
