"use strict";
/* =========================================================================
   STAN APLIKACJI I ZAPIS
   ========================================================================= */
const STORAGE_KEY = "nitro-panel-v2";
let state;                       // wszystkie dane (zapisywane w przeglądarce)
const DEFAULT_CATEGORIES = [
  ["Zakupy spożywcze", "Sklepy", "exp"], ["Drogeria", "Sklepy", "exp"], ["Apteka", "Sklepy", "exp"], ["Dom i wyposażenie", "Sklepy", "exp"],
  ["Restauracje i fast food", "Jedzenie na mieście", "exp"], ["Mieszkanie (czynsz)", "Dom", "exp"], ["Rachunki i internet", "Dom", "exp"],
  ["Paliwo", "Transport", "exp"], ["Parking i mandaty", "Transport", "exp"], ["Serwis i części", "Transport", "exp"],
  ["Lekarze i terapia", "Zdrowie i uroda", "exp"], ["Fryzjer", "Zdrowie i uroda", "exp"], ["Sport", "Zdrowie i uroda", "exp"],
  ["Ubrania i buty", "Osobiste", "exp"], ["Elektronika", "Osobiste", "exp"], ["Perfumy, zegarki i biżuteria", "Osobiste", "exp"],
  ["Gry i rozrywka", "Osobiste", "exp"], ["Inne osobiste", "Osobiste", "exp"], ["Subskrypcje", "Subskrypcje", "exp"],
  ["Nikotyna", "Używki", "exp"], ["Kotki", "Zwierzęta", "exp"],
  ["Wydatki na rodzinę", "Rodzina", "exp"], ["Wydatki za Dinkę", "Rodzina", "exp"], ["Prezenty dla Dinki", "Rodzina", "exp"],
  ["Wsparcie od rodziny", "Rodzina", "inc"], ["Zwrot od Dinki", "Rodzina", "inc"],
  ["Zakup towaru LEGO", "Biznes", "exp"], ["Części i braki", "Biznes", "exp"], ["Wysyłki", "Biznes", "exp"],
  ["Opłaty, materiały i magazyn", "Biznes", "exp"], ["Strona i narzędzia", "Biznes", "exp"], ["Sprzedaż LEGO", "Biznes", "inc"],
  ["Sprzedaż rzeczy", "Biznes", "inc"], ["Wynagrodzenie", "Praca", "inc"], ["Raty kredytów", "Finanse", "exp"],
  ["Opłaty bankowe", "Finanse", "exp"], ["Bonusy i odsetki", "Finanse", "inc"], ["Zwroty", "Inne", "inc"], ["Inne przychody", "Inne", "inc"],
  ["Wpłata na oszczędności", "Transfery", "trans"], ["Wypłata z oszczędności", "Transfery", "trans"], ["Kredyt / pożyczka", "Transfery", "trans"],
  ["Przelew wewnętrzny", "Transfery", "trans"], ["Marek – rozliczenie", "Transfery", "trans"]
];
const ui = { page: "pulpit", sort: {}, filters: {}, month: {} };   // stan widoku (niezapisywany)

function emptyState() {
  return {
    app: "nitro-panel", version: 2,
    settings: { theme: "auto", accent: "green", dinkaName: "Dinka", lastBackup: "", dinkaExpCat: "Wydatki za Dinkę", dinkaPayCat: "Zwrot od Dinki",
                navClosed: {}, loanPass: "" },
    groupColors: {}, mixMeta: { instrMix: { cost: 0 }, boxMix: { cost: 0 } }, shopExpenses: [],
    categories: DEFAULT_CATEGORIES.map(([name, group, kind]) => ({ name, group, kind })), accounts: [{ name: "Konto", start: 0 }], transactions: [], budgets: {},
    assets: [], loans: [], dinka: [], deposit: { start: 0, entries: [] },
    legoEarnings: [], legoInvest: [], legoAdjustments: [],
    catalog: [], moves: [], listings: [], sold: [],
    bigOrder: [], figMix: [], instrMix: [], boxMix: [], cobi: [], homeItems: []
  };
}

/** Uzupełnia brakujące pola (np. w starszym lub ręcznie zmienionym pliku). */
function normalize(s) {
  if (!s || typeof s !== "object" || !Array.isArray(s.transactions)) throw new Error("To nie jest plik z danymi Nitro Panel.");
  const base = emptyState();
  const out = Object.assign(base, s);
  out.settings = Object.assign(emptyState().settings, s.settings || {});
  out.deposit = Object.assign({ start: 0, entries: [] }, s.deposit || {});
  for (const k of ["categories", "accounts", "transactions", "assets", "loans", "dinka", "legoEarnings", "legoInvest",
                   "legoAdjustments", "catalog", "moves", "listings", "sold", "bigOrder", "figMix", "instrMix", "boxMix", "shopExpenses", "cobi", "homeItems"]) {
    if (!Array.isArray(out[k])) out[k] = [];
  }
  if (!out.accounts.length) out.accounts = [{ name: "Konto", start: 0 }];
  if (!out.budgets || typeof out.budgets !== "object") out.budgets = {};
  if (!out.groupColors || typeof out.groupColors !== "object") out.groupColors = {};
  out.mixMeta = Object.assign({ instrMix: { cost: 0 }, boxMix: { cost: 0 } }, out.mixMeta || {});
  out.settings.navClosed = out.settings.navClosed || {};
  // starsze pliki: oferty miały BL/wystawione zamiast linków
  for (const l of out.listings) { for (const k of ["linkBL", "linkVinted", "linkOLX"]) if (l[k] === undefined) l[k] = ""; }
  // każda kategoria użyta w transakcjach musi istnieć
  for (const t of out.transactions) {
    if (!out.categories.some(c => c.name === t.category)) out.categories.push({ name: t.category, group: "Inne", kind: t.amount >= 0 ? "inc" : "exp" });
    if (!out.accounts.some(a => a.name === t.account)) out.accounts.push({ name: t.account, start: 0 });
  }
  return out;
}

function load() {
  let raw = null;
  try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) { storageBroken = true; }
  if (!raw) return emptyState();
  try { return normalize(JSON.parse(raw)); }
  catch (e) {
    try { localStorage.setItem(STORAGE_KEY + "-uszkodzone-" + Date.now(), raw); } catch (_) {}
    setTimeout(() => alert("Nie udało się odczytać zapisanych danych. Kopia została odłożona – zaimportuj ostatni eksport JSON."), 50);
    return emptyState();
  }
}

let storageBroken = false;
function saveLocal() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); storageBroken = false; }
  catch (e) { storageBroken = true; }
}
function save() {
  saveLocal();
  if (typeof scheduleSync === "function") scheduleSync();
}

/** Zapis + odświeżenie widoku + komunikat. Wywołuj po każdej zmianie danych. */
function commit(message) {
  save();
  refresh();
  if (message) toast(message);
}

/* =========================================================================
   NARZĘDZIA
   ========================================================================= */
const $ = sel => document.querySelector(sel);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = new Intl.NumberFormat("pl-PL", { style: "currency", currency: "PLN" });
const intFmt = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 2 });
const fmt = v => money.format(v || 0);
const fmtS = v => (v > 0 ? "+" : "") + money.format(v || 0);
const fmtN = v => intFmt.format(v || 0);
const sign = v => v > 0.004 ? "pos" : v < -0.004 ? "neg" : "muted";
const sum = (arr, f) => arr.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const round2 = v => Math.round(v * 100) / 100;
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const monthOf = d => (d || "").slice(0, 7);
const thisMonth = () => monthOf(today());
const dateLabel = d => d ? d.split("-").reverse().join(".") : "—";
const pct = (a, b) => b ? a / b * 100 : 0;
/** Polska odmiana: plural(4, "kredyt", "kredyty", "kredytów") → "4 kredyty". */
const plural = (n, one, few, many) => {
  const a = Math.abs(n) % 100, b = a % 10;
  return `${n} ${n === 1 ? one : (b >= 2 && b <= 4 && (a < 12 || a > 14)) ? few : many}`;
};

function monthLabel(key, short) {
  if (!key) return "—";
  const [y, m] = key.split("-").map(Number);
  const s = new Date(y, m - 1, 1).toLocaleDateString("pl-PL", { month: short ? "short" : "long", year: "numeric" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function addMonths(dateIso, n) {
  const [y, m, d] = dateIso.split("-").map(Number);
  const dt = new Date(y, m - 1 + n, 1);
  const last = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
  dt.setDate(Math.min(d, last));
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

/** "1 234,50 zł" / "12.5" / "-30" → liczba; null gdy niepoprawne. */
function parseMoney(text, allowNegative) {
  const s = String(text ?? "").replace(/\s| |zł|pln/gi, "").replace(",", ".");
  if (!/^[-+]?\d+(\.\d{1,2})?$/.test(s)) return null;
  const v = Number(s);
  if (!allowNegative && v < 0) return null;
  return v;
}

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove("show"), 2400);
}

function download(name, content, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

/** Eksport dowolnej tabeli do CSV (separator ; – polski Excel). */
function exportCsv(name, columns, rows) {
  const q = v => { v = String(v ?? ""); return /[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  const val = (c, r) => {
    const v = c.get ? c.get(r) : r[c.key];
    if (typeof v === "number") return String(round2(v)).replace(".", ",");
    if (typeof v === "boolean") return v ? "TAK" : "NIE";
    if (c.type === "date") return dateLabel(v);
    return v;
  };
  const cols = columns.filter(c => c.label && c.type !== "actions");
  const lines = [cols.map(c => q(c.label)).join(";"), ...rows.map(r => cols.map(c => q(val(c, r))).join(";"))];
  download(`${name}_${today()}.csv`, "﻿" + lines.join("\r\n"), "text/csv;charset=utf-8");
}

const ICON = {
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  del: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>',
  sell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>'
};
const ibtn = (act, id, icon, title, danger) =>
  `<button class="ibtn${danger ? " danger" : ""}" data-act="${act}" data-id="${esc(id)}" title="${esc(title)}">${ICON[icon]}</button>`;
const btn = (act, label, variant = "", extra = "") =>
  `<button class="btn ${variant}" data-act="${act}" ${extra} title="${esc(label)}">${esc(label)}</button>`;

/* =========================================================================
   OBLICZENIA WSPÓLNE
   ========================================================================= */
const catOf = name => state.categories.find(c => c.name === name) || { name, group: "Inne", kind: "exp" };
const kindOf = t => catOf(t.category).kind === "trans" ? "trans" : (t.amount >= 0 ? "inc" : "exp");

/** Kolor kategorii: własny albo kolor jej grupy. */
const catColor = name => { const c = catOf(name); return c.color || state.groupColors[c.group] || ""; };
const groupColor = g => state.groupColors[g] || "";
const colorStyle = col => col ? `style="--c:${esc(col)}"` : "";
const catTag = name => `<span class="tag" ${colorStyle(catColor(name))}>${esc(name)}</span>`;

/* Prywatność: kredyty i „prywatne” kategorie ukryte, dopóki nie podasz hasła. */
const isLocked = () => !!state.settings.loanPass && !ui.unlocked;
const isPrivateCat = name => !!catOf(name).private;
const hideTx = t => isLocked() && isPrivateCat(t.category);
const MASK = '<span class="masked">••••••</span>';
const maskMoney = (v, f = fmt) => isLocked() ? `<span class="masked">${f(v).replace(/\d/g, "8")}</span>` : f(v);
async function sha256(text) {
  if (window.crypto && crypto.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("nitro:" + text));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
  }
  let h = 0; for (const ch of "nitro:" + text) h = (h * 31 + ch.charCodeAt(0)) | 0;   // awaryjnie
  return "x" + h;
}
async function unlockLoans(password) {
  if (await sha256(password) !== state.settings.loanPass) return false;
  ui.unlocked = true;
  try { sessionStorage.setItem("nitro-unlocked", state.settings.loanPass); } catch (_) {}
  return true;
}
function lockLoans() { ui.unlocked = false; try { sessionStorage.removeItem("nitro-unlocked"); } catch (_) {} refresh(); toast("Kredyty ukryte"); }

/** Przychody / wydatki / bilans – transfery (np. lokata) nie są liczone. */
function totals(list) {
  let inc = 0, exp = 0, trans = 0;
  for (const t of list) {
    const k = kindOf(t);
    if (k === "trans") trans += t.amount;
    else if (t.amount >= 0) inc += t.amount; else exp -= t.amount;
  }
  return { inc, exp, net: inc - exp, trans };
}
const accountBalance = a => a.start + sum(state.transactions.filter(t => t.account === a.name), t => t.amount);
const accountsTotal = () => sum(state.accounts, accountBalance);
const depositBalance = () => state.deposit.start + sum(state.deposit.entries, e => e.amount);
const dinkaBalance = () => sum(state.dinka, d => d.kind === "pay" ? -d.amount : d.amount);
const legoBalance = () => sum(state.legoEarnings, e => e.amount) - sum(state.legoInvest, e => e.amount) + sum(state.legoAdjustments, e => e.amount);
const loanLeft = l => sum(l.installments.filter(i => !i.paid), i => i.amount);
const loansLeft = () => sum(state.loans, loanLeft);
const months = list => [...new Set(list.map(t => monthOf(t.date)).filter(Boolean))].sort().reverse();
const catalogName = code => (state.catalog.find(c => String(c.code).toLowerCase() === String(code).toLowerCase()) || {}).name || "";
const itemKind = code => /^n\/a$/i.test(code) ? "Inne" : /^sw/i.test(String(code)) ? "Minifigurka" : /^\d/.test(String(code)) ? "Zestaw" : "Inne";
const normCode = c => { c = String(c ?? "").trim(); return /^[a-z]/i.test(c) ? c.toLowerCase() : c; };

/** Magazyn liczony z Ruchu (jak arkusz „Stan”). */
function stock() {
  const map = new Map();
  for (const m of state.moves) {
    const key = normCode(m.code);
    const s = map.get(key) || { code: key, bought: 0, soldQty: 0, spent: 0, earned: 0 };
    if (m.type === "Kupno") { s.bought += m.qty; s.spent += m.qty * m.price; }
    else { s.soldQty += m.qty; s.earned += m.qty * m.price; }
    map.set(key, s);
  }
  for (const c of state.catalog) {             // ręczna korekta stanu z katalogu
    if (!c.stockAdj) continue;
    const key = normCode(c.code);
    if (!map.has(key)) map.set(key, { code: key, bought: 0, soldQty: 0, spent: 0, earned: 0 });
  }
  for (const c of state.catalog) {             // ręcznie wpisany zysk
    if (typeof c.profitManual !== "number") continue;
    const key = normCode(c.code);
    if (!map.has(key)) map.set(key, { code: key, bought: 0, soldQty: 0, spent: 0, earned: 0 });
  }
  const adj = new Map(state.catalog.filter(c => c.stockAdj).map(c => [normCode(c.code), c.stockAdj]));
  const unitVal = new Map(state.catalog.filter(c => c.unitValue > 0).map(c => [normCode(c.code), c.unitValue]));
  const profitMan = new Map(state.catalog.filter(c => typeof c.profitManual === "number").map(c => [normCode(c.code), c.profitManual]));
  return [...map.values()].map(s => {
    const a = adj.get(s.code) || 0;
    const qty = s.bought - s.soldQty + a;
    // Zysk liczony tylko ze SPRZEDANYCH sztuk: przychód − (sprzedane szt. × średni koszt zakupu sztuki).
    // Towar, który jeszcze leży, nie jest stratą – to „wartość magazynu” (szt. na stanie × średni koszt).
    const avgCost = s.bought > 0 ? s.spent / s.bought : 0;
    const soldCost = s.soldQty * avgCost;
    // Wartość stanu: ręcznie wpisana wartość sztuki (Magazyn → ołówek) albo średni koszt zakupu
    const uv = unitVal.get(s.code);
    // Zysk można też wpisać ręcznie (Magazyn → klik w zysk) – np. gdy „sprzedaż” była tylko poprawką stanu
    const pm = profitMan.get(s.code);
    const profitAuto = s.soldQty > 0 ? s.earned - soldCost : 0;
    return { ...s, id: s.code, name: catalogName(s.code), kind: itemKind(s.code), adj: a, qty, avgCost, soldCost,
             profit: pm !== undefined ? pm : profitAuto, profitAuto, profitManual: pm !== undefined, stockValue: Math.max(qty, 0) * (uv || avgCost), valueManual: !!uv,
             noCost: s.soldQty > 0 && !s.bought };
  });
}

/* =========================================================================
   TABELA – jeden komponent dla wszystkich list w aplikacji
   kolumna: { key, label, type: text|money|signed|num|date|bool|toggle|tag|html, get(row), cls(row), sub(row), width }
   ========================================================================= */
function cellValue(c, r) { return c.get ? c.get(r) : r[c.key]; }

function renderTable(id, columns, rows, opt = {}) {
  const s = ui.sort[id] || opt.sort;
  if (s) {
    const col = columns.find(c => c.key === s.key);
    if (col) {
      rows = [...rows].sort((a, b) => {
        const sv = r => col.sortVal ? col.sortVal(r) : (col.type === "html" && col.key in r) ? r[col.key] : cellValue(col, r);
        let x = sv(a), y = sv(b);
        let res = (typeof x === "number" || typeof y === "number") ? (x || 0) - (y || 0)
                : String(x ?? "").localeCompare(String(y ?? ""), "pl", { numeric: true });
        if (!res && a.lp !== undefined) res = (a.lp || 0) - (b.lp || 0);   // przy remisie: kolejność wpisu
        return res * s.dir;
      });
    }
  }
  const head = columns.map(c => {
    const align = ["money", "signed", "num"].includes(c.type) ? " r" : ["bool", "toggle"].includes(c.type) ? " c" : "";
    const arrow = s && s.key === c.key ? `<span class="arr">${s.dir > 0 ? "▲" : "▼"}</span>` : "";
    const sortable = c.type !== "actions" && c.sort !== false;
    return `<th class="${sortable ? "sortable" : ""}${align}" ${c.width ? `style="width:${c.width}"` : ""} ${sortable ? `data-act="sort" data-table="${id}" data-key="${c.key}"` : ""}>${esc(c.label || "")}${arrow}</th>`;
  }).join("");

  const cell = (c, r) => {
    const v = cellValue(c, r);
    const extra = c.cls ? " " + c.cls(r) : "";
    const sub = c.sub ? `<span class="sub">${esc(c.sub(r) || "")}</span>` : "";
    switch (c.type) {
      case "money":  return `<td class="r${extra}">${v === null || v === undefined || v === "" ? "—" : fmt(v)}</td>`;
      case "signed": return `<td class="r strong ${sign(v)}${extra}">${fmtS(v)}</td>`;
      case "num":    return `<td class="r${extra}">${fmtN(v)}</td>`;
      case "date":   return `<td class="${extra}">${dateLabel(v)}</td>`;
      case "bool":   return `<td class="c">${v ? '<span class="pos">✓</span>' : '<span class="muted">—</span>'}</td>`;
      case "toggle": return `<td class="c"><input type="checkbox" data-act="${c.act || "toggle"}" data-id="${esc(r.id)}" data-key="${c.key}" ${v ? "checked" : ""}></td>`;
      case "tag":    return `<td>${v ? `<span class="tag ${c.tagCls ? c.tagCls(r) : ""}" ${c.color ? colorStyle(c.color(r)) : ""}>${esc(v)}</span>` : ""}${sub}</td>`;
      case "html":   return `<td class="${extra}">${v ?? ""}</td>`;
      case "actions":return `<td class="r"><div class="actions">${c.render(r)}</div></td>`;
      default:       return `<td class="${extra}">${c.strong ? `<span class="strong">${esc(v)}</span>` : esc(v)}${sub}</td>`;
    }
  };
  const body = rows.length
    ? rows.map(r => `<tr>${columns.map(c => cell(c, r)).join("")}</tr>`).join("")
    : `<tr><td colspan="${columns.length}" class="empty">${esc(opt.empty || "Brak pozycji.")}</td></tr>`;
  const foot = opt.footer ? `<tfoot><tr>${opt.footer}</tr></tfoot>` : "";
  return `<div class="tbl-wrap${opt.free ? " free" : ""}"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table></div>`;
}

/* =========================================================================
   KARTY STATYSTYK – zawsze 4 w rzędzie
   ========================================================================= */
const stat = (label, value, cls = "", small = "") =>
  `<div class="stat"><span>${esc(label)}</span><b class="${cls}">${value}</b><small>${small ? esc(small) : "&nbsp;"}</small></div>`;
const stats = items => `<div class="grid-4 section">${items.join("")}</div>`;

/* =========================================================================
   OKNA DIALOGOWE
   ========================================================================= */
function openModal(html, wide) {
  const wrap = document.createElement("div");
  wrap.className = "overlay";
  wrap.innerHTML = `<div class="modal${wide ? " wide" : ""}">${html}</div>`;
  $("#modals").appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener("mousedown", e => { if (e.target === wrap) close(); });
  wrap.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  wrap.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", close));
  return { el: wrap, close };
}
const modalHead = title => `<header><h3>${esc(title)}</h3><button class="ibtn" data-close title="Zamknij">${ICON.close}</button></header>`;

/** Pytanie z przyciskami. Zwraca klucz klikniętego przycisku albo null. */
function ask(title, text, buttons) {
  return new Promise(resolve => {
    buttons = buttons || [{ key: "no", label: "Anuluj", variant: "ghost" }, { key: "yes", label: "Tak" }];
    const m = openModal(`${modalHead(title)}<div class="body"><p style="margin:0;white-space:pre-line">${esc(text)}</p></div>
      <footer>${buttons.map(b => `<button class="btn ${b.variant || ""}" data-key="${b.key}">${esc(b.label)}</button>`).join("")}</footer>`);
    let done = false;
    m.el.querySelectorAll("footer [data-key]").forEach(b => b.addEventListener("click", () => { done = true; m.close(); resolve(b.dataset.key); }));
    new MutationObserver((_, obs) => { if (!document.contains(m.el)) { obs.disconnect(); if (!done) resolve(null); } }).observe($("#modals"), { childList: true });
    m.el.querySelector("footer .btn:last-child").focus();
  });
}
const confirmDelete = what => ask("Usuwanie", `Na pewno usunąć: ${what}?`, [{ key: "no", label: "Anuluj", variant: "ghost" }, { key: "yes", label: "Usuń", variant: "danger" }]).then(k => k === "yes");

/**
 * Formularz w oknie. Pola: { key, label, type: text|money|int|date|select|check|textarea|seg, options, required, span, list, placeholder, neg }
 * onSave(values) → zwróć tekst błędu, żeby nie zamykać okna.
 */
function formModal({ title, fields, values = {}, saveLabel = "Zapisz", onSave, onChange, wide }) {
  const optHtml = (f, val) => (typeof f.options === "function" ? f.options() : f.options).map(o => {
    if (o.group) return `<optgroup label="${esc(o.group)}">${o.items.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val) ? "selected" : ""}>${esc(l)}</option>`).join("")}</optgroup>`;
    const [v, l] = Array.isArray(o) ? o : [o, o];
    return `<option value="${esc(v)}" ${String(v) === String(val) ? "selected" : ""}>${esc(l)}</option>`;
  }).join("");
  const input = f => {
    const v = values[f.key];
    const common = `name="${f.key}" ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ""}`;
    switch (f.type) {
      case "select":   return `<select ${common}>${optHtml(f, v)}</select>`;
      case "textarea": return `<textarea ${common}>${esc(v)}</textarea>`;
      case "date":     return `<input type="date" ${common} value="${esc(v || "")}">`;
      case "money":    return `<input type="text" inputmode="decimal" ${common} value="${v === undefined || v === null || v === "" ? "" : String(v).replace(".", ",")}">`;
      case "int":      return `<input type="number" step="1" ${common} value="${esc(v ?? "")}">`;
      case "color":    return `<input type="color" ${common} value="${esc(v || "#9e9e9e")}">`;
      case "url":      return `<input type="url" ${common} value="${esc(v ?? "")}" placeholder="${esc(f.placeholder || "https://…")}" autocomplete="off">`;
      case "seg":      return `<div class="seg" data-seg="${f.key}">${f.options.map(([k, l]) => `<button type="button" data-v="${k}" class="${v === k ? "on" + (k === "exp" ? " neg" : "") : ""}">${esc(l)}</button>`).join("")}</div><input type="hidden" name="${f.key}" value="${esc(v || f.options[0][0])}">`;
      case "password": return `<input type="password" ${common} autocomplete="current-password">`;
      default:         return `<input type="text" ${common} value="${esc(v ?? "")}" ${f.list ? `list="${f.list}"` : ""} autocomplete="off">`;
    }
  };
  const fieldHtml = f => f.type === "check"
    ? `<label class="f check ${f.span === 2 ? "span-all" : ""}"><input type="checkbox" name="${f.key}" ${values[f.key] ? "checked" : ""}> ${esc(f.label)}</label>`
    : `<label class="f ${f.span === 2 ? "span-all" : ""}">${esc(f.label)}${f.required ? " *" : ""}${input(f)}</label>`;

  const m = openModal(`${modalHead(title)}<form class="body" novalidate><div class="form-grid">${fields.map(fieldHtml).join("")}</div><div class="err"></div><button type="submit" hidden></button></form>
    <footer><button class="btn ghost" data-close>Anuluj</button><button class="btn" data-save>${esc(saveLabel)}</button></footer>`, wide);
  const form = m.el.querySelector("form");
  const err = m.el.querySelector(".err");

  const read = () => {
    const out = {};
    for (const f of fields) {
      const el = form.elements[f.key];
      if (!el) continue;
      if (f.type === "check") out[f.key] = el.checked;
      else out[f.key] = el.value.trim();
    }
    return out;
  };
  const api = {
    set(key, val) {
      const el = form.elements[key];
      if (!el) return;
      const f = fields.find(x => x.key === key);
      if (f && f.type === "check") el.checked = !!val;
      else if (f && f.type === "money") el.value = val === "" || val === null ? "" : String(val).replace(".", ",");
      else el.value = val ?? "";
      if (f && f.type === "seg") form.querySelectorAll(`[data-seg="${key}"] button`).forEach(b => b.className = b.dataset.v === val ? "on" + (val === "exp" ? " neg" : "") : "");
    },
    setOptions(key, options, keep) {
      const f = fields.find(x => x.key === key);
      const el = form.elements[key];
      const prev = el.value;
      f.options = options;
      el.innerHTML = optHtml(f, keep ? prev : "");
      if (keep && [...el.options].some(o => o.value === prev)) el.value = prev;
    },
    values: read, el: m.el
  };
  form.querySelectorAll("[data-seg]").forEach(seg => seg.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    api.set(seg.dataset.seg, b.dataset.v);
    if (onChange) onChange(seg.dataset.seg, read(), api);
  }));
  form.addEventListener("input", e => { if (onChange && e.target.name) onChange(e.target.name, read(), api); });
  form.addEventListener("change", e => { if (onChange && e.target.name && e.target.tagName !== "INPUT") onChange(e.target.name, read(), api); });

  const submit = () => {
    const raw = read(), vals = {};
    for (const f of fields) {
      let v = raw[f.key];
      if (f.type === "money") {
        if (v === "") { if (f.required) return err.textContent = `Pole „${f.label}” jest wymagane.`; v = 0; }
        else { v = parseMoney(v, f.neg); if (v === null) return err.textContent = `„${f.label}”: wpisz liczbę, np. 49,99.`; }
      } else if (f.type === "int") {
        if (v === "" && !f.required) v = 0;
        else { v = Number(v); if (!Number.isInteger(v) || v < (f.min ?? 0)) return err.textContent = `„${f.label}”: wpisz liczbę całkowitą.`; }
      } else if (f.required && (v === "" || v === undefined)) {
        return err.textContent = `Pole „${f.label}” jest wymagane.`;
      }
      vals[f.key] = v;
    }
    const res = onSave(vals);
    if (typeof res === "string") err.textContent = res;
    else m.close();
  };
  form.addEventListener("submit", e => { e.preventDefault(); submit(); });
  m.el.querySelector("[data-save]").addEventListener("click", submit);
  if (onChange) onChange(null, read(), api);
  const first = form.querySelector("input:not([type=hidden]):not([type=checkbox]), select");
  if (first) setTimeout(() => first.focus(), 30);
  return api;
}

/* =========================================================================
   NAWIGACJA
   ========================================================================= */
const PAGES = {};            // id → { title, sub, group, render(root), update(root), actions:{} }
const NAV = [
  ["Ogólne", ["pulpit"]],
  ["Finanse", ["transakcje", "podsumowanie", "budzet"]],
  ["Zobowiązania", ["kredyty", "dinka"]],
  ["Oszczędności", ["lokata"]],
  ["Sklep LEGO", ["magazyn", "ruch", "katalog", "wystawione", "sprzedane", "wydatki"]],
  ["Lota i mixy", ["duze", "figurki", "instrukcje", "pudelka", "cobi", "dom"]],
  ["System", ["ustawienia"]]
];

function renderNav() {
  const closed = state.settings.navClosed || {};
  $("#nav").innerHTML = NAV.map(([group, ids]) => {
    const isClosed = closed[group] && !ids.includes(ui.page);
    return `<h6 class="${isClosed ? "closed" : ""}" data-navgroup="${esc(group)}">${group}<span class="chev">▼</span></h6><div class="grp ${isClosed ? "closed" : ""}">` + ids.map(id => {
      const p = PAGES[id];
      const badge = p.badge ? p.badge() : "";
      const lock = p.private && isLocked() ? '<span class="lock">🔒</span>' : "";
      return `<a href="#/${id}" class="${ui.page === id ? "active" : ""}">${esc(typeof p.title === "function" ? p.title() : p.title)}${lock || (badge !== "" ? `<span class="badge">${badge}</span>` : "")}</a>`;
    }).join("") + "</div>";
  }).join("");
}
document.addEventListener("click", e => {
  const h = e.target.closest("[data-navgroup]");
  if (!h) return;
  const g = h.dataset.navgroup, closed = state.settings.navClosed ||= {};
  closed[g] = !h.classList.contains("closed");
  saveLocal();
  renderNav();
});

function pageHead(p, toolbar) {
  const title = typeof p.title === "function" ? p.title() : p.title;
  return `<div class="page-head"><div><h1>${esc(title)}</h1>${p.sub ? `<p>${esc(typeof p.sub === "function" ? p.sub() : p.sub)}</p>` : ""}</div><div class="toolbar">${toolbar || ""}</div></div>`;
}

/* Menu na telefonie */
function setMenu(open) {
  document.querySelector("aside").classList.toggle("open", open);
  $("#backdrop").classList.toggle("show", open);
}
$("#menuBtn").addEventListener("click", () => setMenu(!document.querySelector("aside").classList.contains("open")));
$("#backdrop").addEventListener("click", () => setMenu(false));
document.addEventListener("click", e => { if (e.target.closest(".nav a") || e.target.closest("#syncStatus")) setMenu(false); });

function go() {
  setMenu(false);
  const id = (location.hash.match(/^#\/(\w+)/) || [])[1];
  ui.page = PAGES[id] ? id : "pulpit";
  const root = $("#page");
  root.innerHTML = "";
  PAGES[ui.page].render(root);
  renderNav();
  const t = PAGES[ui.page].title;
  $("#mbTitle").textContent = typeof t === "function" ? t() : t;
  $("#main").scrollTop = 0;
}

/** Odśwież bieżącą stronę po zmianie danych (bez gubienia filtrów i pozycji przewijania). */
function refresh() {
  const p = PAGES[ui.page];
  const main = $("#main"), top = main.scrollTop;
  if (p.update) p.update($("#page"));
  else { $("#page").innerHTML = ""; p.render($("#page")); }
  renderNav();
  refreshDatalists();
  main.scrollTop = top;
}

function refreshDatalists() {
  $("#dl-codes").innerHTML = state.catalog.map(c => `<option value="${esc(c.code)}">${esc(c.name)}</option>`).join("");
  const seen = new Set(), names = [];
  for (let i = state.transactions.length - 1; i >= 0 && names.length < 400; i--) {
    const n = state.transactions[i].name, k = n.toLowerCase();
    if (n && !seen.has(k)) { seen.add(k); names.push(n); }
  }
  $("#dl-names").innerHTML = names.map(n => `<option value="${esc(n)}">`).join("");
  $("#dl-groups").innerHTML = [...new Set(state.categories.map(c => c.group))].map(g => `<option value="${esc(g)}">`).join("");
  let dl = document.getElementById("dl-cobi-series");
  if (!dl) { dl = document.createElement("datalist"); dl.id = "dl-cobi-series"; document.body.appendChild(dl); }
  dl.innerHTML = cobiSeries().map(x => `<option value="${esc(x)}">`).join("");
}
const cobiSeries = () => [...new Set(state.cobi.map(c => (c.series || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pl"));

/* Jeden nasłuchiwacz kliknięć dla całej strony: przyciski mają data-act, strona ma mapę actions. */
document.addEventListener("click", e => {
  const el = e.target.closest("[data-act]");
  if (!el || el.closest(".modal")) return;
  const act = el.dataset.act;
  if (act === "sort") {
    const cur = ui.sort[el.dataset.table];
    ui.sort[el.dataset.table] = { key: el.dataset.key, dir: cur && cur.key === el.dataset.key ? -cur.dir : 1 };
    refresh();
    return;
  }
  const p = PAGES[ui.page];
  const fn = (p.actions && p.actions[act]) || GLOBAL_ACTIONS[act];
  if (fn) { if (el.type !== "checkbox") e.preventDefault(); fn(el.dataset.id, el); }
});
const GLOBAL_ACTIONS = {
  goSync: () => { location.hash = "#/ustawienia"; },
  unlock: () => askUnlock(),
  lock: () => lockLoans(),
  backup: () => exportBackup(),
  importData: () => $("#importFile").click()
};

/** Pasek filtrów: ten sam układ (siatka 6 kolumn) na każdej stronie. */
function filterBar(pageId, defs) {
  const f = ui.filters[pageId] || (ui.filters[pageId] = {});
  return `<div class="grid-6 filters" data-filters="${pageId}">${defs.map(d => {
    const v = f[d.key] ?? d.def ?? "";
    if (d.type === "search") return `<label class="f ${d.span ? "span-" + d.span : ""}">${esc(d.label)}<input type="search" data-fk="${d.key}" value="${esc(v)}" placeholder="${esc(d.placeholder || "Szukaj…")}"></label>`;
    const opts = (typeof d.options === "function" ? d.options() : d.options);
    return `<label class="f ${d.span ? "span-" + d.span : ""}">${esc(d.label)}<select data-fk="${d.key}">${opts.map(o => {
      if (o.group) return `<optgroup label="${esc(o.group)}">${o.items.map(([a, b]) => `<option value="${esc(a)}" ${a === v ? "selected" : ""}>${esc(b)}</option>`).join("")}</optgroup>`;
      return `<option value="${esc(o[0])}" ${o[0] === v ? "selected" : ""}>${esc(o[1])}</option>`;
    }).join("")}</select></label>`;
  }).join("")}</div>`;
}
document.addEventListener("input", e => {
  const bar = e.target.closest("[data-filters]");
  if (!bar || !e.target.dataset.fk) return;
  (ui.filters[bar.dataset.filters] ||= {})[e.target.dataset.fk] = e.target.value;
  const p = PAGES[ui.page];
  if (p.updateList) p.updateList($("#page")); else refresh();
});
const filt = (pageId, key, def = "") => (ui.filters[pageId] || {})[key] ?? def;

/** Okno z hasłem do kredytów. */
function askUnlock() {
  formModal({
    title: "Odblokuj kredyty", saveLabel: "Odblokuj",
    fields: [{ key: "pass", label: "Hasło", type: "password", required: true, span: 2 }],
    onSave: v => { unlockLoans(v.pass).then(ok => { if (ok) { refresh(); toast("Kredyty odblokowane"); } else toast("Błędne hasło"); }); }
  });
}

/* =========================================================================
   MOTYW
   ========================================================================= */
const THEMES = [["auto", "Auto"], ["light", "Jasny"], ["dark", "Ciemny"], ["navy", "Granatowy"], ["sepia", "Sepia"]];
const ACCENTS = [["green", "Zielony", "#2e8b62"], ["blue", "Niebieski", "#2f6fde"], ["violet", "Fiolet", "#7b55d9"],
                 ["orange", "Pomarańcz", "#dd7a1f"], ["pink", "Róż", "#d6457f"], ["teal", "Morski", "#159a9c"]];
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
function applyTheme() {
  const t = state.settings.theme;
  document.documentElement.dataset.theme = t === "auto" ? (darkQuery.matches ? "dark" : "light") : t;
  document.documentElement.dataset.accent = state.settings.accent;
}
darkQuery.addEventListener("change", () => state && applyTheme());

/* =========================================================================
   KOPIA ZAPASOWA
   ========================================================================= */
function exportBackup() {
  state.settings.lastBackup = today();
  save();
  download(`nitro-panel_kopia_${today()}.json`, JSON.stringify(state), "application/json");
  refresh();
  toast("Zapisano kopię zapasową");
}
$("#importFile").addEventListener("change", e => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    let incoming;
    try { incoming = normalize(JSON.parse(reader.result)); }
    catch (err) { ask("Import nieudany", "Nie udało się wczytać pliku:\n" + err.message, [{ key: "ok", label: "OK" }]); return; }
    if (state.transactions.length || state.moves.length) {
      const k = await ask("Import danych", `Plik zawiera ${incoming.transactions.length} transakcji i ${incoming.moves.length} ruchów magazynowych.\nObecne dane zostaną ZASTĄPIONE. Kontynuować?`,
        [{ key: "no", label: "Anuluj", variant: "ghost" }, { key: "yes", label: "Zastąp dane", variant: "danger" }]);
      if (k !== "yes") return;
    }
    const theme = state.settings.theme, accent = state.settings.accent;
    state = incoming;
    if (!incoming.settings.theme) { state.settings.theme = theme; state.settings.accent = accent; }
    applyTheme();
    save();
    go();
    refreshDatalists();
    toast("Dane wczytane");
  };
  reader.readAsText(file, "utf-8");
});
