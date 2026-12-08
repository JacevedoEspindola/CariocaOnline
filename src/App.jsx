import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import Carioca from './OnlineCarioca';
import './App.css';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001';
const EMPTY_PRIVATE_GAME = { hand: [], trios: [[], []], isDown: false, canAddToMelds: false };

function readStoredSession() {
  const roomCode = sessionStorage.getItem('carioca-room-code');
  const playerId = sessionStorage.getItem('carioca-player-id');
  const playerToken = sessionStorage.getItem('carioca-player-token');
  return roomCode && playerId && playerToken ? { roomCode, playerId, playerToken } : null;
}

function storeSession(session) {
  sessionStorage.setItem('carioca-room-code', session.roomCode);
  sessionStorage.setItem('carioca-player-id', session.playerId);
  sessionStorage.setItem('carioca-player-token', session.playerToken);
}

function clearStoredSession() {
  sessionStorage.removeItem('carioca-room-code');
  sessionStorage.removeItem('carioca-player-id');
  sessionStorage.removeItem('carioca-player-token');
}

function App() {
  const [socket] = useState(() => io(SERVER_URL, { autoConnect: false }));
  const [socketConnected, setSocketConnected] = useState(false);
  const [isRestoring, setIsRestoring] = useState(true);
  const [session, setSession] = useState(null);
  const [roomState, setRoomState] = useState(null);
  const [privateGame, setPrivateGame] = useState(EMPTY_PRIVATE_GAME);
  const [playerName, setPlayerName] = useState('');
  const [playerCount, setPlayerCount] = useState(2);
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    const client = socket;

    const onConnect = () => {
      setSocketConnected(true);
      setErrorMessage('');
      const savedSession = readStoredSession();
      if (!savedSession) {
        setIsRestoring(false);
        return;
      }

      setIsRestoring(true);
      client.emit('room:rejoin', savedSession, response => {
        setIsRestoring(false);
        if (!response?.ok) {
          clearStoredSession();
          setSession(null);
          setRoomState(null);
          setPrivateGame(EMPTY_PRIVATE_GAME);
          setErrorMessage(response?.error || 'No se pudo recuperar la sala.');
          return;
        }

        storeSession(response.session);
        setSession(response.session);
      });
    };
    const onDisconnect = () => {
      setSocketConnected(false);
      setErrorMessage('Conexión perdida. Intentando reconectar…');
    };
    const onConnectError = error => {
      setSocketConnected(false);
      setIsRestoring(false);
      setErrorMessage(`No se pudo conectar con el servidor: ${error.message}`);
    };
    const onRoomState = nextRoomState => setRoomState(nextRoomState);
    const onPrivateGame = nextPrivateGame => setPrivateGame(nextPrivateGame);
    const onServerError = payload => setErrorMessage(payload.message);

    client.on('connect', onConnect);
    client.on('disconnect', onDisconnect);
    client.on('connect_error', onConnectError);
    client.on('room:state', onRoomState);
    client.on('game:private', onPrivateGame);
    client.on('server:error', onServerError);
    client.connect();

    return () => {
      client.off('connect', onConnect);
      client.off('disconnect', onDisconnect);
      client.off('connect_error', onConnectError);
      client.off('room:state', onRoomState);
      client.off('game:private', onPrivateGame);
      client.off('server:error', onServerError);
      client.disconnect();
    };
  }, [socket]);

  const createRoom = event => {
    event.preventDefault();
    if (!socket || !socketConnected) return;

    setIsSubmitting(true);
    setErrorMessage('');
    socket.emit('room:create', { name: playerName, playerCount }, response => {
      setIsSubmitting(false);
      if (!response?.ok) {
        setErrorMessage(response?.error || 'No se pudo crear la sala.');
        return;
      }

      storeSession(response.session);
      setSession(response.session);
    });
  };

  const joinRoom = event => {
    event.preventDefault();
    if (!socket || !socketConnected) return;

    setIsSubmitting(true);
    setErrorMessage('');
    socket.emit('room:join', { name: playerName, roomCode: roomCodeInput }, response => {
      setIsSubmitting(false);
      if (!response?.ok) {
        setErrorMessage(response?.error || 'No se pudo unir a la sala.');
        return;
      }

      storeSession(response.session);
      setSession(response.session);
    });
  };

  const leaveRoom = () => {
    if (socket?.connected) socket.emit('room:leave');
    clearStoredSession();
    setSession(null);
    setRoomState(null);
    setPrivateGame(EMPTY_PRIVATE_GAME);
    setErrorMessage('');
  };

  if (session && roomState) {
    return (
      <Carioca
        socket={socket}
        session={session}
        room={roomState}
        privateGame={privateGame}
        socketConnected={socketConnected}
        onLeave={leaveRoom}
      />
    );
  }

  if (isRestoring || (session && !roomState)) {
    return (
      <main className="handoff-screen">
        <section className="handoff-card">
          <p className="eyebrow">CARIOCA ONLINE</p>
          <h1>{socketConnected ? 'Cargando sala…' : 'Conectando…'}</h1>
          {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}
        </section>
      </main>
    );
  }

  return (
    <main className="start-screen">
      <section className="start-card online-lobby">
        <p className="eyebrow">CARIOCA ONLINE</p>
        <h1>Carioca</h1>
        <p className="start-description">
          Crea una sala privada o únete con un código. Cada jugador ve solo sus cartas.
        </p>
        <p className={`connection-status${socketConnected ? ' connected' : ''}`}>
          {socketConnected ? 'Conectado al servidor' : 'Conectando con el servidor…'}
        </p>

        <label className="player-select-label" htmlFor="player-name">Tu nombre</label>
        <input
          id="player-name"
          className="player-select lobby-input"
          value={playerName}
          onChange={event => setPlayerName(event.target.value)}
          maxLength={18}
          autoComplete="nickname"
          placeholder="Ej. Alex"
        />

        <form className="lobby-form" onSubmit={createRoom}>
          <label className="player-select-label" htmlFor="player-count">Jugadores en la sala</label>
          <select
            id="player-count"
            className="player-select"
            value={playerCount}
            onChange={event => setPlayerCount(Number(event.target.value))}
          >
            <option value={2}>2 jugadores</option>
            <option value={3}>3 jugadores</option>
            <option value={4}>4 jugadores</option>
          </select>
          <button className="start-button lobby-submit" type="submit" disabled={!socketConnected || isSubmitting}>
            Crear sala
          </button>
        </form>

        <div className="form-divider"><span>o</span></div>

        <form className="lobby-form" onSubmit={joinRoom}>
          <label className="player-select-label" htmlFor="room-code">Código de sala</label>
          <input
            id="room-code"
            className="player-select lobby-input room-code-input"
            value={roomCodeInput}
            onChange={event => setRoomCodeInput(event.target.value.toUpperCase())}
            maxLength={6}
            autoComplete="off"
            placeholder="ABC123"
          />
          <button className="start-button lobby-submit" type="submit" disabled={!socketConnected || isSubmitting}>
            Unirse a sala
          </button>
        </form>

        {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}
      </section>
    </main>
  );
}

export default App;
