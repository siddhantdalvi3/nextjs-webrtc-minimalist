# Next.js WebRTC rooms

Group video calls in the browser, with screen sharing and text chat. Media goes through a [mediasoup](https://mediasoup.org/) server (an SFU), so each participant uploads one stream instead of one per person.

This is a learning project, not a production service. There are no accounts: anyone who knows a room's name can join it.

## How it works

- `server.ts` runs Next.js, Socket.IO and one mediasoup worker per CPU core in a single process.
- `server/rooms.ts` handles rooms, signaling and chat. `server/config.ts` holds the codecs and network settings.
- `lib/signaling.ts` defines the messages, so browser and server share the same types.
- `lib/room-client.ts` does the browser's part: joining, sending and receiving media, screen sharing and chat. `hooks/use-room.ts` connects it to React.

When someone joins, the server sends the list of streams already in the room, and the browser subscribes to each one. Later streams are announced as they start. Cameras are sent in three sizes, so the server can forward a smaller one to viewers with a slow connection.

## Run it

You need Node.js 22 or newer and pnpm. mediasoup downloads a prebuilt worker, or compiles one if none fits your system.

```bash
git clone https://github.com/siddhantdalvi3/nextjs-webrtc-minimalist.git
cd nextjs-webrtc-minimalist
pnpm install
pnpm dev
```

Open <http://localhost:3000> in two tabs and join the same room.

### From other devices

Browsers only allow the camera on localhost or over HTTPS. Create a self-signed certificate with OpenSSL, restart the server, and open `https://<your-ip>:3000`:

```bash
pnpm cert
pnpm dev
```

The server prints the address it expects media on. If that's not the address the other devices can reach, set it yourself, for example `ANNOUNCED_IP=192.168.1.20 pnpm dev`. The firewall has to allow ports 40000 to 49999 (UDP and TCP).

### Production build

```bash
pnpm build
pnpm start
```

## Tests

The tests start the server and join rooms in Chrome with a fake camera. They check that video arrives and keeps moving, and cover joining late, chat, screen sharing, muting and leaving.

```bash
pnpm build
pnpm test
```

## Limitations

- Rooms live in memory and on one server. A restart ends all calls.
- There is no TURN server, so some company networks may block the media.
- If the connection drops, you have to join the room again.

## Built with

Next.js 15, React 19, TypeScript, mediasoup, Socket.IO and Tailwind CSS
