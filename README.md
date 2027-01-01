# bot00: the brain

**Give AI a face, a voice and a memory.** This is the brain of bot00: a web app that runs on any phone, tablet or computer with a browser. It listens, talks back, shows how it feels with its eyes, remembers what you tell and show it, plays hide 'n seek, and drives bot00's body.

Its name is written bot00 and said "bahtoo".

The body is a small robot you can print at home: [bot00-slab](https://github.com/phillipzakas/bot00-slab).

**Before you start:** read [Safety and responsible use](SAFETY.md).

## Run it

You need Node 20.6 or newer and a key for an AI model ([OpenRouter](https://openrouter.ai/keys), or any server that speaks the same language). For hearing you also need a [Groq](https://console.groq.com/keys) key or your own whisper server; without one, you type.

```bash
cd server
npm install
cp .env.example .env      # then fill it in
npm start
```

Phones share their microphone and camera only with secure (https) pages, so put a web server such as Caddy in front:

```
bot.example.com {
  reverse_proxy 127.0.0.1:8080
}
```

Open the address on the phone, type your access key once, and tap **Wakey Wakey, bot00!**

## Connect the body

In bot00-slab, copy `firmware/brain_settings.example.py` to `brain_settings.py`, fill in your Wi-Fi (2.4 GHz: the chip cannot see 5 GHz), the brain's address and `BODY_KEY`, and run `install-demo.sh` again. On the server, open port 8444 for the robot. The robot dials in by itself, and **Settings** in the app shows it. It drives the wheels and lifts bot00's face this way, over home Wi-Fi or a phone's hotspot.

The robot's chip has too little memory for https, so it has a line of its own (`server/bodylink.mjs`). Both ends prove that they know `BODY_KEY` without sending it, and every message is hidden and signed. Changed, repeated or forged messages end the connection. Make the key long and random: `openssl rand -hex 24`.

How it stays safe:

- The AI model never drives directly. It asks for short moves, and the server keeps them slow (70% at most) and short (3 seconds each, 8 in all).
- The robot says what it can do. One with ordinary tyres and no flip is never asked to slide or to lift its face.
- The app repeats every order while the robot moves. If the phone, the network or the page stops, the wheels stop within half a second. Orders that arrive late are ignored.
- Say "stop", type it, or press **Stop moving**. That works without asking the AI model.
- The robot cannot feel edges or walls. Keep it on the floor and away from stairs.

## What goes where

| | |
|---|---|
| Your keys | In `server/.env`, only on your server |
| What it remembers | Facts and pictures, in the phone's browser. What it needs for an answer goes to the AI model. |
| What you say | To the speech service, then the words to the AI model. The server stores neither. |

## What is in here

| File | What it does |
|---|---|
| `app/brain.js` | Puts it all together on the phone |
| `app/ears.js` | Notices when someone speaks and cuts out the sentence |
| `app/memory.js` | Facts and pictures it remembers |
| `app/body.js` | Steers the robot |
| `app/ping.js` | The pings of the robot's person radar. Say "scan" or "stop scanning" |
| `app/eyes.js`, `app/droid.js` | The eyes, and the chirps and whistles |
| `server/server.mjs` | Keys, sign-in, thinking, hearing, speaking |
| `server/mind.mjs` | What the AI model is told, and the checks on its answers |
| `server/bodies.mjs` | Joins phones to robots |
| `server/bodylink.mjs` | The robot's own signed line to the brain |
| `server/voice.mjs`, `server/voice-fx.mjs` | bot00's voice |
| `test/` | `node test/test-brain.mjs ../bot00-slab/firmware` checks everything with a pretend AI and a pretend body |

## License

MIT, see [LICENSE](LICENSE): free to use, change and share, as is and with no warranty. You are responsible for what you build and how you use it; please read [Safety and responsible use](SAFETY.md). Its one outside package, [ws](https://github.com/websockets/ws), is MIT too.
