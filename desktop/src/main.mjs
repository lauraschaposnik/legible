import { app, BrowserWindow, ipcMain, shell, safeStorage } from "electron";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { createConnection, CHATGPT_USAGE_URL } from "./auth/client.mjs";
import { prepareRequest, parseReport, instructions } from "./reader.mjs";
import { createLibrary } from "./library.mjs";
app.setName("Legible");
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(async () => {
    const root = app.getPath("userData");
    const library = createLibrary(root);
    const chatgpt = createConnection({
      storageDir: join(root, "sign-in-v1"),
      credentialEncryption: {
        id: "electron-safe-storage-v1",
        isAvailable: () =>
          safeStorage.isEncryptionAvailable() &&
          (process.platform !== "linux" ||
            safeStorage.getSelectedStorageBackend() !== "basic_text"),
        encrypt: (s) => safeStorage.encryptString(s),
        decrypt: (b) => safeStorage.decryptString(Buffer.from(b)),
      },
      openBrowser: async (url) => {
        const u = new URL(url);
        if (
          u.protocol !== "https:" ||
          !["auth.openai.com", "chatgpt.com"].includes(u.hostname)
        )
          throw new Error("Unexpected sign-in address.");
        await shell.openExternal(url);
      },
    });
    let win, active;
    const page = pathToFileURL(join(__dirname, "index.html")).href;
    function handle(name, fn) {
      ipcMain.handle("legible:" + name, async (event, ...args) => {
        if (
          event.sender !== win?.webContents ||
          event.senderFrame !== win.webContents.mainFrame ||
          event.senderFrame.url !== page
        )
          throw new Error("Untrusted request");
        try {
          return { ok: true, value: await fn(...args) };
        } catch (e) {
          return {
            ok: false,
            error: e.code
              ? { code: e.code, message: e.message }
              : { message: e.message || "The operation failed." },
          };
        }
      });
    }
    handle("session", () => chatgpt.getSession());
    handle("signIn", (_options) =>
      chatgpt.signIn({
        newProfile: _options?.newProfile === true,
        reconsent: _options?.reconsent === true,
      }),
    );
    handle("profiles", () => chatgpt.listProfiles());
    handle("selectProfile", (id) => chatgpt.selectProfile(id));
    handle("cancelSignIn", () => chatgpt.cancelSignIn());
    handle("disconnect", () => chatgpt.disconnect());
    handle("models", () => chatgpt.listModels());
    handle("usage", () => shell.openExternal(CHATGPT_USAGE_URL));
    handle("library", () => library.list());
    handle("cancel", () => active?.abort());
    handle("analyse", async (body) => {
      if (active) throw new Error("An assessment is already running.");
      const request = prepareRequest(body),
        controller = new AbortController();
      active = controller;
      try {
        const session = await chatgpt.getSession();
        if (!session.sharing)
          throw new Error(
            "Connect ChatGPT and approve use of your plan first.",
          );
        const models = await chatgpt.listModels({ signal: controller.signal });
        if (!models.some((m) => m.slug === request.model))
          throw new Error(
            "This model is no longer available. Reconnect to refresh the list.",
          );
        const result = await chatgpt.streamResponse({
          model: request.model,
          input: request.text,
          instructions,
          signal: controller.signal,
        });
        controller.signal.throwIfAborted();
        const report = parseReport(result.text);
        return await library.save({
          id: randomUUID(),
          date: new Date().toISOString(),
          title: request.title || "Untitled paper",
          model: request.model,
          audience: "Student",
          characters: request.text.length,
          report,
        });
      } finally {
        active = undefined;
      }
    });
    function open() {
      win = new BrowserWindow({
        width: 1160,
        height: 900,
        minWidth: 720,
        minHeight: 600,
        webPreferences: {
          preload: join(__dirname, "preload.cjs"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      win.webContents.on("will-navigate", (e) => e.preventDefault());
      win.webContents.session.setPermissionRequestHandler((_w, _p, callback) =>
        callback(false),
      );
      win.on("closed", () => {
        active?.abort();
        chatgpt.cancelSignIn();
        win = undefined;
      });
      win.loadURL(page);
    }
    open();
    app.on("activate", () => {
      if (!win) open();
    });
    app.on("second-instance", () => {
      win?.show();
      win?.focus();
    });
    app.on("window-all-closed", () => {
      if (process.platform !== "darwin") app.quit();
    });
  });
}
