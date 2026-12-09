# Legible server

A small Cloudflare Worker that does two jobs for the website:

1. **Runs every agent on the site owner's Anthropic API key**, so visitors need no key: the three blind readers (Claude Haiku 5.5), the editor and the reviewer (Claude Opus 5.5), the course planner (Haiku) and the lecturers (Opus). The briefs and models are fixed in this code, so the key can't be used for anything else. Paper text is passed straight to the API and never stored or logged here.
2. **Keeps the public counter**: one number, how many times Analyse has been pressed. Nothing about the paper is sent with it.

Spending is capped per day in US cents (see `wrangler.toml`): `DAILY_BUDGET_CENTS` for everyone together (default $10, about 30 full reports) and `PER_IP_DAILY_CENTS` per visitor (default $2). A full report costs about 33¢ and a set of lectures about 25¢. The Console spend limit below is the hard backstop.

## One-time setup (about 15 minutes)

You need a free [Cloudflare account](https://dash.cloudflare.com/sign-up) and [Node.js](https://nodejs.org) 20 or later.

1. **Make a capped key.** In the [Claude Console](https://platform.claude.com), create a workspace called `legible` and set a monthly spend limit on it, for example $20. Then create an API key in that workspace. The limit is your safety net.
2. **Install and sign in.** In a terminal, from this `worker/` folder:
   ```bash
   npm install
   npx wrangler login
   ```
3. **Create the storage.**
   ```bash
   npx wrangler kv namespace create LEGIBLE
   ```
   Copy the `id` it prints into `wrangler.toml`, replacing `PASTE_KV_NAMESPACE_ID_HERE`.
4. **Add your key as a secret.** Paste the key when it asks; it is stored encrypted on Cloudflare and never appears in the code:
   ```bash
   npx wrangler secret put ANTHROPIC_API_KEY
   ```
5. **Deploy.**
   ```bash
   npx wrangler deploy
   ```
   It prints a URL such as `https://legible.<your-subdomain>.workers.dev`.
6. **Connect the website.** Put that URL in `docs/index.html`, in the line `const WORKER_URL = "";`, then commit and push.

To change the caps, edit `DAILY_PAPER_CAP` and `PER_IP_DAILY` in `wrangler.toml` and run `npx wrangler deploy` again.
