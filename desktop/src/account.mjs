const $ = (id) => document.getElementById(id),
  api = window.legible;
export function setupAccount() {
  let sharing = false,
    busy = false,
    working = false,
    signingIn = false,
    loading = false,
    refreshTask = null,
    refreshQueued = false;
  const status = (s) => {
    $("accountStatus").textContent = s;
  };
  const selection = () => ({
    quickModel: $("quickModel").value,
    standardModel: $("standardModel").value,
  });
  function controls() {
    const blocked = busy || working || signingIn || loading;
    for (const id of ["go", "pGo"])
      $(id).disabled =
        blocked ||
        !sharing ||
        !selection().quickModel ||
        !selection().standardModel;
    for (const id of [
      "rememberSignIn",
      "profiles",
      "connect",
      "disconnect",
      "addAccount",
      "quickModel",
      "standardModel",
      "refreshModels",
      "file",
      "browse",
    ])
      $(id).disabled = blocked;
    $("cancel").hidden = !busy;
    $("pCancel").hidden = !busy;
  }
  function refresh() {
    if (refreshTask) {
      refreshQueued = true;
      return refreshTask;
    }
    refreshTask = (async () => {
      do {
        refreshQueued = false;
        await refreshAccount();
      } while (refreshQueued);
    })().finally(() => {
      refreshTask = null;
    });
    return refreshTask;
  }
  async function refreshAccount() {
    loading = true;
    controls();
    try {
      const s = await api.session();
      $("rememberSignIn").checked = s.rememberSignIn === true;
      sharing = s.sharing;
      busy = s.busy;
      $("profiles").replaceChildren();
      for (const p of await api.profiles()) {
        const o = new Option(
          `${p.identity?.email || p.label} (${p.label})`,
          p.id,
        );
        o.selected = p.id === s.profileId;
        $("profiles").append(o);
      }
      $("account").textContent =
        (s.identity?.email || s.profileLabel || "Not connected") +
        " · " +
        (sharing
          ? "Using your ChatGPT plan"
          : s.status === "connected"
            ? "Plan permission required"
            : s.status);
      $("connect").textContent =
        s.status === "connected"
          ? sharing
            ? "Reconnect ChatGPT"
            : "Enable ChatGPT plan usage"
          : "Continue with ChatGPT";
      $("disconnect").hidden = s.status !== "connected";
      if (!sharing) $("connection").open = true;
      const wanted = {};
      for (const id of ["quickModel", "standardModel"]) {
        wanted[id] = $(id).value || localStorage.getItem("legible:" + id);
        $(id).replaceChildren();
      }
      if (sharing) {
        const models = await api.models();
        for (const id of ["quickModel", "standardModel"]) {
          for (const m of models)
            $(id).append(new Option(m.displayName, m.slug));
          if (models.some((m) => m.slug === wanted[id]))
            $(id).value = wanted[id];
        }
        if (!models.length) status("No models are available for this account.");
      }
    } catch (e) {
      $("account").textContent = "Connection unavailable";
      status(e.message);
      $("connection").open = true;
    } finally {
      loading = false;
      controls();
    }
  }
  async function connect(newProfile = false) {
    signingIn = true;
    controls();
    $("cancelLogin").hidden = false;
    status("Complete sign-in and plan permission in your browser.");
    try {
      await api.signIn({
        newProfile,
        reconsent:
          !newProfile &&
          (await api.session()).status === "connected" &&
          !sharing,
      });
      status("Connection updated.");
      await refresh();
    } catch (e) {
      status(e.message);
      await refresh();
    } finally {
      signingIn = false;
      $("cancelLogin").hidden = true;
      controls();
    }
  }
  $("rememberSignIn").onchange = async () => {
    loading = true;
    controls();
    try {
      await api.storageMode($("rememberSignIn").checked);
      status(
        $("rememberSignIn").checked
          ? "Remembered sign-in uses secure OS storage. Existing saved connections appear here."
          : "Session-only sign-in: no Keychain access. Sign in again after quitting the app.",
      );
    } catch (e) {
      status(e.message);
    }
    await refresh();
  };
  $("connect").onclick = () => connect();
  $("addAccount").onclick = () => connect(true);
  $("cancelLogin").onclick = () =>
    api.cancelSignIn().catch((e) => status(e.message));
  $("disconnect").onclick = async () => {
    try {
      await api.disconnect();
    } catch (e) {
      status(e.message);
    }
    await refresh();
  };
  $("profiles").onchange = async () => {
    try {
      await api.selectProfile($("profiles").value);
    } catch (e) {
      status(e.message);
    }
    await refresh();
  };
  $("usage").onclick = () => api.usage().catch((e) => status(e.message));
  $("refreshModels").onclick = () => refresh();
  for (const id of ["quickModel", "standardModel"])
    $(id).onchange = () => {
      localStorage.setItem("legible:" + id, $(id).value);
      controls();
    };
  for (const id of ["cancel", "pCancel"])
    $(id).onclick = () => api.cancel().catch((e) => status(e.message));
  api.onEvent((e) => {
    if (e.kind === "busy") {
      busy = e.busy;
      controls();
    }
    if (e.kind === "account") refresh();
  });
  refresh();
  return {
    selection,
    controls,
    setWorking(value) {
      working = value;
      controls();
    },
    get blocked() {
      return busy || working || signingIn || loading;
    },
  };
}
