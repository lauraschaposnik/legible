const { contextBridge, ipcRenderer } = require("electron");
const methods = [
  "session",
  "storageMode",
  "profiles",
  "selectProfile",
  "signIn",
  "cancelSignIn",
  "disconnect",
  "models",
  "usage",
  "library",
  "remove",
  "copy",
  "exportPdf",
  "analyse",
  "lecture",
  "lab",
  "cancel",
];
contextBridge.exposeInMainWorld("legible", {
  ...Object.fromEntries(
    methods.map((name) => [
      name,
      async (...args) => {
        const r = await ipcRenderer.invoke("legible:" + name, ...args);
        if (!r.ok) throw new Error(r.error.message);
        return r.value;
      },
    ]),
  ),
  onEvent(callback) {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on("legible:event", listener);
    return () => ipcRenderer.removeListener("legible:event", listener);
  },
});
