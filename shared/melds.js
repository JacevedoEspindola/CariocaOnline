export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

export function getScaleArrangement(cards) {
    if (cards.length < 4 || cards.length > RANKS.length) return null;

    const jokers = cards.filter(card => card.isJoker);
    if (jokers.length > 1) return null;

    const naturalCards = cards.filter(card => !card.isJoker);
    const cardsByRank = new Map();
    for (const card of naturalCards) {
        const rankIndex = RANKS.indexOf(card.rank);
        if (rankIndex === -1 || cardsByRank.has(rankIndex)) return null;
        cardsByRank.set(rankIndex, card);
    }

    for (let start = 0; start < RANKS.length; start += 1) {
        const sequenceRanks = Array.from(
            { length: cards.length },
            (_, offset) => (start + offset) % RANKS.length,
        );
        if ([...cardsByRank.keys()].some(rank => !sequenceRanks.includes(rank))) continue;

        const missingRanks = sequenceRanks.filter(rank => !cardsByRank.has(rank));
        if (missingRanks.length !== jokers.length) continue;

        return {
            cards: sequenceRanks.map(rank => cardsByRank.get(rank) ?? jokers[0]),
            sequenceRanks,
        };
    }

    return null;
}

function canFitPartialScale(cards) {
    if (cards.length > 4 || cards.filter(card => card.isJoker).length > 1) return false;

    const naturalRanks = cards.filter(card => !card.isJoker).map(card => RANKS.indexOf(card.rank));
    if (naturalRanks.some(rank => rank === -1) || new Set(naturalRanks).size !== naturalRanks.length) {
        return false;
    }

    return Array.from({ length: RANKS.length }, (_, start) => (
        Array.from({ length: 4 }, (_, offset) => (start + offset) % RANKS.length)
    )).some(sequence => naturalRanks.every(rank => sequence.includes(rank)));
}

export function getStagedMeldError(type, cards, card) {
    const nextCards = [...cards, card];
    const jokerCount = nextCards.filter(candidate => candidate.isJoker).length;

    if (type === 'trio') {
        if (jokerCount > 1) return 'Un trío no puede tener dos comodines.';
        if (nextCards.length > 3) return 'Un trío solo puede tener tres cartas.';

        const naturalCards = nextCards.filter(candidate => !candidate.isJoker);
        if (naturalCards.some(candidate => candidate.rank !== naturalCards[0].rank)) {
            return 'Un trío debe tener cartas del mismo número.';
        }
        return null;
    }

    if (type === 'scale') {
        if (jokerCount > 1) return 'Una escala no puede tener dos comodines.';
        if (nextCards.length > 4) return 'Una escala inicial solo puede tener cuatro cartas.';
        if (!canFitPartialScale(nextCards)) {
            return 'Las cartas deben poder formar una escala de cuatro números consecutivos.';
        }
        return null;
    }

    return 'La combinación no es válida.';
}

export function isCompleteMeld(meld) {
    if (meld.type === 'trio') {
        const naturalCards = meld.cards.filter(card => !card.isJoker);
        return meld.cards.length === 3
            && meld.cards.filter(card => card.isJoker).length <= 1
            && naturalCards.length >= 2
            && naturalCards.every(card => card.rank === naturalCards[0].rank);
    }

    return meld.type === 'scale' && getScaleArrangement(meld.cards) !== null;
}
