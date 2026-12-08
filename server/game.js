import { randomInt } from 'node:crypto';
import { createEmptyMelds, STAGES } from '../shared/gameStages.js';
import { getScaleArrangement, getStagedMeldError, isCompleteMeld, RANKS } from '../shared/melds.js';

const SUITS = ['♥', '♦', '♠', '♣'];

export function createDeck() {
    const deck = [];

    for (let deckNumber = 0; deckNumber < 2; deckNumber += 1) {
        for (const suit of SUITS) {
            for (const rank of RANKS) {
                deck.push({ id: `${deckNumber}-${rank}-${suit}`, rank, suit, isJoker: false });
            }
        }
        for (let jokerNumber = 1; jokerNumber <= 2; jokerNumber += 1) {
            deck.push({
                id: `${deckNumber}-joker-${jokerNumber}`,
                rank: 'Joker',
                suit: '★',
                isJoker: true,
            });
        }
    }

    return shuffle(deck);
}

function shuffle(cards) {
    const shuffled = [...cards];
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
        const swapIndex = randomInt(index + 1);
        [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
    }
    return shuffled;
}

function getActivePlayer(room, playerId) {
    if (room.status !== 'playing') return { error: 'La partida no está en curso.' };
    if (room.winnerId) return { error: 'La partida ya terminó.' };

    const player = room.players.find(candidate => candidate.id === playerId);
    if (!player) return { error: 'No perteneces a esta sala.' };
    if (room.players[room.currentPlayerIndex]?.id !== playerId) {
        return { error: 'Espera tu turno para realizar esta acción.' };
    }
    return { player };
}

function dealStage(room) {
    const deck = createDeck();
    for (const player of room.players) {
        player.hand = deck.splice(0, 12);
        player.melds = createEmptyMelds(room.stageIndex);
        player.isDown = false;
        player.canAddToMelds = false;
    }

    room.deck = deck;
    room.discardPile = [];
    room.tableMelds = [];
    room.currentPlayerIndex = room.stageIndex % room.players.length;
    room.awaitingDiscard = false;
    room.winnerId = null;
    room.status = 'playing';
}

function finishRound(room, player) {
    room.winnerId = player.id;
    room.awaitingDiscard = false;
    room.status = room.stageIndex === STAGES.length - 1 ? 'finished' : 'round-finished';
}

export function startGame(room) {
    if (room.status !== 'waiting') return { error: 'La sala ya comenzó.' };
    if (room.players.length !== room.maxPlayers || room.players.some(player => !player.connected)) {
        return { error: 'Deben estar conectados todos los jugadores para comenzar.' };
    }

    room.stageIndex = 0;
    dealStage(room);
    return { ok: true };
}

export function startNextStage(room) {
    if (room.status !== 'round-finished') return { error: 'La ronda actual aún no ha terminado.' };
    if (room.stageIndex >= STAGES.length - 1) return { error: 'Ya se completaron todas las etapas.' };
    if (room.players.length !== room.maxPlayers || room.players.some(player => !player.connected)) {
        return { error: 'Todos los jugadores deben estar conectados para iniciar la siguiente etapa.' };
    }

    room.stageIndex += 1;
    dealStage(room);
    return { ok: true };
}

export function drawCard(room, playerId) {
    const { player, error } = getActivePlayer(room, playerId);
    if (error) return { error };
    if (room.awaitingDiscard) return { error: 'Debes descartar una carta antes de volver a robar.' };

    if (room.deck.length === 0 && room.discardPile.length > 1) {
        room.deck = shuffle(room.discardPile.slice(0, -1));
        room.discardPile = [room.discardPile[room.discardPile.length - 1]];
    }
    if (room.deck.length === 0) return { error: 'No quedan cartas para robar.' };

    player.hand.push(room.deck.pop());
    room.awaitingDiscard = true;
    return { ok: true };
}

export function discardCard(room, playerId, cardId) {
    const { player, error } = getActivePlayer(room, playerId);
    if (error) return { error };
    if (!room.awaitingDiscard) return { error: 'Debes robar una carta antes de descartar.' };

    const cardIndex = player.hand.findIndex(card => card.id === cardId);
    if (cardIndex === -1) return { error: 'Esa carta no está en tu mano.' };

    const [discardedCard] = player.hand.splice(cardIndex, 1);
    room.discardPile.push(discardedCard);
    room.awaitingDiscard = false;

    if (player.hand.length === 0) {
        finishRound(room, player);
        return { ok: true };
    }

    if (player.isDown) player.canAddToMelds = true;
    room.currentPlayerIndex = (room.currentPlayerIndex + 1) % room.players.length;
    return { ok: true };
}

export function moveCardToMeld(room, playerId, cardId, meldIndex) {
    const { player, error } = getActivePlayer(room, playerId);
    if (error) return { error };
    if (player.isDown) return { error: 'Ya te bajaste; agrega cartas a las combinaciones públicas.' };
    if (!Number.isInteger(meldIndex) || meldIndex < 0 || meldIndex >= player.melds.length) {
        return { error: 'La casilla de combinación no es válida.' };
    }

    const cardIndex = player.hand.findIndex(card => card.id === cardId);
    if (cardIndex === -1) return { error: 'Esa carta no está en tu mano.' };

    const meld = player.melds[meldIndex];
    const cardError = getStagedMeldError(meld.type, meld.cards, player.hand[cardIndex]);
    if (cardError) return { error: cardError };

    const [card] = player.hand.splice(cardIndex, 1);
    meld.cards.push(card);
    return { ok: true };
}

export function layDownMelds(room, playerId) {
    const { player, error } = getActivePlayer(room, playerId);
    if (error) return { error };
    if (!room.awaitingDiscard) return { error: 'Roba una carta antes de bajarte.' };
    if (player.isDown) return { error: 'Ya te bajaste.' };
    const stage = STAGES[room.stageIndex];
    if (player.melds.length !== stage.melds.length
        || !player.melds.every((meld, index) => (
            meld.type === stage.melds[index] && isCompleteMeld(meld)
        ))) {
        return { error: `Completa las combinaciones de la etapa: ${stage.label}.` };
    }

    const newMelds = player.melds.map((meld, index) => {
        const arrangement = meld.type === 'scale' ? getScaleArrangement(meld.cards) : null;
        const cards = arrangement?.cards ?? [...meld.cards];
        return {
            id: `${player.id}-meld-${room.tableMelds.length + index}`,
            ownerId: player.id,
            type: meld.type,
            rank: meld.type === 'trio' ? cards.find(card => !card.isJoker).rank : null,
            sequenceRanks: arrangement?.sequenceRanks ?? null,
            cards,
        };
    });

    room.tableMelds.push(...newMelds);
    player.melds = createEmptyMelds(room.stageIndex);
    player.isDown = true;
    player.canAddToMelds = false;
    return { ok: true };
}

function addCardToTrio(meld, card) {
    if (card.isJoker && meld.cards.some(existingCard => existingCard.isJoker)) {
        return 'Un trío no puede tener dos comodines.';
    }

    const naturalRank = meld.cards.find(existingCard => !existingCard.isJoker)?.rank;
    if (!card.isJoker && naturalRank && card.rank !== naturalRank) {
        return `Solo puedes agregar un ${naturalRank} a este trío.`;
    }

    meld.cards.push(card);
    return null;
}

function addCardToScale(meld, card) {
    if (card.isJoker && meld.cards.some(existingCard => existingCard.isJoker)) {
        return 'Una escala no puede tener dos comodines.';
    }

    const arrangement = getScaleArrangement([...meld.cards, card]);
    if (!arrangement) {
        return `Solo puedes extender la escala con una carta consecutiva (${RANKS.join(', ')}).`;
    }

    meld.cards = arrangement.cards;
    meld.sequenceRanks = arrangement.sequenceRanks;
    return null;
}

export function addCardToTableMeld(room, playerId, cardId, meldId) {
    const { player, error } = getActivePlayer(room, playerId);
    if (error) return { error };
    if (!room.awaitingDiscard) return { error: 'Roba una carta antes de agregar a una combinación.' };
    if (!player.isDown || !player.canAddToMelds) {
        return { error: 'Primero debes bajarte; podrás agregar cartas desde tu próximo turno.' };
    }

    const cardIndex = player.hand.findIndex(card => card.id === cardId);
    if (cardIndex === -1) return { error: 'Esa carta no está en tu mano.' };

    const meld = room.tableMelds.find(candidate => candidate.id === meldId);
    if (!meld) return { error: 'Esa combinación no existe.' };

    const card = player.hand[cardIndex];
    const cardError = meld.type === 'trio'
        ? addCardToTrio(meld, card)
        : meld.type === 'scale'
            ? addCardToScale(meld, card)
            : 'Esa combinación no es válida.';
    if (cardError) return { error: cardError };

    player.hand.splice(cardIndex, 1);
    if (player.hand.length === 0) {
        finishRound(room, player);
    }
    return { ok: true };
}

export function reorderHand(room, playerId, cardIds) {
    const player = room.players.find(candidate => candidate.id === playerId);
    if (!player) return { error: 'No perteneces a esta sala.' };
    if (room.status !== 'playing') return { error: 'La partida no está en curso.' };
    if (!Array.isArray(cardIds) || cardIds.length !== player.hand.length) {
        return { error: 'El orden de cartas enviado no es válido.' };
    }

    const cardsById = new Map(player.hand.map(card => [card.id, card]));
    if (new Set(cardIds).size !== cardIds.length || cardIds.some(id => !cardsById.has(id))) {
        return { error: 'El orden de cartas enviado no es válido.' };
    }

    player.hand = cardIds.map(id => cardsById.get(id));
    return { ok: true };
}

export function getPublicRoomState(room) {
    const currentPlayer = room.players[room.currentPlayerIndex];
    const stage = STAGES[room.stageIndex];
    return {
        code: room.code,
        status: room.status,
        stage: {
            index: room.stageIndex,
            number: room.stageIndex + 1,
            total: STAGES.length,
            label: stage.label,
            melds: [...stage.melds],
        },
        maxPlayers: room.maxPlayers,
        hostPlayerId: room.hostPlayerId,
        players: room.players.map(player => ({
            id: player.id,
            name: player.name,
            connected: player.connected,
            handCount: player.hand.length,
            isDown: player.isDown,
        })),
        deckCount: room.deck.length,
        discardCount: room.discardPile.length,
        topDiscard: room.discardPile[room.discardPile.length - 1] ?? null,
        tableMelds: room.tableMelds.map(meld => ({
            id: meld.id,
            ownerId: meld.ownerId,
            type: meld.type,
            rank: meld.rank,
            sequenceRanks: meld.sequenceRanks ? [...meld.sequenceRanks] : null,
            cards: [...meld.cards],
        })),
        currentPlayerId: room.status === 'playing' ? currentPlayer?.id ?? null : null,
        awaitingDiscard: room.awaitingDiscard,
        winnerId: room.winnerId,
    };
}

export function getPrivatePlayerState(player) {
    return {
        hand: [...player.hand],
        melds: player.melds.map(meld => ({ type: meld.type, cards: [...meld.cards] })),
        isDown: player.isDown,
        canAddToMelds: player.canAddToMelds,
    };
}
