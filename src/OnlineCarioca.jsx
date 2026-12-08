import { useState } from 'react';
import { isCompleteMeld } from '../shared/melds.js';

function getMeldName(type, index) {
    return `${type === 'trio' ? 'Trío' : 'Escala'} ${index + 1}`;
}

function CardFace({ card, variant }) {
    const colorClass = ['♥', '♦'].includes(card.suit) ? ' red-card' : '';
    const jokerClass = card.isJoker ? ' joker-card' : '';

    return (
        <span className={`playing-card ${variant}${colorClass}${jokerClass}`}>
            <span>{card.isJoker ? 'JOKER' : card.rank}</span>
            <span className="card-suit">{card.suit}</span>
        </span>
    );
}

function Carioca({ socket, session, room, privateGame, socketConnected, onLeave }) {
    const currentPlayer = room.players.find(player => player.id === room.currentPlayerId);
    const isMyTurn = room.currentPlayerId === session.playerId;
    const isHost = room.hostPlayerId === session.playerId;
    const isRoomReady = room.players.length === room.maxPlayers && room.players.every(player => player.connected);

    const [selectedCardId, setSelectedCardId] = useState(null);
    const [actionMessage, setActionMessage] = useState('');

    function sendAction(eventName, payload) {
        if (!socketConnected) {
            setActionMessage('Se perdió la conexión. Espera a que se reconecte.');
            return;
        }

        setActionMessage('');
        const handleResponse = response => {
            if (!response?.ok) {
                setActionMessage(response?.error || 'No se pudo completar la acción.');
            } else {
                setSelectedCardId(null);
            }
        };

        if (payload === undefined) {
            socket.emit(eventName, handleResponse);
        } else {
            socket.emit(eventName, payload, handleResponse);
        }
    }

    function onHandCardClick(card) {
        if (!isMyTurn) return;
        if (room.awaitingDiscard) {
            sendAction('game:discard', { cardId: card.id });
            return;
        }

        setSelectedCardId(card.id);
        setActionMessage('Carta seleccionada. Elige un trío o arrástrala a una zona válida.');
    }

    function onHandCardDrop(event, targetCardId) {
        event.preventDefault();
        event.stopPropagation();
        const draggedCardId = event.dataTransfer.getData('text/plain');
        if (!draggedCardId || draggedCardId === targetCardId) return;

        const updatedHand = [...privateGame.hand];
        const sourceIndex = updatedHand.findIndex(card => card.id === draggedCardId);
        if (sourceIndex === -1) return;

        const [draggedCard] = updatedHand.splice(sourceIndex, 1);
        const targetIndex = updatedHand.findIndex(card => card.id === targetCardId);
        if (targetIndex === -1) return;

        updatedHand.splice(targetIndex, 0, draggedCard);
        sendAction('game:reorder-hand', { cardIds: updatedHand.map(card => card.id) });
    }

    function onHandDropToDiscard(event) {
        event.preventDefault();
        if (!isMyTurn || !room.awaitingDiscard) return;
        const cardId = event.dataTransfer.getData('text/plain');
        if (cardId) sendAction('game:discard', { cardId });
    }

    function onDropToStagedMeld(event, meldIndex) {
        event.preventDefault();
        if (!isMyTurn) return;
        const cardId = event.dataTransfer.getData('text/plain');
        if (cardId) sendAction('game:move-to-meld', { cardId, meldIndex });
    }

    function onDropToPublicMeld(event, meldId) {
        event.preventDefault();
        if (!isMyTurn) return;
        const cardId = event.dataTransfer.getData('text/plain');
        if (cardId) sendAction('game:add-to-meld', { cardId, meldId });
    }

    if (room.status === 'waiting') {
        return (
            <main className="game-screen">
                <section className="room-lobby">
                    <p className="eyebrow">SALA DE ESPERA</p>
                    <h1>Carioca</h1>
                    <p className="start-description">Comparte este código para que se unan los demás jugadores.</p>
                    <p className="room-code-display" aria-label={`Código de sala ${room.code}`}>{room.code}</p>
                    <p className="room-capacity">{room.players.length} de {room.maxPlayers} jugadores</p>
                    <section className="lobby-members" aria-label="Jugadores conectados">
                        {room.players.map(player => (
                            <div className="lobby-member" key={player.id}>
                                <span>{player.name}{player.id === room.hostPlayerId ? ' · Anfitrión' : ''}</span>
                                <span className={player.connected ? 'member-online' : 'member-offline'}>
                                    {player.connected ? 'Conectado' : 'Desconectado'}
                                </span>
                            </div>
                        ))}
                        {Array.from({ length: room.maxPlayers - room.players.length }, (_, index) => (
                            <div className="lobby-member waiting-member" key={`empty-${index}`}>
                                Esperando jugador…
                            </div>
                        ))}
                    </section>
                    {!socketConnected && <p className="form-error">Conexión perdida. Intentando reconectar…</p>}
                    {isHost ? (
                        <button
                            className="start-button lobby-submit"
                            onClick={() => sendAction('room:start')}
                            disabled={!isRoomReady || !socketConnected}
                        >
                            {isRoomReady ? 'Iniciar partida' : 'Esperando jugadores'}
                        </button>
                    ) : (
                        <p className="room-wait-message">El anfitrión iniciará la partida cuando estén todos.</p>
                    )}
                    {actionMessage && <p className="form-error" role="alert">{actionMessage}</p>}
                    <button className="action-button leave-room-button" onClick={onLeave}>Salir de la sala</button>
                </section>
            </main>
        );
    }

    if (room.status === 'round-finished' || room.status === 'finished') {
        const winner = room.players.find(player => player.id === room.winnerId);
        const isFinalStage = room.status === 'finished';
        const allPlayersConnected = room.players.length === room.maxPlayers
            && room.players.every(player => player.connected);
        return (
            <main className="handoff-screen">
                <section className="handoff-card">
                    <p className="eyebrow">
                        {isFinalStage ? 'PARTIDA FINALIZADA' : `ETAPA ${room.stage.number} COMPLETADA`}
                    </p>
                    <h1>{winner?.name || 'Un jugador'} {isFinalStage ? 'gana Carioca' : 'gana la ronda'}</h1>
                    <p className="start-description">
                        {isFinalStage
                            ? 'Completaron las siete etapas.'
                            : `Terminó la etapa ${room.stage.label}. Todos avanzan a la siguiente.`}
                    </p>
                    {isFinalStage ? (
                        <button className="start-button" onClick={onLeave}>Volver al inicio</button>
                    ) : (
                        <button
                            className="start-button"
                            onClick={() => sendAction('game:next-stage')}
                            disabled={!socketConnected || !allPlayersConnected}
                        >
                            {allPlayersConnected ? 'Iniciar siguiente etapa' : 'Esperando que todos reconecten'}
                        </button>
                    )}
                    {actionMessage && <p className="form-error" role="alert">{actionMessage}</p>}
                </section>
            </main>
        );
    }

    return (
        <main className="game-screen">
            <header className="game-header">
                <p className="eyebrow">
                    SALA ONLINE · {room.code} · ETAPA {room.stage.number}/{room.stage.total}: {room.stage.label}
                </p>
                <h1>Carioca</h1>
                <p className="hand-count">
                    {isMyTurn ? 'Tu turno' : `Turno de ${currentPlayer?.name || 'otro jugador'}`}
                    {' · '}{privateGame.hand.length} cartas en tu mano
                </p>
            </header>
            {!socketConnected && <p className="form-error">Conexión perdida. Intentando reconectar…</p>}
            <section className="players-panel" aria-label="Jugadores">
                {room.players.map(player => (
                    <div
                        key={player.id}
                        className={`player-summary${player.id === room.currentPlayerId ? ' active-player' : ''}`}
                    >
                        <span className="player-name">{player.name}</span>
                        <span className="player-status">
                            {player.id === session.playerId
                                ? `${player.isDown ? 'Bajado · ' : ''}Tus cartas son privadas`
                                : `${player.isDown ? 'Bajado' : 'Cartas ocultas'} · ${player.handCount} cartas`}
                            {!player.connected && ' · Desconectado'}
                        </span>
                    </div>
                ))}
            </section>
            <section className="table-zones" aria-label="Mazo y descartes">
                <div className="table-zone">
                    <p className="zone-label">Mazo</p>
                    <button
                        className="deck-button"
                        onClick={() => sendAction('game:draw')}
                        disabled={!isMyTurn || room.awaitingDiscard || !socketConnected || (room.deckCount === 0 && room.discardCount <= 1)}
                        aria-label={room.awaitingDiscard && isMyTurn ? 'Debes descartar antes de robar otra carta' : 'Robar una carta'}
                    >
                        <span className="deck-card-back" aria-hidden="true">
                            <span className="deck-card-pattern">✦</span>
                        </span>
                        <span className="deck-count">
                            {room.deckCount > 0 ? room.deckCount : Math.max(room.discardCount - 1, 0)}
                        </span>
                    </button>
                </div>
                <div
                    className={`table-zone discard-zone${isMyTurn && room.awaitingDiscard ? ' discard-zone-active' : ''}`}
                    onDragOver={event => {
                        if (isMyTurn && room.awaitingDiscard) event.preventDefault();
                    }}
                    onDrop={onHandDropToDiscard}
                >
                    <p className="zone-label">Descartes · {room.discardCount}</p>
                    {room.topDiscard ? (
                        <CardFace card={room.topDiscard} variant="discard-card" />
                    ) : (
                        <div className="empty-discard" aria-label="Zona de descartes vacía" />
                    )}
                </div>
            </section>

            {room.tableMelds.length > 0 && (
                <section className="public-melds-section" aria-label="Combinaciones públicas">
                    <h2 className="public-melds-heading">Combinaciones bajadas a la mesa</h2>
                    <div className="public-melds">
                        {room.tableMelds.map(meld => {
                            const owner = room.players.find(player => player.id === meld.ownerId);
                            const meldLabel = meld.type === 'trio'
                                ? `Trío de ${meld.rank}`
                                : `Escala · ${meld.cards.length} cartas`;
                            return (
                                <button
                                    key={meld.id}
                                    type="button"
                                    className="public-meld"
                                    onClick={() => {
                                        if (selectedCardId) sendAction('game:add-to-meld', { cardId: selectedCardId, meldId: meld.id });
                                    }}
                                    onDragOver={event => event.preventDefault()}
                                    onDrop={event => onDropToPublicMeld(event, meld.id)}
                                    aria-label={`${owner?.name || 'Jugador'}, ${meldLabel}`}
                                >
                                    <span className="public-meld-label">{owner?.name || 'Jugador'} · {meldLabel}</span>
                                    <span className="public-meld-cards">
                                        {meld.cards.map(card => <CardFace card={card} variant="trio-card" key={card.id} />)}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </section>
            )}

            <p className="turn-prompt">
                {!isMyTurn
                    ? 'Espera a que termine el turno actual.'
                    : room.awaitingDiscard
                        ? 'Debes descartar una carta para terminar tu turno. Tócala o arrástrala a Descartes.'
                        : privateGame.isDown
                            ? privateGame.canAddToMelds
                                ? 'Roba una carta. Puedes agregar cartas a cualquier combinación pública.'
                                : 'Roba una carta. Después de este turno podrás agregar cartas a las combinaciones públicas.'
                            : `Roba una carta y completa: ${room.stage.label}. Máximo un comodín por combinación; las escalas son cíclicas.`}
            </p>
            {actionMessage && <p className="action-message" aria-live="polite">{actionMessage}</p>}
            <div className="hand" aria-label="Tu mano privada">
                {privateGame.hand.map(card => (
                    <button
                        key={card.id}
                        type="button"
                        className={`playing-card hand-card${['♥', '♦'].includes(card.suit) ? ' red-card' : ''}${card.isJoker ? ' joker-card' : ''}${selectedCardId === card.id ? ' selected-hand-card' : ''}`}
                        onClick={() => onHandCardClick(card)}
                        draggable="true"
                        onDragStart={event => {
                            event.dataTransfer.setData('text/plain', card.id);
                            event.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragOver={event => {
                            event.preventDefault();
                            event.dataTransfer.dropEffect = 'move';
                        }}
                        onDrop={event => onHandCardDrop(event, card.id)}
                        aria-label={room.awaitingDiscard && isMyTurn
                            ? `Descartar ${card.isJoker ? 'comodín Joker' : `${card.rank} de ${card.suit}`}`
                            : `Carta ${card.isJoker ? 'comodín Joker' : `${card.rank} de ${card.suit}`}`}
                    >
                        <span>{card.isJoker ? 'JOKER' : card.rank}</span>
                        <span className="card-suit">{card.suit}</span>
                    </button>
                ))}
            </div>

            {isMyTurn && !privateGame.isDown && (
                <>
                    <p className="melds-instruction">
                        Completa las combinaciones de la etapa. Tríos: mismo número; escalas: 4 números consecutivos, cualquier pinta.
                    </p>
                    <section className="melds-area" aria-label="Tus combinaciones privadas">
                        {privateGame.melds.map((meld, meldIndex) => {
                            const requiredCards = meld.type === 'trio' ? 3 : 4;
                            const meldNumber = privateGame.melds
                                .slice(0, meldIndex + 1)
                                .filter(candidate => candidate.type === meld.type).length;
                            const meldName = getMeldName(meld.type, meldNumber - 1);
                            return (
                                <button
                                    key={meldIndex}
                                    type="button"
                                    className="meld-slot"
                                    onClick={() => {
                                        if (selectedCardId) sendAction('game:move-to-meld', { cardId: selectedCardId, meldIndex });
                                    }}
                                    onDragOver={event => event.preventDefault()}
                                    onDrop={event => onDropToStagedMeld(event, meldIndex)}
                                    aria-label={`${meldName}: ${meld.cards.length} de ${requiredCards} cartas`}
                                >
                                    <span className="trio-label">{meldName} · {meld.cards.length}/{requiredCards}</span>
                                    <span className="trio-cards">
                                        {meld.cards.map(card => <CardFace card={card} variant="trio-card" key={card.id} />)}
                                        {Array.from({ length: requiredCards - meld.cards.length }, (_, index) => (
                                            <span key={`empty-${index}`} className="empty-trio-card" aria-hidden="true" />
                                        ))}
                                    </span>
                                </button>
                            );
                        })}
                    </section>
                    <button
                        className="action-button meld-down-button"
                        onClick={() => sendAction('game:lay-down')}
                        disabled={!isMyTurn
                            || !room.awaitingDiscard
                            || privateGame.melds.length !== room.stage.melds.length
                            || !privateGame.melds.every(isCompleteMeld)
                            || !socketConnected}
                    >
                        Bajarse
                    </button>
                </>
            )}

        </main>
    );
}

export default Carioca;
