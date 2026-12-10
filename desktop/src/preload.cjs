const { contextBridge, ipcRenderer } = require("electron");
const methods = [
  "session",
  "profiles",
  "selectProfile",
  "signIn",
  "cancelSignIn",
  "disconnect",
  "models",
  "usage",
  "library",
  "analyse",
  "cancel",
];
contextBridge.exposeInMainWorld(
  "legible",
  Object.fromEntries(
    methods.map((name) => [
      name,
      async (...args) => {
        const r = await ipcRenderer.invoke("legible:" + name, ...args);
        if (!r.ok) throw new Error(r.error.message);
        return r.value;
      },
    ]),
  ),
);
