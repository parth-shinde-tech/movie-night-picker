# Movie Night Picker — CLAUDE.md

## Project purpose
A local web app that suggests a movie to watch tonight based on mood and available time.
It queries The Movie Database (TMDB) API and returns 1–3 suggestions with poster, overview,
runtime, and rating. The user can "spin again" to get a new pick.

## Stack
- Backend: Node.js + Express (server.js) — keeps the TMDB API key secret
- Frontend: Vanilla HTML / CSS / JavaScript (public/ folder) — no framework, no build step
- Runs locally on http://localhost:3000

## Viewer taste profile
- Watches mostly movies (not TV shows)
- Genuinely open to all genres — no hard excludes
- Wants polished UI, something they'd bookmark and open regularly

## Coding conventions
- Keep code well-commented — the owner is learning and wants to read it later
- Prefer simple, explicit code over clever one-liners
- No TypeScript — plain JS only
- .env holds secrets; never hardcode API keys
- Keep server.js under ~120 lines; split into separate files only if clearly needed
