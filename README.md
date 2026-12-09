# Legible

**Who can actually read your paper?**

Legible is a multi-agent tool for judging how *readable* a research paper is, and for whom. It is not an AI-text detector. You upload a paper (PDF, plain text or LaTeX), and a panel of Claude agents reads it:

- **Three blind readers** read it cold: a *student* (final-year undergraduate to early PhD), an *early-career academic* in an adjacent subfield, and a *field expert*. Each one gives a comprehension score from 0 to 100, the section where they first lost the thread ("Section 3 of 7 (Method)"), their takeaway in their own words, and the background they were missing. They never see each other's notes.
- **An editor** judges how well the paper is written, as a demanding journal would. The standard is Erdős's "proofs from The Book": an economical, natural route to the ideas, told in a human voice that motivates before it formalises.
- **A reviewer** judges the science: soundness, evidence, novelty and a verdict.
- **Lecturers** work on demand. Clicking an audience opens a new tab where a course planner picks the prerequisite topics that reader lacks. A lecturer then writes a short lesson on each one. The lessons teach the background the paper assumes, never the paper itself.

The page also keeps a shared ledger of papers analysed, a private "My library" for each user, and can be installed as a desktop app from the Claude desktop app.

**Live version:** https://claude.ai/artifact/Km1D6F4HM5kWYPUHdXxLjt

## Files

| Path | What it is |
| --- | --- |
| `artifact/index.html` | The whole app: one self-contained page, with HTML, CSS and JavaScript |
| `artifact/airship-logo-white.png` | The AIRSHIP Lab logo, recoloured white for the header |
| `artifact/thumb.png` | Link-preview image (1200×630) |

## How it runs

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
