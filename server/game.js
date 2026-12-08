import { randomInt } from 'node:crypto';

const SUITS = ['♥', '♦', '♠', '♣'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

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

function isCompleteTrio(cards) {
    const naturalCards = cards.filter(card => !card.isJoker);
    return cards.length === 3
        && cards.length - naturalCards.length <= 1
        && naturalCards.length >= 2
        && naturalCards.every(card => card.rank === naturalCards[0].rank);
}

function isValidTrioAddition(cards, card) {
    if (card.isJoker && cards.some(existingCard => existingCard.isJoker)) {
        return 'Un trío no puede tener dos comodines.';
    }

    const naturalRank = cards.find(existingCard => !existingCard.isJoker)?.rank;
    if (!card.isJoker && naturalRank && card.rank !== naturalRank) {
        return 'Un trío debe tener cartas del mismo número.';
    }
    return null;
}

export function startGame(room) {
    if (room.status !== 'waiting') return { error: 'La sala ya comenzó.' };
    if (room.players.length !== room.maxPlayers || room.players.some(player => !player.connected)) {
        return { error: 'Deben estar conectados todos los jugadores para comenzar.' };
    }

    const deck = createDeck();
    for (const player of room.players) {
        player.hand = deck.splice(0, 12);
        player.trios = [[], []];
        player.isDown = false;
        player.canAddToMelds = false;
    }

    room.deck = deck;
    room.discardPile = [];
    room.tableTrios = [];
    room.currentPlayerIndex = 0;
    room.awaitingDiscard = false;
    room.winnerId = null;
    room.status = 'playing';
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
        room.winnerId = player.id;
        room.status = 'finished';
        return { ok: true };
    }

    if (player.isDown) player.canAddToMelds = true;
    room.currentPlayerIndex = (room.currentPlayerIndex + 1) % room.players.length;
    return { ok: true };
}

export function moveCardToTrio(room, playerId, cardId, trioIndex) {
    const { player, error } = getActivePlayer(room, playerId);
    if (error) return { error };
    if (player.isDown) return { error: 'Ya te bajaste; agrega cartas a los tríos públicos.' };
    if (!Number.isInteger(trioIndex) || trioIndex < 0 || trioIndex >= player.trios.length) {
        return { error: 'La casilla de trío no es válida.' };
    }

    const cardIndex = player.hand.findIndex(card => card.id === cardId);
    if (cardIndex === -1) return { error: 'Esa carta no está en tu mano.' };

    const trio = player.trios[trioIndex];
    if (trio.length >= 3) return { error: 'Esta casilla ya tiene tres cartas.' };

    const cardError = isValidTrioAddition(trio, player.hand[cardIndex]);
    if (cardError) return { error: cardError };

    const [card] = player.hand.splice(cardIndex, 1);
    trio.push(card);
    return { ok: true };
}

export function layDownTrios(room, playerId) {
    const { player, error } = getActivePlayer(room, playerId);
    if (error) return { error };
    if (!room.awaitingDiscard) return { error: 'Roba una carta antes de bajarte.' };
    if (player.isDown) return { error: 'Ya te bajaste.' };
    if (!player.trios.every(isCompleteTrio)) {
        return { error: 'Completa dos tríos válidos de tres cartas para bajarte.' };
    }

    const newTrios = player.trios.map((cards, index) => ({
        id: `${player.id}-trio-${room.tableTrios.length + index}`,
        ownerId: player.id,
        rank: cards.find(card => !card.isJoker).rank,
        cards: [...cards],
    }));

    room.tableTrios.push(...newTrios);
    player.trios = [[], []];
    player.isDown = true;
    player.canAddToMelds = false;
    return { ok: true };
}

export function addCardToTableTrio(room, playerId, cardId, trioId) {
    const { player, error } = getActivePlayer(room, playerId);
    if (error) return { error };
    if (!room.awaitingDiscard) return { error: 'Roba una carta antes de agregar a un trío.' };
    if (!player.isDown || !player.canAddToMelds) {
        return { error: 'Primero debes bajarte; podrás agregar cartas desde tu próximo turno.' };
    }

    const cardIndex = player.hand.findIndex(card => card.id === cardId);
    if (cardIndex === -1) return { error: 'Esa carta no está en tu mano.' };

    const trio = room.tableTrios.find(candidate => candidate.id === trioId);
    if (!trio) return { error: 'Ese trío no existe.' };

    const card = player.hand[cardIndex];
    if (card.isJoker && trio.cards.some(trioCard => trioCard.isJoker)) {
        return { error: 'Un trío no puede tener dos comodines.' };
    }
    if (!card.isJoker && card.rank !== trio.rank) {
        return { error: `Solo puedes agregar un ${trio.rank} a este trío.` };
    }

    player.hand.splice(cardIndex, 1);
    trio.cards.push(card);
    if (player.hand.length === 0) {
        room.winnerId = player.id;
        room.status = 'finished';
        room.awaitingDiscard = false;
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
    return {
        code: room.code,
        status: room.status,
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
        tableTrios: room.tableTrios.map(trio => ({
            id: trio.id,
            ownerId: trio.ownerId,
            rank: trio.rank,
            cards: [...trio.cards],
        })),
        currentPlayerId: room.status === 'playing' ? currentPlayer?.id ?? null : null,
        awaitingDiscard: room.awaitingDiscard,
        winnerId: room.winnerId,
    };
}

export function getPrivatePlayerState(player) {
    return {
        hand: [...player.hand],
        trios: player.trios.map(trio => [...trio]),
        isDown: player.isDown,
        canAddToMelds: player.canAddToMelds,
    };
}
