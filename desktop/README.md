# Legible desktop preview

This is the first desktop milestone: ChatGPT sign-in, PDF/text/LaTeX input, a single student reader, and a persistent local report library. The original website and Claude artifact remain in their existing folders.

## Run from source

With Node.js 22.12+ installed, from this directory:

```sh
npm ci
npm start
```

Choose **Continue with ChatGPT**, complete browser sign-in, and authorize use of your plan. Select an available model, load a paper, then choose **Assess readability**. Usage counts against the connected user's allowance. No owner API key is configured. Internet access and an eligible account are required.

`npm test` checks OAuth/identity validation, encrypted storage, account isolation, refresh rotation, streaming, report validation and library persistence with synthetic identities and mocked OpenAI endpoints. `npm run test:smoke` launches Electron with isolated temporary app data and verifies the signed-out interface plus text/PDF loading. `npm run package` creates an unsigned app for the current operating system under `releases/`. Distribution still needs platform signing/notarization and licence review.

## Storage and boundaries

Electron's `app.getPath('userData')` holds `library.json` and a separate `sign-in-v1/` credential directory. Credentials use OS-backed Electron safeStorage; insecure Linux basic_text storage is rejected. OAuth and inference stay in the main process; the sandboxed interface gets only a restricted bridge. External navigation is blocked. Paper text is sent directly from this computer to OpenAI, capped at 60,000 characters. Original papers are not saved by this preview; reports are saved in plaintext locally. All users of the same OS account share the local report library, regardless of which ChatGPT account is selected.

## Independent sign-in implementation

`src/auth/` implements the public SIWC protocol directly. The application no longer bundles or imports the Sign in with ChatGPT DevKit. JWT signature checks use the MIT-licensed `jose` library; OAuth HTTP, callback handling and Responses streaming use Node/Electron platform facilities. The build generates production dependency notices under `dist/third-party/` and starts from a clean `dist/` directory.

The implementation was written using the published protocol specification. This is not a claim of a formal clean-room process: the earlier prototype used the DevKit and its source had been inspected. No DevKit source is retained in the current tree; earlier Git commits still contain the historical prototype.

The new encrypted `sign-in-v1/accounts.enc` format does not import or inspect the previous DevKit credential store. Sign in afresh after upgrading. Previous credentials and your report library are left untouched. Any previous connection can be revoked in ChatGPT settings. Saved connections can be selected or added in the interface. Registration IDs are retained after logout; tokens are revoked and removed locally.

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

Live expiry/refresh, revoked consent, sign-out, and exhausted-allowance scenarios remain unverified with real accounts. Synthetic tests cover those protocol paths where described by the test suite. This successful connection does not establish eligibility for every user or workspace.

## Next milestones

- Add the other two independent readers, editor, reviewer, and background lectures.
- Evaluate prompts and score behaviour on representative papers.
- Add report export/import, account selection, and release installers.

Documentation: https://developers.openai.com/siwc/token-sharing-open-source
