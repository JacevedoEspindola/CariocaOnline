# Carioca Online

Multiplayer Carioca for 2–4 players, using two 54-card poker decks. Rooms use a short code; each player's hand is sent privately to their own connection.

## Stages and combinations

The shared stages are: 2 trios; 1 trio and 1 scale; 3 trios; 2 trios and 1 scale; 1 trio and 2 scales; 3 scales; and 4 trios. A trio contains three cards of the same rank. A scale contains four consecutive ranks, regardless of suit; rank order cycles, so Q-K-A-2 is valid. Each combination may contain at most one joker.

The first player to empty their hand wins the round. Any connected player can start the next stage once everyone is connected; all players receive a new hand and advance together. Completing the seventh stage ends the game.

## Run locally

Install dependencies:

```powershell
npm install
```

Start the game server in one terminal:

```powershell
npm run dev:server
```

Start the Vite client in a second terminal:

```powershell
npm run dev
```

Open the Vite URL shown in the terminal (normally `http://localhost:5173`). Create a room, choose 2–4 players, and share its code. The host can start the game when every seat is connected.

The client defaults to `http://localhost:3001` for the Socket.IO server. Set `VITE_SERVER_URL` when the server is hosted at a different address. The server accepts browser origins from `CLIENT_ORIGINS` (comma-separated); its default is `http://localhost:5173`. `PORT` defaults to `3001`.

## Validation

```powershell
npm test
npm run lint
npm run build
```

## Deployment notes

Deploy the Vite client and the Node Socket.IO server as separate services, or route `/socket.io` to the server through a reverse proxy. Set `VITE_SERVER_URL` to the public server URL at client build time and `CLIENT_ORIGINS` to the deployed client origin. Use HTTPS/WSS in production.

Room state currently lives in server memory. Rooms are removed after all players have been disconnected for 30 minutes, and all rooms are lost when the server restarts. Add shared persistent storage before running multiple server instances or promising durable rooms.
