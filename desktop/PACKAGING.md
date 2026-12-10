# Local platform previews — release approval required

These commands prepare local files only. They do not create a GitHub Release, upload artifacts, merge a branch, notarize an app, or use a signing certificate.

## Build

Use Node.js 22.12 or newer and `npm ci` in `desktop/`. Build Mac packages on macOS (Apple's `codesign` tool is required). Windows x64 can also be packaged on this Mac.

```sh
npm test
npm run test:smoke
npm run package:all
```

Individual targets:

```sh
npm run package:mac:arm64
npm run package:mac:x64
npm run package:windows
```

`npm run package` selects the current Node process's platform and architecture. On Apple Silicon running Intel Node through Rosetta, use the explicit `package:mac:arm64` command.

Outputs live in `releases/<version>/` (Git-ignored):

- `Legible-<version>-darwin-arm64.zip`: native Apple Silicon Mac application.
- `Legible-<version>-darwin-x64.zip`: Intel Mac application.
- `Legible-<version>-win32-x64.zip`: Windows x64 application folder. Extract the entire ZIP, then run `Legible.exe` inside the extracted folder. This is a portable folder, not a one-file setup installer; its DLLs and `resources` folder must remain beside the executable.
- Matching `.sha256` files and `<target>-checks.json` record archive hashes and structural checks. These files explicitly do not claim runtime testing.

Mac ZIPs retain the application bundle's executable permissions and framework symlinks. The local builds receive ad-hoc signatures so renamed Apple Silicon helpers and resources can load; they are **not Developer ID signed or notarized**. Windows previews are unsigned. Public distribution requires a separate approval and release process. Do not advise users to disable Gatekeeper or SmartScreen.

## What the build checks

The packager stages only the built interface, fonts, PDF assets, notices and pure-JavaScript `jose` authentication dependency. PDF.js runs in the sandboxed renderer, so its optional Node canvas/native library is excluded. Host-specific native modules, test fixtures, credentials, libraries and development tools must not enter the application payload.

Checks inspect the Mach-O or PE architecture, entry points, PDF assets, fonts, notices and application payload. The same application payload is used across platforms. The Windows build adds AIRSHIP Lab/Legible executable metadata. Suggested PDF filenames handle Windows reserved device names and invalid path characters.

## Runtime checks

Run the packaged smoke test on the **matching operating system**. This launches the actual application with a separate temporary profile containing synthetic reports, not the researcher's real connection or library:

```sh
# Apple Silicon Mac
npm run test:packaged -- releases/0.2.4/Legible-darwin-arm64/Legible.app/Contents/MacOS/Legible arm64

# Intel Mac (also runs through Rosetta on this Apple Silicon Mac)
npm run test:packaged -- releases/0.2.4/Legible-darwin-x64/Legible.app/Contents/MacOS/Legible x64

# Windows x64, PowerShell or Command Prompt
npm run test:packaged -- releases/0.2.4/Legible-win32-x64/Legible.exe x64
```

It checks startup, actual process architecture, PDF import, Unicode paths, library/report navigation, cached lectures, both PDF exports, Back, one window, packaged JWT dependency loading, session-only mode and report persistence after restarting. The save-dialog selection is automated; manually verify the real native dialog before release. No model inference or real sign-in occurs. Results are written under `review/` locally.

Session-only sign-in is the default on both operating systems. It keeps tokens and registrations in process memory, never reads old encrypted accounts, and never calls Keychain/OS credential storage. The user signs in again after quitting. Reports and lessons remain saved. Tests cover token refresh, disconnect and restart isolation without any filesystem or credential-store access.

Users who explicitly select **Remember sign-in on this computer** opt into OS-encrypted storage. Select it again after restarting to restore a saved connection. macOS may ask for Keychain access after changing an ad-hoc build. Cancelling access must not cause plaintext credential storage; switch back to session-only mode instead. Consistent distribution signing is still needed for smooth remembered-session upgrades. Never copy credentials between operating systems.

The source integration suite can also use a particular Electron runtime with the `LEGIBLE_ELECTRON` environment variable. Use the unmodified Electron runtime executable, not a packaged Legible executable, because this suite supplies its own temporary app entry point.

## Before approving a Windows release

A Mac cross-build cannot establish Windows runtime compatibility. On a Windows machine or approved hosted Windows runner:

1. Run `npm ci`, `npm test`, `npm run test:smoke`, `npm run package:windows` and the packaged smoke test above.
2. Verify browser sign-in returns through the loopback callback, consent works and a short synthetic assessment uses the connected account's allowance.
3. Restart and confirm default session-only sign-in is forgotten while the report remains. If the tester consents to remembered mode, verify Windows credential encryption and reconnection separately.
4. Exercise the actual file chooser, drag-and-drop, save/cancel/overwrite dialogs, clipboard and PDF viewing. Include folders with spaces and non-ASCII characters.
5. Verify that relaunching focuses one window, closing the last window exits, and the library survives restarting/upgrading.
6. Test a downloaded, extracted build on a clean machine; resolve signing/SmartScreen and installer packaging before calling it a public release.

Windows ARM64 is not included in this preview matrix. No claim of a real Windows test is made until it is actually run.

## Deferred distribution question

After the approved branch merge, ask: “Can we add a download link on GitHub so other researchers can easily install the app and use it with their own subscriptions?” Do not publish the previews or add download links before approval.

## Local validation on 10 December 2026

Version 0.2.4: all 30 unit tests and the source Electron integration suite passed. Packaged checks passed for native Apple Silicon and for Intel Mac running through Rosetta on this Mac, using session-only mode. They covered import, saved reports/lectures, PDF exports and restart. The Intel launch timeout was increased to 60 seconds to allow a cold Rosetta startup. Both Mac architecture headers and the Windows x64 PE header passed verification; all three packages contain identical application payloads. All ZIP CRCs and SHA-256 files matched, and extracting the Apple Silicon ZIP preserved its signatures and framework symlinks.

An earlier attempt to use the native preview's Keychain storage returned macOS `userCanceledErr`. The user declined Keychain access, so session-only authentication was added and made the default. No Keychain permission is needed in this mode. Real remembered-session access on this native preview and Windows runtime behavior remain unverified; there is no plaintext persistence fallback.

The native Apple Silicon 0.2.4 preview subsequently completed real browser sign-in and ChatGPT plan consent in session-only mode. The interface confirmed an active plan connection and loaded eight available models, with Remember sign-in unchecked. No Keychain access was used for this connection. This check did not run a new assessment or consume model inference allowance; native remembered-session storage and Windows runtime behavior remain unverified.
