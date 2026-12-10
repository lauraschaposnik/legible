# Legible

**Who can actually read your paper?**

Legible is a multi-agent tool for judging how *readable* a research paper is, and for whom. It is not an AI-text detector. You upload a paper (PDF, plain text or LaTeX), and a panel of Claude agents reads it:

- **Three blind readers** read it cold: a *student* (final-year undergraduate to early PhD), an *early-career academic* in an adjacent subfield, and a *field expert*. Each one gives a comprehension score from 0 to 100, the section where they first lost the thread ("Section 3 of 7 (Method)"), their takeaway in their own words, and the background they were missing. They never see each other's notes.
- **An editor** judges how well the paper is written, as a demanding journal would. The standard is Erdős's "proofs from The Book": an economical, natural route to the ideas, told in a human voice that motivates before it formalises.
- **A reviewer** judges the science: soundness, evidence, novelty and a verdict.
- **Lecturers** work on demand. Clicking an audience opens a new tab where a course planner picks the prerequisite topics that reader lacks. A lecturer then writes a short lesson on each one. The lessons teach the background the paper assumes, never the paper itself.

The page also keeps a shared ledger of papers analysed, a private "My library" for each user, and can be installed as a desktop app from the Claude desktop app.

**Website:** https://lauraschaposnik.com/legible/ (free to use: every agent runs on the lab's key through a small server; papers are never stored)  
**Claude artifact version:** https://claude.ai/artifact/Km1D6F4HM5kWYPUHdXxLjt (runs on each visitor's Claude account)

## Files

| Path | What it is |
| --- | --- |
| `worker/` | Cloudflare Worker: runs every agent on the owner's key, and keeps the public counter |
| `docs/index.html` | The website served by GitHub Pages. It sends the paper to the worker, which calls Claude, and shows how many times Analyse has been pressed |
| `artifact/index.html` | The Claude artifact version: one self-contained page, with HTML, CSS and JavaScript |
| `artifact/airship-logo-white.png` | The AIRSHIP Lab logo, recoloured white for the header |
| `artifact/thumb.png` | Link-preview image (1200×630) |

## How the website runs

- **All free, on the owner's key:** every agent runs through a small Cloudflare Worker (`worker/`) with fixed briefs and daily spending caps. Readers and the course planner use `claude-haiku-5-5`; the editor, reviewer and lecturers use `claude-opus-5-5`, with server-side refusal fallback. Replies come back as structured JSON outputs. Setup steps are in `worker/README.md`.
- **Privacy:** paper text goes from the browser through the worker to the Anthropic API and is never stored or logged. Anthropic's commercial terms do not allow training on API inputs. The library lives in the visitor's browser.
- **Public counter:** one number, the presses of Analyse, kept by the worker in Cloudflare KV. Until the worker is deployed the site falls back to an anonymous [Abacus](https://abacus.jasoncameron.dev) hit counter (namespace `legible-airship-lab`, key `clicks`).
- **Library:** kept in the browser's localStorage.

A typical paper costs about 30¢ of API usage, plus about 15–20¢ for each set of background lectures opened.

## How the artifact version runs

The page is a [Claude artifact](https://claude.ai). It relies on the artifact runtime (`window.claude.use(...)`) for:

- `sample`: calling Claude. Readers and the course planner use the fast tier; the editor, reviewer and lecturers use the standard tier.
- `db` + `user`: the shared ledger (`analyses/<user id>`) and each person's private library (`data/users/<id>/lists/library`).
- `desktop`: the "Install as app" button.

If you open `index.html` as a plain web page, the layout works but these features are switched off. To run Legible outside Claude, swap `ask()` and the lecturer call for direct calls to the Anthropic API with the user's own key, and swap the `db` calls for local storage or a backend.

PDF text is extracted in the browser with [pdf.js](https://mozilla.github.io/pdf.js/) 3.11.174. Papers are cut to about the first 60,000 characters.

## Status

This is a working version, continuously improved. The agents' instructions, scoring and lectures are refined as the tool is tested on real papers, so results may change between versions. Scores come from Claude agents playing each role, not from real readers, and they have not been checked against real readers.

## Credits

Developed by Prof. Laura Schaposnik as part of the [AIRSHIP Lab](https://airship-lab.github.io/) initiatives. The layout was inspired by [SnapJudge](https://nlplab.cs.duke.edu/snapjudge/) (Duke NLP).

## Desktop preview

The `codex/desktop-chatgpt-sign-in` branch adds a local Electron preview in [`desktop/`](desktop/README.md), with independent ChatGPT plan sign-in, the full five-agent panel, audience-specific background courses and a local report library. It reuses the original artifact’s layout, typography, content and six tabs; its ledger is local rather than shared. See its README for setup, testing and distribution limitations.
