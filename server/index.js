import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import process from 'node:process';
import { Server } from 'socket.io';
import {
    addCardToTableMeld,
    discardCard,
    drawCard,
    getPrivatePlayerState,
    getPublicRoomState,
    layDownMelds,
    moveCardToMeld,
    reorderHand,
    startGame,
    startNextStage,
} from './game.js';

const port = Number(process.env.PORT ?? 3001);
const allowedOrigins = (process.env.CLIENT_ORIGINS ?? 'http://localhost:5173')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);
const rooms = new Map();
const httpServer = createServer((request, response) => {
    if (request.url === '/health') {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ status: 'ok' }));
        return;
    }

    response.writeHead(404);
    response.end('Not found');
});
const io = new Server(httpServer, {
    cors: {
        origin: allowedOrigins,
        methods: ['GET', 'POST'],
    },
});

function acknowledge(socket, callback, result) {
    if (typeof callback === 'function') {
        callback(result);
    } else if (result.ok === false) {
        socket.emit('server:error', { message: result.error });
    }
}

function createRoomCode() {
    let code = randomBytes(3).toString('hex').toUpperCase();
    while (rooms.has(code)) {
        code = randomBytes(3).toString('hex').toUpperCase();
    }
    return code;
}

function getPlayerName(value) {
    if (typeof value !== 'string') return null;
    const name = value.trim().slice(0, 18);
    return name.length > 0 ? name : null;
}

function createPlayer(name) {
    return {
        id: randomUUID(),
        token: randomBytes(24).toString('hex'),
        name,
        connected: true,
        socketId: null,
        hand: [],
        melds: [],
        isDown: false,
        canAddToMelds: false,
    };
}

function attachSocket(socket, room, player) {
    player.connected = true;
    player.socketId = socket.id;
    socket.data.roomCode = room.code;
    socket.data.playerId = player.id;
    socket.join(room.code);
    if (room.cleanupTimer) {
        clearTimeout(room.cleanupTimer);
        room.cleanupTimer = null;
    }
}

function getSocketContext(socket) {
    const room = rooms.get(socket.data.roomCode);
    const player = room?.players.find(candidate => (
        candidate.id === socket.data.playerId && candidate.socketId === socket.id
    ));
    return room && player ? { room, player } : null;
}

function broadcastRoom(room) {
    io.to(room.code).emit('room:state', getPublicRoomState(room));
    for (const player of room.players) {
        if (player.connected && player.socketId) {
            io.to(player.socketId).emit('game:private', getPrivatePlayerState(player));
        }
    }
}

function actionHandler(socket, callback, action) {
    const context = getSocketContext(socket);
    if (!context) {
        acknowledge(socket, callback, { ok: false, error: 'No estás conectado a una sala.' });
        return;
    }

    const result = action(context.room, context.player.id);
    if (result.error) {
        acknowledge(socket, callback, { ok: false, error: result.error });
        return;
    }

    broadcastRoom(context.room);
    acknowledge(socket, callback, { ok: true });
}

function scheduleRoomCleanup(room) {
    if (!room.players.every(player => !player.connected)) return;
    if (room.cleanupTimer) clearTimeout(room.cleanupTimer);

    room.cleanupTimer = setTimeout(() => {
        if (room.players.every(player => !player.connected)) rooms.delete(room.code);
    }, 30 * 60 * 1000);
    room.cleanupTimer.unref();
}

function clearSocketRoom(socket) {
    delete socket.data.roomCode;
    delete socket.data.playerId;
}

io.on('connection', socket => {
    socket.on('room:create', (payload, callback) => {
        if (getSocketContext(socket)) {
            acknowledge(socket, callback, { ok: false, error: 'Ya estás en una sala.' });
            return;
        }

        const name = getPlayerName(payload?.name);
        const maxPlayers = Number(payload?.playerCount);
        if (!name) {
            acknowledge(socket, callback, { ok: false, error: 'Escribe un nombre para jugar.' });
            return;
        }
        if (!Number.isInteger(maxPlayers) || maxPlayers < 2 || maxPlayers > 4) {
            acknowledge(socket, callback, { ok: false, error: 'La sala debe tener entre 2 y 4 jugadores.' });
            return;
        }

        const room = {
            code: createRoomCode(),
            status: 'waiting',
            maxPlayers,
            hostPlayerId: null,
            players: [],
            deck: [],
            discardPile: [],
            stageIndex: 0,
            tableMelds: [],
            currentPlayerIndex: 0,
            awaitingDiscard: false,
            winnerId: null,
            cleanupTimer: null,
        };
        const player = createPlayer(name);
        room.hostPlayerId = player.id;
        room.players.push(player);
        rooms.set(room.code, room);
        attachSocket(socket, room, player);

        acknowledge(socket, callback, {
            ok: true,
            session: { roomCode: room.code, playerId: player.id, playerToken: player.token },
        });
        broadcastRoom(room);
    });

    socket.on('room:join', (payload, callback) => {
        if (getSocketContext(socket)) {
            acknowledge(socket, callback, { ok: false, error: 'Ya estás en una sala.' });
            return;
        }

        const roomCode = typeof payload?.roomCode === 'string' ? payload.roomCode.trim().toUpperCase() : '';
        const name = getPlayerName(payload?.name);
        const room = rooms.get(roomCode);
        if (!room) {
            acknowledge(socket, callback, { ok: false, error: 'No se encontró una sala con ese código.' });
            return;
        }
        if (!name) {
            acknowledge(socket, callback, { ok: false, error: 'Escribe un nombre para jugar.' });
            return;
        }
        if (room.status !== 'waiting') {
            acknowledge(socket, callback, { ok: false, error: 'La partida ya comenzó.' });
            return;
        }
        if (room.players.length >= room.maxPlayers) {
            acknowledge(socket, callback, { ok: false, error: 'La sala ya está completa.' });
            return;
        }

        const player = createPlayer(name);
        room.players.push(player);
        attachSocket(socket, room, player);
        acknowledge(socket, callback, {
            ok: true,
            session: { roomCode: room.code, playerId: player.id, playerToken: player.token },
        });
        broadcastRoom(room);
    });

    socket.on('room:rejoin', (payload, callback) => {
        if (getSocketContext(socket)) {
            acknowledge(socket, callback, { ok: false, error: 'Ya estás conectado a una sala.' });
            return;
        }

        const roomCode = typeof payload?.roomCode === 'string' ? payload.roomCode.trim().toUpperCase() : '';
        const playerToken = typeof payload?.playerToken === 'string' ? payload.playerToken : '';
        const room = rooms.get(roomCode);
        const player = room?.players.find(candidate => candidate.token === playerToken);
        if (!room || !player) {
            acknowledge(socket, callback, { ok: false, error: 'No se pudo recuperar esa sala. Crea o únete a otra.' });
            return;
        }

        if (player.socketId && player.socketId !== socket.id) {
            const previousSocket = io.sockets.sockets.get(player.socketId);
            if (previousSocket) {
                clearSocketRoom(previousSocket);
                previousSocket.disconnect(true);
            }
        }

        attachSocket(socket, room, player);
        acknowledge(socket, callback, {
            ok: true,
            session: { roomCode: room.code, playerId: player.id, playerToken: player.token },
        });
        broadcastRoom(room);
    });

    socket.on('room:start', (callback) => {
        const context = getSocketContext(socket);
        if (!context) {
            acknowledge(socket, callback, { ok: false, error: 'No estás conectado a una sala.' });
            return;
        }
        if (context.room.hostPlayerId !== context.player.id) {
            acknowledge(socket, callback, { ok: false, error: 'Solo quien creó la sala puede iniciar la partida.' });
            return;
        }

        const result = startGame(context.room);
        if (result.error) {
            acknowledge(socket, callback, { ok: false, error: result.error });
            return;
        }

        broadcastRoom(context.room);
        acknowledge(socket, callback, { ok: true });
    });

    socket.on('room:leave', (callback) => {
        const context = getSocketContext(socket);
        if (!context) {
            clearSocketRoom(socket);
            acknowledge(socket, callback, { ok: true });
            return;
        }

        const { room, player } = context;
        socket.leave(room.code);
        player.connected = false;
        player.socketId = null;
        clearSocketRoom(socket);

        if (room.status === 'waiting') {
            room.players = room.players.filter(candidate => candidate.id !== player.id);
            if (room.players.length === 0) {
                if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
                rooms.delete(room.code);
            } else if (room.hostPlayerId === player.id) {
                room.hostPlayerId = room.players.find(candidate => candidate.connected)?.id ?? room.players[0].id;
            }
        } else {
            scheduleRoomCleanup(room);
        }

        if (rooms.has(room.code)) broadcastRoom(room);
        acknowledge(socket, callback, { ok: true });
    });

    socket.on('game:draw', (callback) => {
        actionHandler(socket, callback, drawCard);
    });
    socket.on('game:discard', (payload, callback) => {
        actionHandler(socket, callback, (room, playerId) => (
            discardCard(room, playerId, payload?.cardId)
        ));
    });
    socket.on('game:move-to-meld', (payload, callback) => {
        actionHandler(socket, callback, (room, playerId) => (
            moveCardToMeld(room, playerId, payload?.cardId, payload?.meldIndex)
        ));
    });
    socket.on('game:lay-down', callback => {
        actionHandler(socket, callback, layDownMelds);
    });
    socket.on('game:add-to-meld', (payload, callback) => {
        actionHandler(socket, callback, (room, playerId) => (
            addCardToTableMeld(room, playerId, payload?.cardId, payload?.meldId)
        ));
    });
    socket.on('game:reorder-hand', (payload, callback) => {
        actionHandler(socket, callback, (room, playerId) => (
            reorderHand(room, playerId, payload?.cardIds)
        ));
    });
    socket.on('game:next-stage', callback => {
        actionHandler(socket, callback, startNextStage);
    });

    socket.on('disconnect', () => {
        const context = getSocketContext(socket);
        if (!context) return;

        const { room, player } = context;
        player.connected = false;
        player.socketId = null;
        clearSocketRoom(socket);
        if (room.status === 'waiting' && room.hostPlayerId === player.id) {
            room.hostPlayerId = room.players.find(candidate => candidate.connected)?.id ?? player.id;
        }
        scheduleRoomCleanup(room);
        broadcastRoom(room);
    });
});

httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Carioca server listening on port ${port}`);
});
