# Legible free-tier server

A small Cloudflare Worker that does two jobs for the website:

1. **Runs the three blind readers for free**, on the site owner's Anthropic API key. The prompts, the model (Claude Haiku 5.5) and the paper length are fixed in this code, so the key can't be used for anything else. There's a cap per visitor per day (`PER_IP_DAILY`) and a cap for everyone together (`DAILY_PAPER_CAP`). A paper costs about 1¢, so the default cap of 300 papers a day is at most about $3 a day.
2. **Keeps the public counter** (papers analysed, people, and score ranges per audience) in Cloudflare KV.

The editor, the reviewer and the lectures never touch this server: they run in the visitor's browser on the visitor's own key.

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
