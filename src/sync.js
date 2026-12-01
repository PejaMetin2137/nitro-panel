/* =========================================================================
   CHMURA (Supabase) – logowanie i synchronizacja między urządzeniami
   Cały stan aplikacji to jeden dokument JSON w tabeli app_state (jeden wiersz na użytkownika).
   Reguły bezpieczeństwa w bazie (RLS) pozwalają czytać i zapisywać tylko własny wiersz.
   ========================================================================= */
const SUPABASE_URL = "https://yaktzfvogxqdnhtplygq.supabase.co";
const SUPABASE_KEY = "sb_publishable_WABjWu5O0gTFcy14xU_Raw_lwAReI74";   // klucz publiczny – może być w kodzie strony
const CLOUD_META_KEY = "nitro-panel-cloud";

const cloud = { session: null, version: 0, dirty: false, status: "local", lastSync: "", timer: null, busy: false, error: "" };

/** ?lokalnie w adresie wyłącza chmurę (np. do testów). */
const cloudOn = () => !!(SUPABASE_URL && SUPABASE_KEY) && !/[?&]lokalnie/.test(location.search);

function loadCloudMeta() {
  try { Object.assign(cloud, JSON.parse(localStorage.getItem(CLOUD_META_KEY) || "{}")); } catch (_) {}
}
function saveCloudMeta() {
  try { localStorage.setItem(CLOUD_META_KEY, JSON.stringify({ session: cloud.session, version: cloud.version, dirty: cloud.dirty, lastSync: cloud.lastSync })); } catch (_) {}
}

function cloudStatusText() {
  if (!cloudOn()) return "Tryb lokalny";
  if (!cloud.session) return "Nie zalogowano";
  if (cloud.status === "busy") return "Zapisywanie…";
  if (cloud.status === "offline") return "Brak połączenia – zapiszę później";
  if (cloud.status === "error") return "Błąd synchronizacji: " + cloud.error;
  if (cloud.dirty) return "Zmiany czekają na zapis";
  return cloud.lastSync ? `Zsynchronizowano ${new Date(cloud.lastSync).toLocaleString("pl-PL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : "Połączono";
}
function renderSyncStatus() {
  const el = document.getElementById("syncStatus");
  if (!el) return;
  el.className = "sync " + (!cloudOn() || !cloud.session ? "" : cloud.status === "busy" || cloud.dirty ? "busy" : cloud.status === "ok" ? "ok" : "err");
  el.querySelector("span").textContent = cloudStatusText();
}
function setStatus(st, err) { cloud.status = st; cloud.error = err || ""; renderSyncStatus(); }

/* ---------- zapytania HTTP ---------- */
async function sbFetch(path, { method = "GET", body, auth = true, headers = {} } = {}) {
  const h = { apikey: SUPABASE_KEY, "Content-Type": "application/json", ...headers };
  if (auth) { await refreshIfNeeded(); h.Authorization = "Bearer " + cloud.session.access_token; }
  let res;
  try { res = await fetch(SUPABASE_URL + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch (e) { const err = new Error("Brak połączenia z internetem"); err.offline = true; throw err; }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
  if (!res.ok) {
    const msg = (data && (data.msg || data.message || data.error_description || data.error)) || ("HTTP " + res.status);
    const err = new Error(msg); err.status = res.status; throw err;
  }
  return data;
}
function setSession(d) {
  const prev = cloud.session || {};
  cloud.session = {
    access_token: d.access_token, refresh_token: d.refresh_token,
    expires_at: d.expires_at || Math.floor(Date.now() / 1000) + (d.expires_in || 3600),
    email: (d.user && d.user.email) || prev.email, user_id: (d.user && d.user.id) || prev.user_id
  };
  saveCloudMeta();
}
async function refreshIfNeeded() {
  if (!cloud.session) throw Object.assign(new Error("Nie zalogowano"), { status: 401 });
  if (cloud.session.expires_at - 60 > Date.now() / 1000) return;
  const d = await sbFetch("/auth/v1/token?grant_type=refresh_token", { method: "POST", auth: false, body: { refresh_token: cloud.session.refresh_token } });
  setSession(d);
}

/* ---------- odczyt / zapis ---------- */
async function cloudPull() {
  const rows = await sbFetch("/rest/v1/app_state?select=data,version,updated_at");
  return rows && rows[0] ? rows[0] : null;
}

/** Zapis z kontrolą wersji: jeśli w chmurze jest nowsza wersja (z innego urządzenia), nie nadpisujemy jej po cichu. */
async function cloudPush(force) {
  if (!cloud.session || cloud.busy) return;
  cloud.busy = true; setStatus("busy");
  try {
    const next = cloud.version + 1;
    const body = { data: state, version: next, updated_at: new Date().toISOString() };
    let rows;
    if (cloud.version === 0) {
      rows = await sbFetch("/rest/v1/app_state?on_conflict=user_id", { method: "POST", body: { ...body, user_id: cloud.session.user_id },
        headers: { Prefer: "return=representation" + (force ? ",resolution=merge-duplicates" : "") } });
    } else {
      const filter = force ? "" : `&version=eq.${cloud.version}`;
      rows = await sbFetch(`/rest/v1/app_state?user_id=eq.${cloud.session.user_id}${filter}`, { method: "PATCH", body, headers: { Prefer: "return=representation" } });
    }
    if (!rows || !rows.length) { cloud.busy = false; return handleConflict(); }
    cloud.version = rows[0].version; cloud.dirty = false; cloud.lastSync = new Date().toISOString();
    saveCloudMeta(); setStatus("ok");
  } catch (e) {
    if (e.status === 409) { cloud.busy = false; return handleConflict(); }
    if (e.status === 401) { cloud.busy = false; return showLogin("Sesja wygasła – zaloguj się ponownie."); }
    setStatus(e.offline ? "offline" : "error", e.message);
  } finally { cloud.busy = false; renderSyncStatus(); }
}

async function handleConflict() {
  setStatus("busy");
  let remote;
  try { remote = await cloudPull(); } catch (e) { return setStatus("error", e.message); }
  const when = remote ? new Date(remote.updated_at).toLocaleString("pl-PL") : "";
  const k = await ask("Nowsze dane w chmurze",
    `Na innym urządzeniu zapisano zmiany (${when}), a tutaj też masz niezapisane zmiany.\nKtóre dane zachować?`,
    [{ key: "remote", label: "Wczytaj z chmury", variant: "ghost" }, { key: "local", label: "Zachowaj te tutaj" }]);
  if (k === "local") { cloud.version = remote ? remote.version : 0; saveCloudMeta(); return cloudPush(true); }
  if (remote) applyRemote(remote); else setStatus("ok");
}

function applyRemote(remote) {
  try { state = normalize(remote.data); }
  catch (e) { return setStatus("error", "uszkodzone dane w chmurze"); }
  cloud.version = remote.version; cloud.dirty = false; cloud.lastSync = new Date().toISOString();
  saveLocal(); saveCloudMeta();
  try { ui.unlocked = !!state.settings.loanPass && sessionStorage.getItem("nitro-unlocked") === state.settings.loanPass; } catch (_) {}
  applyTheme(); refreshDatalists(); go(); setStatus("ok");
}

/** Wywoływane przy każdym zapisie: oznacz zmiany i wyślij po chwili (zbiera kilka zmian w jeden zapis). */
function scheduleSync() {
  if (!cloudOn() || !cloud.session) return;
  cloud.dirty = true; saveCloudMeta(); renderSyncStatus();
  clearTimeout(cloud.timer);
  cloud.timer = setTimeout(() => cloudPush(), 1500);
}

/** Po powrocie do aplikacji / na start: pobierz nowsze dane, wyślij zaległe. */
async function cloudCheck() {
  if (!cloudOn() || !cloud.session || cloud.busy) return;
  try {
    setStatus("busy");
    const remote = await cloudPull();
    if (!remote) { if (state.transactions.length || state.moves.length) return cloudPush(); return setStatus("ok"); }
    if (remote.version > cloud.version) {
      if (cloud.dirty) return handleConflict();
      return applyRemote(remote);
    }
    if (cloud.dirty) return cloudPush();
    cloud.lastSync = new Date().toISOString(); saveCloudMeta(); setStatus("ok");
  } catch (e) {
    if (e.status === 401) return showLogin("Sesja wygasła – zaloguj się ponownie.");
    setStatus(e.offline ? "offline" : "error", e.message);
  }
}
function cloudSyncNow() { if (cloud.dirty) cloudPush(); else cloudCheck(); }

/* ---------- logowanie ---------- */
function showLogin(message) {
  document.querySelector(".login")?.remove();
  const box = document.createElement("div");
  box.className = "login";
  box.innerHTML = `<form class="card" autocomplete="on">
      <div class="brand"><div class="logo">N</div><div><b>Nitro Panel</b><small>sklep · finanse · budżet</small></div></div>
      <div class="stack" style="gap:12px">
        <label class="f">E-mail<input type="email" name="email" autocomplete="username" value="${esc((cloud.session && cloud.session.email) || "")}" required></label>
        <label class="f">Hasło<input type="password" name="password" autocomplete="current-password" required></label>
        <button class="btn block" type="submit">Zaloguj</button>
      </div>
      <div class="err">${esc(message || "")}</div>
    </form>`;
  document.body.appendChild(box);
  const f = box.querySelector("form");
  (f.elements.email.value ? f.elements.password : f.elements.email).focus();
  f.addEventListener("submit", async e => {
    e.preventDefault();
    const err = box.querySelector(".err");
    err.textContent = "Logowanie…";
    try {
      const d = await sbFetch("/auth/v1/token?grant_type=password", { method: "POST", auth: false, body: { email: f.elements.email.value.trim(), password: f.elements.password.value } });
      const sameUser = cloud.session && cloud.session.user_id === d.user.id;
      setSession(d);
      if (!sameUser) { cloud.version = 0; cloud.dirty = false; }
      box.remove();
      if (!state) startApp();
      await cloudCheck();
      if (!sameUser && cloud.version === 0 && (state.transactions.length || state.moves.length)) toast("Zalogowano – Twoje dane zostaną zapisane w chmurze");
      else toast("Zalogowano");
    } catch (ex) {
      err.textContent = ex.offline ? "Brak połączenia z internetem." : /invalid/i.test(ex.message) ? "Nieprawidłowy e-mail lub hasło." : ex.message;
    }
  });
}

async function cloudLogout() {
  const k = await ask("Wylogowanie", cloud.dirty
    ? "Masz zmiany, które jeszcze nie trafiły do chmury. Wylogować mimo to? Dane z tego urządzenia zostaną usunięte."
    : "Wylogować? Dane zostaną usunięte z tego urządzenia (w chmurze zostają).",
    [{ key: "no", label: "Anuluj", variant: "ghost" }, { key: "yes", label: "Wyloguj", variant: "danger" }]);
  if (k !== "yes") return;
  try { await sbFetch("/auth/v1/logout", { method: "POST" }); } catch (_) {}
  try { localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(CLOUD_META_KEY); sessionStorage.clear(); } catch (_) {}
  location.reload();
}

/* ---------- start ---------- */
function cloudBoot() {
  if (!cloudOn()) { startApp(); renderSyncStatus(); return; }
  loadCloudMeta();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") cloudCheck(); });
  window.addEventListener("online", () => cloudSyncNow());
  setInterval(() => { if (document.visibilityState === "visible" && !cloud.dirty) cloudCheck(); }, 60000);
  if (!cloud.session) { showLogin(); renderSyncStatus(); return; }
  startApp();
  renderSyncStatus();
  cloudCheck();
}
