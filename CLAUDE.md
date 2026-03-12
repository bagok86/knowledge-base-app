# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm install          # install dependencies (express, axios, dotenv)
node server.js       # start server on PORT (default 3000)
node --watch server.js  # start with auto-restart on file changes
```

Before running, copy `.env.example` to `.env` and fill in the three required values: `DEEPSEEK_API_KEY`, `PS_APP_ID`, `PS_GATEWAY_URL`.

## Architecture

Single-file Express backend (`server.js`) + static frontend (`public/`). No build step.

**Request flow:**
1. Browser sends `POST /api/chat` with `{ question }`
2. Server scores all in-memory document chunks against the question using keyword overlap
3. Top 3 chunks are assembled into a RAG system prompt
4. Request is forwarded to the Prompt Security gateway (`PS_GATEWAY_URL/chat/completions`) — an OpenAI-compatible proxy that inspects traffic before routing to DeepSeek
5. The gateway requires three custom headers: `Authorization: Bearer <DEEPSEEK_API_KEY>`, `ps-app-id`, and `forward-domain: api.deepseek.com`
6. Response answer + source doc names are returned to the browser

**Document store** (`server.js`): plain in-memory array `documents[]` — no database. Restarting the server clears all documents. On `POST /api/documents`, content is split into ~500-char overlapping chunks (100-char overlap) and stored alongside the original.

**Frontend** (`public/app.js`): vanilla JS, no framework. Communicates with the backend via `fetch`. The three main UI concerns — document list, add-document modal, chat messages — are all handled in one file with no module bundling.

## Key config values

| Variable | Purpose |
|---|---|
| `PS_GATEWAY_URL` | Base URL of the Prompt Security gateway (e.g. `https://apsouth.prompt.security/v1`) |
| `PS_APP_ID` | Sent as `ps-app-id` header; identifies the app in the Prompt Security dashboard |
| `DEEPSEEK_API_KEY` | Used as the Bearer token; Prompt Security forwards it to DeepSeek |
