# Legible desktop preview

This is the first desktop milestone: ChatGPT sign-in, PDF/text/LaTeX input, a single student reader, and a persistent local report library. The original website and Claude artifact remain in their existing folders.

## Run from source

With Node.js 22.12+ installed, from this directory:

```sh
npm ci
npm start
```

Choose **Continue with ChatGPT**, complete browser sign-in, and authorize use of your plan. Select an available model, load a paper, then choose **Assess readability**. Usage counts against the connected user's allowance. No owner API key is configured. Internet access and an eligible account are required.

`npm test` runs validation and library persistence tests. `npm run package` creates an unsigned app for the current operating system under `releases/`. Distribution still needs platform signing/notarization and licence review.

## Storage and boundaries

Electron's `app.getPath('userData')` holds `library.json` and a separate `chatgpt/` credential directory. Credentials use OS-backed Electron safeStorage; insecure Linux basic_text storage is rejected. OAuth and inference stay in the main process; the sandboxed interface gets only a restricted bridge. External navigation is blocked. Paper text is sent directly from this computer to OpenAI, capped at 60,000 characters. Original papers are not saved by this preview; reports are saved in plaintext locally. All users of the same OS account share the local report library, regardless of which ChatGPT account is selected.

The official sign-in implementation is vendored, unmodified, under `vendor/siwc/src`; `UPSTREAM_COMMIT` pins its source. Its licence and third-party notices accompany it. This development prototype uses the **Sign-in with ChatGPT DevKit Noncommercial License v1.0**, whose definition is narrower than merely being free or nonprofit. Do not treat this preview as cleared for institutional/commercial distribution. Check that intended use fits, or obtain appropriate rights/reimplement against the documented protocol before distribution. No repository-wide licence has been added.

## Validation still requiring a person

A real user must sign in, authorize plan usage, and complete an assessment. Check that the account shows in ChatGPT usage settings, then restart Legible and reopen the saved report. Also check declined permission, cancellation, sign-out, an expired session, and an exhausted allowance with suitable test accounts. Automated local tests do not establish that OpenAI has admitted a particular account/client.

## Next milestones

- Add the other two independent readers, editor, reviewer, and background lectures.
- Evaluate prompts and score behaviour on representative papers.
- Add report export/import, account selection, and release installers.

Documentation: https://developers.openai.com/siwc/token-sharing-open-source
Upstream DevKit: https://github.com/openai/sign-in-with-chatgpt-devkit
