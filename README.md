# Ziron

My personal Telegram assistant. It chats through OpenRouter and can set reminders, read photos, sort university mail and send a short brief each morning and evening.

## Setup

Needs Node.js 20+ and MongoDB (for mail).

```bash
npm install
cp config.json.example config.json   # add OpenRouter key and Telegram bot token
node ziron.mjs onboarding            # check the config
npm test
npm start
```

In production it runs under PM2 as `ziron`.

## Config

`config.json` is read at startup, so restart after editing it. `OPENROUTER_API_KEY` and `TELEGRAM_BOT_TOKEN` in the environment or `.env` override the file.

The model has to accept images if you want photo input to work.

## Bot commands

`/help`, `/newsession`, `/tasks`, `/task_today`, `/brief [today|tomorrow]`, `/check_be`, `/be_snapshot`. Anything else goes to the chat model.

## License

MIT. Started as a small rewrite inspired by [OpenClaw](https://github.com/openclaw/openclaw).
