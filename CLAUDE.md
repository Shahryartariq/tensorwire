@AGENTS.md

# Tensorwire

Today's AI news on one page, read from many feeds, with each story listed once and every source shown. Live: https://tensorwire.vercel.app

## Stack

Next.js 16 (App Router), React 19, TypeScript, RSS/Atom parsing, Vitest, Playwright.

Package manager: npm. Node.js: >=22.12 (see `package.json`).

## Commands

- `npm run dev`: start the dev server
- `npm run build`: production build
- `npm run lint`: lint
- `npm run typecheck`: type-check
- `npm test`: unit tests
- `npm run test:e2e`: browser tests (Playwright)

Other scripts are in `package.json`.

## Rules

- Never commit to `main`. Work on a branch and open a pull request.
- Before opening a pull request, run `npm run lint`, `npm run typecheck` and `npm test`. CI runs on every pull request.
- Write commit messages and pull request titles as one plain sentence that says what changed.
- Never commit secrets or `.env` files. A new environment variable also goes in `.env.example`, with no real value.
- Request middleware lives in `src/proxy.ts` (the Next.js 16 name for `middleware.ts`). Do not add a `middleware.ts`.
- The feed count quoted in `README.md` comes from the code. Update the README when you add or remove a feed.
- When behaviour or setup changes, update `README.md` in the same pull request.
