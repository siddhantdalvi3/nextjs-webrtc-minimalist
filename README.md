# Next.js WebRTC rooms

Group video calls in the browser, with screen sharing and text chat. Media goes through a [mediasoup](https://mediasoup.org/) server (an SFU), so each participant uploads one stream instead of one per person.

This is a learning project, not a production service.

## How it works

- `server.ts` runs Next.js, Socket.IO and the mediasoup workers in one HTTPS process, and hands out workers in turn.
- `ws/ws_utils.ts` handles signaling over Socket.IO.
- `hooks/use-webrtc.tsx` manages the client side: joining a room, local media, remote streams, screen sharing and chat.
- `mediasoup.config.ts` holds the worker and transport settings.

## Run it

You need Node.js, pnpm and OpenSSL. mediasoup downloads a prebuilt worker, or compiles one if none fits your system.

```bash
git clone https://github.com/siddhantdalvi3/nextjs-webrtc-minimalist.git
cd nextjs-webrtc-minimalist
pnpm install
```

Newer pnpm versions (tested with 12) stop with an "ignored build scripts" error. Allow mediasoup to install its worker:

```bash
pnpm approve-builds mediasoup
```

The server reads a local certificate from `cert/`. Create a self-signed one:

```bash
mkdir -p cert
openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout cert/key.pem -out cert/cert.pem -subj "/CN=localhost"
cp cert/cert.pem cert/csr.pem
```

Then start it:

```bash
pnpm dev
```

Open <https://localhost:3000>, accept the certificate warning, and join the same room from two tabs.

## Built with

Next.js 15, React 19, TypeScript, mediasoup, Socket.IO and Tailwind CSS
