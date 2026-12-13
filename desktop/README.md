# Legible desktop preview (0.2.5)

This version brings the original Claude artifact’s full reading panel and background courses to a downloadable desktop app using each researcher’s own ChatGPT plan. The original website and Claude artifact remain in their existing folders.

## Run from source

With Node.js 22.12+ installed, from this directory:

```sh
npm ci
npm start
```

Choose **Continue with ChatGPT**, complete browser sign-in, and authorize use of your plan. Sign-in is session-only: credentials stay in memory and are forgotten when the app quits, with no Keychain access. Select models for the readers/course planner and the editor/reviewer/lecturers, load a paper, then choose **Analyse**. Both choices can use the same available model. Usage counts against the connected user's allowance. No owner API key is configured. Internet access and an eligible account are required.

`npm test` checks OAuth/identity validation, encrypted storage, account isolation, refresh rotation, streaming, all five agent schemas, blind-call isolation, partial failures, course recovery, cancellation and atomic library persistence. `npm run test:smoke` launches Electron with isolated temporary app data and synthetic model responses to exercise PDF input, all five tabs, the panel, same-window lecture pages, one-step Back navigation, single-window enforcement, report and lecture PDF downloads, search/delete, light/dark typography and restart persistence. It makes no real inference calls. `npm run package:all` prepares local ZIP previews for Apple Silicon Mac, Intel Mac and Windows x64 under `releases/0.2.5/`. `npm run package` selects the current Node process platform/architecture. See [PACKAGING.md](PACKAGING.md) for platform commands, checks, limitations and the approval gate. Mac previews are ad-hoc signed for local execution; Windows previews are unsigned. Distribution still needs platform signing/notarization and licence review.

## Storage and boundaries

Electron's `app.getPath('userData')` holds `library.json`. Session-only sign-in does not read or write credentials on disk or access the OS credential store. Older encrypted credential files are left untouched and are not loaded. OAuth and inference stay in the main process; the sandboxed interface gets only a restricted bridge. Navigation is restricted to the app; the AIRSHIP Lab and plan-usage links open known addresses in the system browser. Paper text is sent directly from this computer to OpenAI, capped at 60,000 characters (PDF extraction also stops after 60 pages). Original PDF files are not saved. Reports, a 14,000-character paper excerpt for course planning, and completed lectures are saved in plaintext locally. All users of the same OS account share the local report library, regardless of which ChatGPT account is selected.

## Independent sign-in implementation

`src/auth/` implements the public SIWC protocol directly. The application no longer bundles or imports the Sign in with ChatGPT DevKit. JWT signature checks use the MIT-licensed `jose` library; OAuth HTTP, callback handling and Responses streaming use Node/Electron platform facilities. The build generates production dependency notices under `dist/third-party/` and starts from a clean `dist/` directory.

The implementation was written using the published protocol specification. This is not a claim of a formal clean-room process: the earlier prototype used the DevKit and its source had been inspected. No DevKit source is retained in the current tree; earlier Git commits still contain the historical prototype.

Sign-in lasts until the app quits. It does not import or inspect credentials from earlier versions. Reports and notes remain saved locally. Any previous connection can be revoked in ChatGPT settings. Accounts can be added or selected for the current session; disconnect revokes the selected refresh token and clears its tokens from memory.

OpenAI's service conditions, account eligibility, usage limits and branding rules still apply. Removing this code dependency is not a determination of service eligibility or legal clearance. No repository-wide licence has been selected on behalf of the maintainers.

Protocol references (consulted 10 December 2026):

- https://developers.openai.com/siwc/token-sharing-open-source/sign-in
- https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions
- https://developers.openai.com/siwc/token-sharing-open-source/token-reference
- https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference
- https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery

## Live validation

On 10 December 2026, the packaged macOS app completed browser sign-in with user consent, discovered account models, and completed a GPT-6.2-Sol assessment through the user's ChatGPT plan. The synthetic diffusion test returned a validated report with comprehension 92/100 and saved it to the local library. A full app restart preserved the connected account and report; the saved report reopened successfully.

The first model-list request after restart returned an invalid response. Reloading the interface recovered the model list and enabled assessments without another sign-in. The cause of that transient response was not established.

On 10 December 2026, Legible 0.2.0 also passed a full live test using the existing saved connection and GPT-6.2-Sol. A 4,158-character synthetic paper about periodic diffusion produced all five validated reports without failures: student 98, early faculty 99, expert 100, writing 80, and science 55. The reviewer rejected it as a research submission because it was explicitly a textbook teaching example with no novel contribution. The student course planner selected five topics; all five lectures streamed successfully and were saved, with lengths of 315–395 words and the requested learning-reference endings. A full restart preserved the active subscription connection, and the complete report and all five saved lecture texts matched their pre-restart values exactly. The report and cached lectures reopened through the interface without generating them again.

Live expiry/refresh, revoked consent, sign-out, and exhausted-allowance scenarios remain unverified with real accounts. Synthetic tests cover those protocol paths where described by the test suite. This successful connection does not establish eligibility for every user or workspace.

## Original artifact parity

The build reads `../artifact/index.html` directly for its markup and stylesheet. It retains the oxblood header, AIRSHIP branding, Newsreader/IBM Plex Sans typography, responsive light/dark themes, sample report, scoring explanations and all five navigation tabs: Home, How it works, The agents, Scoring and My library. Fonts and PDF extraction assets are bundled for offline use. `src/prompts.mjs` keeps the reader, editor, reviewer, planner and lecturer briefs identical to the artifact's (a test checks this): nested reader personas, one score scale shared by all readers, and the editor's checks on the craft of exposition. Each request also receives an instruction to treat paper/context text as data.

As on the website and in the artifact, each reader reads the paper three times as separate calls and the report keeps the median reading, with the three scores shown. If a less expert reader beats a more expert one by more than 10 points, or gets two or more sections further, both readers of that pair read once more, still blind; the fresh pair is kept if it is in order, and otherwise the report warns that the ladder should be read with caution.

- Three blind readers (student, early faculty, field expert), the editor and the reviewer run independently and concurrently. Progress appears as each role finishes. Valid results survive other roles failing; missing scores display as unavailable and are excluded from averages.
- Each audience opens a background-course page in the same window, tied to that specific paper. The report ends with a Prepare Lectures section containing Student, Early faculty and Field expert buttons; the existing audience links work too. Back returns exactly one navigation step: to the report when opened there, or to My library when opened directly from the library. The original planner chooses 3–5 prerequisites; one lecturer per topic writes the requested 300–450-word explanation. Text streams into the page. Completed lessons are saved as they arrive; interrupted courses retry only unfinished topics.
- Reports have a dedicated page: opening one from My library goes directly to its audience scores, with The panel below the red bars and no upload introduction. Download report PDF and Download background PDF save the current report or course using the native save dialog and the existing app window. Print layouts use bundled fonts, audience colours and page numbers, while excluding account and input controls.
- The local library supports search, reopening reports, copying summaries and confirmed deletion. Older student-only reports remain readable without rewriting their original files; their missing roles are marked unavailable. Rerun those papers to add the full panel and an excerpt for lectures.
- My library is the only collection page. The desktop app omits the original Ledger page and its title-visibility checkbox; reports remain private to this computer. The header shows the number of saved papers.
- Platform-specific text now describes ChatGPT sign-in, local persistence and in-app pages. The original Claude “Install as app” instructions are replaced because this is already the standalone app. A compact subscription section provides account and model selection.

The 0.2.0 full panel and course workflows have passed deterministic unit and Electron integration tests, including partial failure, cancellation and restart. Live validation now also covers the full five-agent panel and student background course using a real ChatGPT subscription; faculty and expert courses have not yet been run live.

## Remaining release work

- Evaluate the original briefs and score behaviour across representative papers and available models.
- Consider optional library export/import.
- Choose the project licence with the maintainers and prepare signed/notarized installers for distribution.

Documentation: https://developers.openai.com/siwc/token-sharing-open-source

## Follow-up after merge

The branch must not be merged until the user has obtained approval and authorizes the merge. After the merge, ask the user:

> Can we add a download link on GitHub so other researchers can easily install the app and use it with their own subscriptions?

This is deferred: do not create a GitHub release, publish installers, or add a public download link as part of the current changes.
