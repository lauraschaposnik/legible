import {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  safeStorage,
  clipboard,
} from "electron";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createConnection, CHATGPT_USAGE_URL } from "./auth/client.mjs";
import { createAssessmentService } from "./assessment.mjs";
import { AUD } from "./prompts.mjs";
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
    const windows = new Set();
    let primary;
    const page = pathToFileURL(join(__dirname, "index.html")).href;
    const trusted = (url) =>
      typeof url === "string" && url.split("#")[0] === page;
    function broadcast(event) {
      for (const w of windows)
        if (!w.isDestroyed()) w.webContents.send("legible:event", event);
    }
    const service = createAssessmentService({
      connection: chatgpt,
      library,
      notify: broadcast,
    });
    function handle(name, fn) {
      ipcMain.handle("legible:" + name, async (event, ...args) => {
        const w = BrowserWindow.fromWebContents(event.sender);
        if (
          !windows.has(w) ||
          event.senderFrame !== w.webContents.mainFrame ||
          !trusted(event.senderFrame.url)
        )
          throw new Error("Untrusted request");
        try {
          return { ok: true, value: await fn(...args) };
        } catch (e) {
          return {
            ok: false,
            error: {
              code: e.code,
              message: e.message || "The operation failed.",
            },
          };
        }
      });
    }
    const idle = () => {
      if (service.busy)
        throw new Error(
          "Wait for the panel or course to finish, or cancel it first.",
        );
    };
    async function changeAccount(fn) {
      idle();
      try {
        return await fn();
      } finally {
        broadcast({ kind: "account" });
      }
    }
    handle("session", async () => ({
      ...(await chatgpt.getSession()),
      busy: service.busy,
    }));
    handle("signIn", (options) =>
      changeAccount(() =>
        chatgpt.signIn({
          newProfile: options?.newProfile === true,
          reconsent: options?.reconsent === true,
        }),
      ),
    );
    handle("profiles", () => chatgpt.listProfiles());
    handle("selectProfile", (id) =>
      changeAccount(() => chatgpt.selectProfile(id)),
    );
    handle("cancelSignIn", () => chatgpt.cancelSignIn());
    handle("disconnect", () => changeAccount(() => chatgpt.disconnect()));
    handle("models", () => chatgpt.listModels());
    handle("usage", () => shell.openExternal(CHATGPT_USAGE_URL));
    handle("library", () => library.list());
    handle("remove", (id) => {
      idle();
      if (typeof id !== "string") throw new Error("Invalid report.");
      return library.remove(id).then((value) => {
        broadcast({ kind: "library" });
        return value;
      });
    });
    handle("copy", (text) => {
      if (typeof text !== "string" || text.length > 100000)
        throw new Error("Invalid summary.");
      clipboard.writeText(text);
    });
    handle("cancel", () => service.cancel());
    handle("analyse", (body) => service.analyse(body));
    handle("lecture", (body) => service.lecture(body));
    handle("openPrimer", async ({ id, audience }) => {
      if (
        !AUD.some((a) => a.k === audience) ||
        (id !== "sample" && !(await library.get(id)))
      )
        throw new Error("Choose a saved paper.");
      open("#primer-" + audience + "?paper=" + encodeURIComponent(id));
    });
    handle("lab", () => shell.openExternal("https://airship-lab.github.io/"));
    function open(hash = "") {
      const w = new BrowserWindow({
        width: 1160,
        height: 900,
        minWidth: 620,
        minHeight: 600,
        webPreferences: {
          preload: join(__dirname, "preload.cjs"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      windows.add(w);
      if (!primary) primary = w;
      w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      w.webContents.on("will-navigate", (e, url) => {
        if (!trusted(url)) e.preventDefault();
      });
      w.webContents.session.setPermissionRequestHandler((_w, _p, callback) =>
        callback(false),
      );
      w.on("closed", () => {
        windows.delete(w);
        if (primary === w) primary = [...windows][0];
        if (!windows.size) {
          service.cancel();
          chatgpt.cancelSignIn();
        }
      });
      w.loadURL(page + hash);
      return w;
    }
    open();
    app.on("activate", () => {
      if (!windows.size) open();
    });
    app.on("second-instance", () => {
      primary?.show();
      primary?.focus();
    });
    app.on("window-all-closed", () => {
      if (process.platform !== "darwin") app.quit();
    });
  });
}
