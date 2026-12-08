import assert from 'node:assert/strict';
import test from 'node:test';
import {
    addCardToTableTrio,
    createDeck,
    discardCard,
    drawCard,
    getPrivatePlayerState,
    getPublicRoomState,
    layDownTrios,
    moveCardToTrio,
    startGame,
} from './game.js';

function makeRoom(playerCount = 2) {
    const players = Array.from({ length: playerCount }, (_, index) => ({
        id: `player-${index + 1}`,
        token: `private-token-${index + 1}`,
        name: `Player ${index + 1}`,
        connected: true,
        socketId: `socket-${index + 1}`,
        hand: [],
        trios: [[], []],
        isDown: false,
        canAddToMelds: false,
    }));

    return {
        code: 'ABC123',
        status: 'waiting',
        maxPlayers: playerCount,
        hostPlayerId: players[0].id,
        players,
        deck: [],
        discardPile: [],
        tableTrios: [],
        currentPlayerIndex: 0,
        awaitingDiscard: false,
        winnerId: null,
    };
}

function prepareRoomWithCards(cards, reservedCards = []) {
    const room = makeRoom();
    assert.equal(startGame(room).ok, true);

    const usedIds = new Set([...cards, ...reservedCards].map(card => card.id));
    const remainingCards = createDeck().filter(card => !usedIds.has(card.id));
    room.players[0].hand = [...cards, ...remainingCards.slice(0, 12 - cards.length)];
    room.players[1].hand = remainingCards.slice(12 - cards.length, 24 - cards.length);
    room.deck = remainingCards.slice(24 - cards.length);
    return room;
}

test('creates two poker decks with 108 unique cards and four jokers', () => {
    const deck = createDeck();
    const normalCards = deck.filter(card => !card.isJoker);

    assert.equal(deck.length, 108);
    assert.equal(new Set(deck.map(card => card.id)).size, 108);
    assert.equal(deck.filter(card => card.isJoker).length, 4);
    assert.equal(normalCards.filter(card => card.rank === 'A' && card.suit === '♠').length, 2);
});

test('deals 12 cards per player and leaves 60 in the stock for four players', () => {
    const room = makeRoom(4);

    assert.equal(startGame(room).ok, true);
    assert.deepEqual(room.players.map(player => player.hand.length), [12, 12, 12, 12]);
    assert.equal(room.deck.length, 60);
});

test('requires a draw and one discard before advancing to the next player', () => {
    const room = makeRoom();
    assert.equal(startGame(room).ok, true);
    const firstPlayer = room.players[0];
    const secondPlayer = room.players[1];

    assert.match(drawCard(room, secondPlayer.id).error, /turno/i);
    assert.equal(drawCard(room, firstPlayer.id).ok, true);
    assert.match(drawCard(room, firstPlayer.id).error, /descartar/i);
    assert.equal(discardCard(room, firstPlayer.id, firstPlayer.hand[0].id).ok, true);
    assert.equal(room.players[room.currentPlayerIndex].id, secondPlayer.id);
    assert.equal(room.awaitingDiscard, false);
});

test('allows one joker in each trio and publicly exposes both trios when a player goes down', () => {
    const deck = createDeck();
    const jokerCards = deck.filter(card => card.isJoker);
    const fiveCards = deck.filter(card => card.rank === '5');
    const sevenCards = deck.filter(card => card.rank === '7');
    const cards = [jokerCards[0], fiveCards[0], jokerCards[1], fiveCards[1], ...sevenCards.slice(0, 3)];
    const room = prepareRoomWithCards(cards);
    const player = room.players[0];

    assert.equal(moveCardToTrio(room, player.id, jokerCards[0].id, 0).ok, true);
    assert.match(moveCardToTrio(room, player.id, jokerCards[1].id, 0).error, /dos comodines/i);
    assert.equal(moveCardToTrio(room, player.id, fiveCards[0].id, 0).ok, true);
    assert.equal(moveCardToTrio(room, player.id, fiveCards[1].id, 0).ok, true);
    for (const card of sevenCards.slice(0, 3)) {
        assert.equal(moveCardToTrio(room, player.id, card.id, 1).ok, true);
    }

    room.awaitingDiscard = true;
    assert.equal(layDownTrios(room, player.id).ok, true);
    assert.deepEqual(room.tableTrios.map(trio => trio.rank).sort(), ['5', '7']);
    assert.equal(room.tableTrios[0].cards.filter(card => card.isJoker).length, 1);
    assert.equal(player.isDown, true);
    assert.equal(player.canAddToMelds, false);
});

test('prevents a second joker in a public trio and declares a winner when the hand empties', () => {
    const deck = createDeck();
    const jokers = deck.filter(card => card.isJoker);
    const fives = deck.filter(card => card.rank === '5');
    const room = prepareRoomWithCards([jokers[0], jokers[1], fives[3]], fives.slice(0, 3));
    const player = room.players[0];
    player.isDown = true;
    player.canAddToMelds = true;
    player.hand = [jokers[0], jokers[1], fives[3]];
    room.awaitingDiscard = true;
    room.tableTrios = [{
        id: 'public-trio',
        ownerId: room.players[1].id,
        rank: '5',
        cards: fives.slice(0, 3),
    }];

    assert.equal(addCardToTableTrio(room, player.id, jokers[0].id, 'public-trio').ok, true);
    assert.match(addCardToTableTrio(room, player.id, jokers[1].id, 'public-trio').error, /dos comodines/i);
    assert.equal(room.tableTrios[0].cards.filter(card => card.isJoker).length, 1);

    player.hand = [fives[3]];
    assert.equal(addCardToTableTrio(room, player.id, fives[3].id, 'public-trio').ok, true);
    assert.equal(room.status, 'finished');
    assert.equal(room.winnerId, player.id);
});

test('keeps hands and session tokens out of public room state', () => {
    const room = makeRoom();
    startGame(room);

    const publicState = getPublicRoomState(room);
    const privateState = getPrivatePlayerState(room.players[0]);

    assert.equal('deck' in publicState, false);
    assert.equal('hand' in publicState.players[0], false);
    assert.equal('token' in publicState.players[0], false);
    assert.equal(privateState.hand.length, 12);
});
