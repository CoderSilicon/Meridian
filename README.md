![Rove](src/lib/assets/favicon.svg)

# Rove

**Rove** sends files **directly from one device to another** over an encrypted
peer-to-peer connection. There are no accounts, nothing is uploaded to a cloud,
and no third party ever touches your files. The limit is whatever your network
can handle — big files stream through, they aren't loaded all at once.

## How it works

1. **Send:** choose a file.
2. **Share:** send the other device the short code (or the copyable link).
3. **Receive:** enter the code on the other device. The file downloads
   automatically and its integrity is verified.

No "handshakes", no "payloads", no "mounting" — just share a code.

## Architecture

- **Peer-to-peer:** files are streamed directly between browsers with **WebRTC**
  `RTCDataChannel`. A small **signaling server** only helps the two devices find
  each other (exchange connection info); it is not in the data path and learns
  nothing about your files.
- **Transfer engine:** ordered + reliable channel; the file is **streamed** in
  memory-safe slices, chunk size adapts to the transport, **backpressure**
  keeps big files from overrunning the buffer, and every transfer is verified
  with a streaming **CRC-32** checksum plus a final acknowledgement. Supports
  cancellation.
- **Signaling:** `socket.io` — room code creation, peer introduction, trickle
  ICE. Ephemeral; no database.

## Stack

- **Frontend:** [Svelte](https://svelte.dev) 5 + [SvelteKit](https://svelte.dev/docs/kit)
- **Styling:** [Tailwind CSS](https://tailwindcss.com) 4 (flat, rounded, shadow-free)
- **Protocol:** [WebRTC](https://webrtc.org) `DataChannel`
- **Signaling:** [Node.js](https://nodejs.org) + [socket.io](https://socket.io)

## Privacy

- No accounts, no tracking, no storage on any server.
- File bytes travel only between the two peers.
- Room codes are single-use and discarded when the connection ends.
