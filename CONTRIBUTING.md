# Contributing

Thanks for helping. Small, focused pull requests are easiest to review.

1. `npm ci`
2. Make the change. `src/` is the Worker, `public/` the browser files (no build step).
3. Every user-visible text goes into `src/i18n.ts` in **both** English and Turkish.
4. After changing a file in `public/`, bump `ASSET_VERSION` in `src/page.ts`.
5. Run everything before you push:

   ```bash
   npm run check && npm test && npm run test:e2e
   ```

6. Describe in the pull request what changes for someone using the page.

Please keep randevu small: no external services besides Cloudflare and Google, no third-party
scripts or fonts on the page, and nothing that needs a paid Cloudflare plan.

AI coding agents: read [AGENTS.md](AGENTS.md) first.
