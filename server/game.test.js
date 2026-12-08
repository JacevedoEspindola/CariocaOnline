import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmptyMelds, STAGES } from '../shared/gameStages.js';
import { getScaleArrangement } from '../shared/melds.js';
import {
    addCardToTableMeld,
    createDeck,
    discardCard,
    drawCard,
    getPrivatePlayerState,
    getPublicRoomState,
    layDownMelds,
    moveCardToMeld,
    startGame,
    startNextStage,
} from './game.js';

function makeRoom(playerCount = 2) {
    const players = Array.from({ length: playerCount }, (_, index) => ({
        id: `player-${index + 1}`,
        token: `private-token-${index + 1}`,
        name: `Player ${index + 1}`,
        connected: true,
        socketId: `socket-${index + 1}`,
        hand: [],
        melds: [],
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
        stageIndex: 0,
        tableMelds: [],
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

function prepareRoomAtStage(stageIndex, cards) {
    const room = makeRoom();
    assert.equal(startGame(room).ok, true);

    while (room.stageIndex < stageIndex) {
        room.status = 'round-finished';
        room.winnerId = room.players[0].id;
        assert.equal(startNextStage(room).ok, true);
    }

    const player = room.players[room.currentPlayerIndex];
    const usedIds = new Set(cards.map(card => card.id));
    for (const candidate of room.players) {
        candidate.hand = candidate.hand.filter(card => !usedIds.has(card.id));
    }
    room.deck = room.deck.filter(card => !usedIds.has(card.id));
    player.melds = createEmptyMelds(stageIndex);
    player.hand = [...cards, ...room.deck.splice(0, 12 - cards.length)];
    return { room, player };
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

test('defines the seven requested shared stages and deals their required melds', () => {
    assert.deepEqual(STAGES.map(stage => stage.label), [
        '2 tríos',
        '1 trío y 1 escala',
        '3 tríos',
        '2 tríos y 1 escala',
        '1 trío y 2 escalas',
        '3 escalas',
        '4 tríos',
    ]);

    const room = makeRoom();
    assert.equal(startGame(room).ok, true);
    for (let stageIndex = 0; stageIndex < STAGES.length; stageIndex += 1) {
        if (stageIndex > 0) {
            room.status = 'round-finished';
            room.winnerId = room.players[0].id;
            assert.equal(startNextStage(room).ok, true);
        }
        assert.equal(room.stageIndex, stageIndex);
        assert.deepEqual(room.players[0].melds.map(meld => meld.type), STAGES[stageIndex].melds);
        assert.equal(room.players.every(player => player.hand.length === 12), true);
    }

    const finalPlayer = room.players[room.currentPlayerIndex];
    finalPlayer.hand = [room.deck.pop()];
    room.awaitingDiscard = true;
    assert.equal(discardCard(room, finalPlayer.id, finalPlayer.hand[0].id).ok, true);
    assert.equal(room.status, 'finished');
    assert.equal(room.winnerId, finalPlayer.id);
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

test('allows one joker per trio and publicly exposes the stage combinations when a player goes down', () => {
    const deck = createDeck();
    const jokerCards = deck.filter(card => card.isJoker);
    const fiveCards = deck.filter(card => card.rank === '5');
    const sevenCards = deck.filter(card => card.rank === '7');
    const cards = [jokerCards[0], fiveCards[0], jokerCards[1], fiveCards[1], ...sevenCards.slice(0, 3)];
    const room = prepareRoomWithCards(cards);
    const player = room.players[0];

    assert.equal(moveCardToMeld(room, player.id, jokerCards[0].id, 0).ok, true);
    assert.match(moveCardToMeld(room, player.id, jokerCards[1].id, 0).error, /dos comodines/i);
    assert.equal(moveCardToMeld(room, player.id, fiveCards[0].id, 0).ok, true);
    assert.equal(moveCardToMeld(room, player.id, fiveCards[1].id, 0).ok, true);
    for (const card of sevenCards.slice(0, 3)) {
        assert.equal(moveCardToMeld(room, player.id, card.id, 1).ok, true);
    }

    room.awaitingDiscard = true;
    assert.equal(layDownMelds(room, player.id).ok, true);
    assert.deepEqual(room.tableMelds.map(meld => meld.rank).sort(), ['5', '7']);
    assert.equal(room.tableMelds[0].cards.filter(card => card.isJoker).length, 1);
    assert.equal(player.isDown, true);
    assert.equal(player.canAddToMelds, false);
});

test('accepts cyclic scales, permits one scale joker, and lets players extend public scales', () => {
    const deck = createDeck();
    const queens = deck.filter(card => card.rank === 'Q');
    const kings = deck.filter(card => card.rank === 'K');
    const aces = deck.filter(card => card.rank === 'A');
    const twos = deck.filter(card => card.rank === '2');
    const threes = deck.filter(card => card.rank === '3');
    const fives = deck.filter(card => card.rank === '5');
    const sixes = deck.filter(card => card.rank === '6');
    const jokers = deck.filter(card => card.isJoker);
    const cyclicScale = [queens[0], kings[0], aces[0], twos[0]];
    assert.ok(getScaleArrangement(cyclicScale));

    const cards = [
        ...fives.slice(0, 3),
        queens[1],
        kings[1],
        aces[1],
        jokers[0],
        twos[1],
        threes[0],
        sixes[0],
        jokers[1],
    ];
    const { room, player } = prepareRoomAtStage(1, cards);
    const trioCards = fives.slice(0, 3);
    const scaleCards = [queens[1], kings[1], aces[1], jokers[0]];

    for (const card of trioCards) {
        assert.equal(moveCardToMeld(room, player.id, card.id, 0).ok, true);
    }
    for (const card of scaleCards) {
        assert.equal(moveCardToMeld(room, player.id, card.id, 1).ok, true);
    }
    assert.match(moveCardToMeld(room, player.id, jokers[1].id, 1).error, /dos comodines/i);

    room.awaitingDiscard = true;
    assert.equal(layDownMelds(room, player.id).ok, true);
    const publicScale = room.tableMelds.find(meld => meld.type === 'scale');
    assert.ok(publicScale);

    player.canAddToMelds = true;
    assert.match(addCardToTableMeld(room, player.id, jokers[1].id, publicScale.id).error, /dos comodines/i);
    assert.match(addCardToTableMeld(room, player.id, sixes[0].id, publicScale.id).error, /consecutiva/i);
    assert.equal(addCardToTableMeld(room, player.id, twos[1].id, publicScale.id).ok, true);
    assert.equal(addCardToTableMeld(room, player.id, threes[0].id, publicScale.id).ok, true);
    assert.equal(publicScale.cards.length, 6);
    assert.equal(publicScale.cards.filter(card => card.isJoker).length, 1);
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
    room.tableMelds = [{
        id: 'public-trio',
        ownerId: room.players[1].id,
        type: 'trio',
        rank: '5',
        sequenceRanks: null,
        cards: fives.slice(0, 3),
    }];

    assert.equal(addCardToTableMeld(room, player.id, jokers[0].id, 'public-trio').ok, true);
    assert.match(addCardToTableMeld(room, player.id, jokers[1].id, 'public-trio').error, /dos comodines/i);
    assert.equal(room.tableMelds[0].cards.filter(card => card.isJoker).length, 1);

    player.hand = [fives[3]];
    assert.equal(addCardToTableMeld(room, player.id, fives[3].id, 'public-trio').ok, true);
    assert.equal(room.status, 'round-finished');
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
