import {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  safeStorage,
  clipboard,
  dialog,
  Menu,
} from "electron";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pdfFileName } from "./filenames.mjs";
import { pathToFileURL } from "node:url";
import { createConnection, CHATGPT_USAGE_URL } from "./auth/client.mjs";
import { createAssessmentService } from "./assessment.mjs";
import { createLibrary } from "./library.mjs";
app.setName("Legible");
// Honour an explicit profile directory for isolated QA and separate local profiles.
const dataDirectory = app.commandLine.getSwitchValue("user-data-dir");
if (dataDirectory) app.setPath("userData", resolve(dataDirectory));
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(async () => {
    const root = app.getPath("userData");
    const library = createLibrary(root);
    const makeConnection = (sessionOnly) =>
      createConnection({
        sessionOnly,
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
    // Session-only is the default: no Keychain/OS credential access on startup.
    const sessionConnection = makeConnection(true);
    let savedConnection,
      rememberSignIn = false,
      chatgpt = sessionConnection;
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
      connection: {
        getSession: (...args) => chatgpt.getSession(...args),
        listModels: (...args) => chatgpt.listModels(...args),
        streamResponse: (...args) => chatgpt.streamResponse(...args),
      },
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
      rememberSignIn,
    }));
    handle("storageMode", (remember) =>
      changeAccount(async () => {
        chatgpt.cancelSignIn();
        rememberSignIn = remember === true;
        chatgpt = rememberSignIn
          ? (savedConnection ??= makeConnection(false))
          : sessionConnection;
      }),
    );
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
    handle("lab", () => shell.openExternal("https://airship-lab.github.io/"));
    let exporting = false;
    handle("exportPdf", async ({ kind, name } = {}) => {
      idle();
      if (exporting) throw new Error("A PDF download is already in progress.");
      if (!["report", "lectures"].includes(kind))
        throw new Error("Choose a report or background course.");
      const hash = new URL(primary.webContents.getURL()).hash;
      if (
        kind === "report"
          ? !hash.startsWith("#report?")
          : !hash.startsWith("#primer-")
      )
        throw new Error("Open the page you want to download first.");
      exporting = true;
      try {
        const { canceled, filePath } = await dialog.showSaveDialog(primary, {
          title: "Download PDF",
          defaultPath: pdfFileName(name),
          filters: [{ name: "PDF document", extensions: ["pdf"] }],
        });
        if (canceled || !filePath) return { saved: false };
        const pdf = await primary.webContents.printToPDF({
          pageSize: "A4",
          printBackground: true,
          margins: { top: 0.6, bottom: 0.65, left: 0.55, right: 0.55 },
          displayHeaderFooter: true,
          headerTemplate: "<div></div>",
          footerTemplate:
            '<div style="font-size:9px;width:100%;text-align:center;color:#666">Legible · <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
        });
        await writeFile(filePath, pdf);
        return { saved: true };
      } finally {
        exporting = false;
      }
    });
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
        { label: "File", submenu: [{ role: "close" }] },
        { role: "editMenu" },
        {
          label: "View",
          submenu: [
            { role: "resetZoom" },
            { role: "zoomIn" },
            { role: "zoomOut" },
          ],
        },
      ]),
    );
    function open(hash = "") {
      if (primary && !primary.isDestroyed()) {
        if (primary.isMinimized()) primary.restore();
        primary.show();
        primary.focus();
        return primary;
      }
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
    app.on("activate", () => open());
    app.on("second-instance", () => open());
    app.on("window-all-closed", () => {
      if (process.platform !== "darwin") app.quit();
    });
  });
}
