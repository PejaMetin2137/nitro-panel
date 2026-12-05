/* =========================================================================
   FINANSE – wspólne funkcje
   ========================================================================= */
function categoryOptions(kind) {
  const groups = new Map();
  const allowed = kind === "inc" ? ["inc", "trans"] : kind === "exp" ? ["exp", "trans"] : ["exp", "inc", "trans"];
  for (const c of state.categories) {
    if (!allowed.includes(c.kind)) continue;
    if (!groups.has(c.group)) groups.set(c.group, []);
    groups.get(c.group).push([c.name, c.name]);
  }
  return [...groups.entries()].map(([group, items]) => ({ group, items }));
}
const accountOptions = () => state.accounts.map(a => [a.name, a.name]);

/** Wpisy Dinki powiązane z transakcją: część, którą Dinka oddaje, cały wydatek za nią albo jej zwrot. */
function syncDinka(t) {
  state.dinka = state.dinka.filter(d => d.txId !== t.id);
  const s = state.settings;
  // stare transakcje z Excela są już ujęte w arkuszu Dinki – dla nich liczy się tylko ręcznie wpisana kwota
  let part = Number(t.dinka) || 0;
  if (!part && !t.legacy && t.category === s.dinkaExpCat && t.amount < 0) part = -t.amount;
  const what = t.name + (t.desc ? " – " + t.desc : "");
  if (part > 0) state.dinka.push({ id: uid(), date: t.date, kind: "exp", amount: part, what, txId: t.id });
  if (!t.legacy && t.category === s.dinkaPayCat && t.amount > 0) state.dinka.push({ id: uid(), date: t.date, kind: "pay", amount: t.amount, what, txId: t.id });
}

function addTransaction(data, silent) {
  const lp = Math.max(0, ...state.transactions.map(t => t.lp || 0)) + 1;
  const t = { id: uid(), lp, dinka: 0, desc: "", account: state.accounts[0].name, ...data };
  t.amount = round2(t.amount);
  state.transactions.push(t);
  syncDinka(t);
  if (!silent) commit(`Dodano: ${t.name} ${fmtS(t.amount)}`);
  return t;
}

const TX_FIELDS = () => [
  { key: "type", label: "Typ", type: "seg", options: [["exp", "Wydatek"], ["inc", "Przychód"]] },
  { key: "date", label: "Data", type: "date", required: true },
  { key: "amount", label: "Kwota (zł)", type: "money", required: true },
  { key: "category", label: "Kategoria", type: "select", options: categoryOptions("exp") },
  { key: "name", label: "Nazwa", required: true, list: "dl-names", placeholder: "np. Biedronka, Velo, Sprzedaż OLX" },
  { key: "desc", label: "Opis", placeholder: "szczegóły (opcjonalnie)" },
  { key: "account", label: "Konto", type: "select", options: accountOptions() },
  { key: "dinka", label: `${state.settings.dinkaName} oddaje (zł)`, type: "money", placeholder: "0" }
];

/** Gdy wpiszesz nazwę, która już była – uzupełnij kategorię, konto i typ jak ostatnio. */
function txFormChange(changed, vals, api) {
  if (changed === "type" || changed === null) api.setOptions("category", categoryOptions(vals.type), true);
  if (changed === "name" && !api.el.dataset.editing) {
    const last = [...state.transactions].reverse().find(t => t.name.toLowerCase() === vals.name.toLowerCase());
    if (last) {
      const type = last.amount >= 0 ? "inc" : "exp";
      api.set("type", type);
      api.setOptions("category", categoryOptions(type), false);
      api.set("category", last.category);
      api.set("account", last.account);
    }
  }
}

function editTransaction(id) {
  const t = state.transactions.find(x => x.id === id);
  if (!t) return;
  const api = formModal({
    title: `Transakcja nr ${t.lp}`,
    fields: TX_FIELDS(),
    values: { ...t, type: t.amount >= 0 ? "inc" : "exp", amount: Math.abs(t.amount), dinka: t.dinka || "" },
    onChange: txFormChange,
    onSave: v => {
      if (v.amount <= 0) return "Kwota musi być większa od zera.";
      Object.assign(t, { date: v.date, name: v.name, desc: v.desc, category: v.category, account: v.account,
                         amount: round2(v.type === "exp" ? -v.amount : v.amount), dinka: v.dinka || 0 });
      syncDinka(t);
      commit("Zapisano zmiany");
    }
  });
  api.el.dataset.editing = "1";
  api.setOptions("category", categoryOptions(t.amount >= 0 ? "inc" : "exp"), false);
  api.set("category", t.category);
}

async function deleteTransaction(id) {
  const t = state.transactions.find(x => x.id === id);
  if (!t || !(await confirmDelete(`${t.name} ${fmtS(t.amount)} (${dateLabel(t.date)})`))) return;
  state.transactions = state.transactions.filter(x => x.id !== id);
  state.dinka = state.dinka.filter(d => d.txId !== id);
  for (const l of state.loans) for (const i of l.installments) if (i.txId === id) i.txId = null;
  commit("Usunięto transakcję");
}

/** Ręczne ustawienie aktualnego salda: przeliczamy saldo początkowe tak, żeby saldo teraz = wpisana kwota. */
function balanceForm() {
  formModal({
    title: "Ustaw aktualne saldo kont", saveLabel: "Zapisz salda",
    fields: state.accounts.map(a => ({ key: a.name, label: `${a.name} – ile masz teraz (zł)`, type: "money", neg: true, span: 2 })),
    values: Object.fromEntries(state.accounts.map(a => [a.name, round2(accountBalance(a))])),
    onSave: v => {
      for (const a of state.accounts) a.start = round2(a.start + (v[a.name] - accountBalance(a)));
      commit("Zapisano saldo – od teraz liczy się od tej kwoty");
    }
  });
}

/* =========================================================================
   PULPIT
   ========================================================================= */
PAGES.pulpit = {
  title: "Pulpit",
  sub: () => `Wszystko w jednym miejscu · ${monthLabel(thisMonth())}`,
  render(root) { this.update(root); },
  update(root) {
    const hasData = state.transactions.length || state.moves.length || state.loans.length;
    if (!hasData) {
      root.innerHTML = `<div class="welcome card"><h1>Witaj w Nitro Panel</h1>
        <p class="hint">Zaimportuj plik <b>dane_startowe.json</b> – trafią tu Twoje finanse, kredyty, rozliczenia, lokata i cały sklep LEGO z Excela.</p>
        <div class="row-gap">${btn("importData", "Importuj dane")}${btn("goSettings", "Ustawienia", "ghost")}</div></div>`;
      return;
    }
    const m = thisMonth();
    const monthTx = state.transactions.filter(t => monthOf(t.date) === m);
    const T = totals(monthTx);
    const inst = state.loans.flatMap(l => l.installments.filter(i => monthOf(i.date) === m));
    const instPaid = sum(inst.filter(i => i.paid), i => i.amount), instAll = sum(inst, i => i.amount);
    const st = stock();
    const stockValue = sum(st, s => s.stockValue);
    const legoProfit = sum(st, s => s.profit), legoSoldRevenue = sum(st, s => s.earned);
    const offers = state.listings;
    const soldM = state.sold.filter(s => monthOf(s.date) === m);
    const name = state.settings.dinkaName;
    const assets = [
      ["Konta i gotówka", accountsTotal()],
      ["Lokata", depositBalance()],
      [`${name} – do zwrotu`, dinkaBalance()],
      ...state.assets.map(a => [a.name, a.value])
    ];
    const assetsTotal = sum(assets, a => a[1]);
    const debt = loansLeft();
    const backupOld = !state.settings.lastBackup || (Date.now() - new Date(state.settings.lastBackup)) / 864e5 > 7;

    const upcoming = state.loans.flatMap(l => l.installments.filter(i => !i.paid).map(i => ({ ...i, loan: l.name })))
      .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
    const byGroup = new Map();
    for (const t of monthTx) if (kindOf(t) === "exp") { const g = catOf(t.category).group; byGroup.set(g, (byGroup.get(g) || 0) - t.amount); }
    const groups = [...byGroup.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7);
    const maxG = Math.max(1, ...groups.map(g => g[1]));

    root.innerHTML = pageHead(this, btn("goAddTx", "Nowa transakcja") + btn("backup", "Kopia zapasowa", "ghost")) +
      (backupOld ? `<div class="banner"><span>${state.settings.lastBackup ? `Ostatnia kopia zapasowa: ${dateLabel(state.settings.lastBackup)}.` : "Nie masz jeszcze kopii zapasowej."} Dane są tylko w tej przeglądarce – zrób kopię.</span>${btn("backup", "Zrób kopię")}</div>` : "") +
      stats([
        stat("Majątek", fmt(assetsTotal), sign(assetsTotal), isLocked() ? "" : `po odjęciu kredytów: ${fmt(assetsTotal - debt)}`),
        stat("Konta i gotówka", fmt(accountsTotal()), sign(accountsTotal()), state.accounts.map(a => a.name).join(", ")),
        stat("Lokata", fmt(depositBalance()), "", plural(state.deposit.entries.length, "operacja", "operacje", "operacji")),
        stat(`${name} – do zwrotu`, fmt(dinkaBalance()), "warn", plural(state.dinka.length, "pozycja", "pozycje", "pozycji"))
      ]) +
      stats([
        stat(`Bilans – ${monthLabel(m)}`, fmtS(T.net), sign(T.net), `+${fmt(T.inc)} / −${fmt(T.exp)}`),
        isLocked() ? stat("Raty w tym miesiącu", MASK, "", "ukryte – odblokuj hasłem") : stat("Raty w tym miesiącu", fmt(instAll), "", `zapłacono ${fmt(instPaid)} · zostało ${fmt(instAll - instPaid)}`),
        isLocked() ? stat("Do spłaty kredytów", MASK, "", "ukryte") : stat("Do spłaty kredytów", fmt(debt), "neg", plural(state.loans.length, "kredyt", "kredyty", "kredytów")),
        stat("Bilans LEGO (ewidencja)", fmtS(legoBalance()), sign(legoBalance()), "zarobione − zainwestowane")
      ]) +
      stats([
        stat("Wartość magazynu", fmt(stockValue), "", `${sum(st.filter(s => s.qty > 0), s => s.qty)} szt. na stanie`),
        stat("Wystawione oferty", String(offers.length), "", `wartość ofert: ${fmt(sum(offers, l => l.price))}`),
        stat("Sprzedane w tym miesiącu", String(soldM.length), "", fmt(sum(soldM, s => s.price))),
        stat("Zysk ze sprzedanych (LEGO)", fmtS(legoProfit), sign(legoProfit), `ze sprzedaży za ${fmt(legoSoldRevenue)}`)
      ]) +
      `<div class="grid-2 section">
        <div class="card"><div class="card-head"><div><h2>Majątek</h2><p>Jak w tabeli „Suma ogólna kasy”</p></div><div class="toolbar">${btn("setBalance", "Ustaw saldo konta", "ghost")}${btn("goSettings", "Edytuj pozycje", "ghost")}</div></div>
          ${renderTable("pul-assets", [{ key: "0", label: "Pozycja" }, { key: "1", label: "Kwota", type: "money", cls: r => sign(r[1]) }],
            assets, { free: true, footer: `<td>Razem</td><td class="r">${fmt(assetsTotal)}</td>` })}
        </div>
        <div class="card"><div class="card-head"><div><h2>Najbliższe raty</h2><p>Niezapłacone, od najwcześniejszej</p></div>${isLocked() ? btn("unlock", "Odblokuj", "ghost") : btn("goLoans", "Kredyty", "ghost")}</div>
          ${isLocked() ? `<div class="masked" aria-hidden="true">${renderTable("pul-inst-x", [{ key: "a", label: "Termin" }, { key: "b", label: "Kredyt" }, { key: "c", label: "Kwota" }],
            [1, 2, 3, 4, 5].map(i => ({ a: "01.01.2030", b: "••••••••", c: "8888,00 zł" })), { free: true })}</div>` : renderTable("pul-inst", [{ key: "date", label: "Termin", type: "date", cls: r => r.date < today() ? "neg strong" : "" }, { key: "loan", label: "Kredyt" }, { key: "amount", label: "Kwota", type: "money" }],
            upcoming, { free: true, empty: "Brak niezapłaconych rat." })}
        </div>
      </div>
      <div class="grid-2">
        <div class="card"><div class="card-head"><div><h2>Ostatnie transakcje</h2><p>Najnowsze wpisy</p></div>${btn("goTx", "Wszystkie", "ghost")}</div>
          ${renderTable("pul-tx", [{ key: "date", label: "Data", type: "date" },
            { key: "name", label: "Nazwa", type: "html", get: r => hideTx(r) ? MASK : `<span class="strong">${esc(r.name)}</span>` },
            { key: "category", label: "Kategoria", type: "html", get: r => hideTx(r) ? MASK : catTag(r.category) },
            { key: "amount", label: "Kwota", type: "html", get: r => hideTx(r) ? MASK : `<span class="strong ${sign(r.amount)}">${fmtS(r.amount)}</span>`, cls: () => "r" }],
            [...state.transactions].sort((a, b) => b.date.localeCompare(a.date) || b.lp - a.lp).slice(0, 7), { free: true })}
        </div>
        <div class="card"><div class="card-head"><div><h2>Wydatki w tym miesiącu</h2><p>Według grup kategorii</p></div>${btn("goSummary", "Podsumowanie", "ghost")}</div>
          ${renderTable("pul-groups", [{ key: "0", label: "Grupa", type: "html", get: r => `<span class="dot" style="background:${groupColor(r[0]) || "var(--muted)"}"></span>${esc(r[0])}` }, { key: "1", label: "Wydano", type: "money" },
            { key: "bar", label: "", sort: false, type: "html", get: r => `<div class="bar"><i class="neg" style="width:${r[1] / maxG * 100}%;${groupColor(r[0]) ? "background:" + groupColor(r[0]) : ""}"></i></div>` }],
            groups, { free: true, empty: "Brak wydatków w tym miesiącu." })}
        </div>
      </div>`;
  },
  actions: {
    goAddTx: () => { location.hash = "#/transakcje"; },
    goSettings: () => { location.hash = "#/ustawienia"; },
    setBalance: () => balanceForm(),
    goLoans: () => { location.hash = "#/kredyty"; },
    goTx: () => { location.hash = "#/transakcje"; },
    goSummary: () => { location.hash = "#/podsumowanie"; }
  }
};

/* =========================================================================
   TRANSAKCJE
   ========================================================================= */
PAGES.transakcje = {
  title: "Transakcje",
  sub: "Wszystkie wpływy i wydatki · dwuklik na wierszu = edycja",
  badge: () => state.transactions.filter(t => monthOf(t.date) === thisMonth()).length || "",
  type: "exp",
  render(root) {
    root.innerHTML = pageHead(this, btn("csv", "Eksport CSV", "ghost")) +
      `<div class="card section"><div class="card-head"><div><h2>Szybkie dodawanie</h2><p>Wpisz nazwę, która już była – kategoria uzupełni się sama</p></div></div>
        <form id="quick" class="grid-6" autocomplete="off">
          <label class="f">Typ<div class="seg" id="qType"><button type="button" data-v="exp" class="on neg">Wydatek</button><button type="button" data-v="inc">Przychód</button></div></label>
          <label class="f">Data<input type="date" name="date" value="${today()}"></label>
          <label class="f">Kwota (zł)<input type="text" name="amount" inputmode="decimal" placeholder="0,00"></label>
          <label class="f">Kategoria<select name="category"></select></label>
          <label class="f">Konto<select name="account">${accountOptions().map(([v]) => `<option>${esc(v)}</option>`).join("")}</select></label>
          <label class="f">${esc(state.settings.dinkaName)} oddaje (zł)<input type="text" name="dinka" inputmode="decimal" placeholder="0"></label>
          <label class="f span-2">Nazwa<input type="text" name="name" list="dl-names" placeholder="np. Biedronka, Velo, Sprzedaż OLX"></label>
          <label class="f span-3">Opis<input type="text" name="desc" placeholder="szczegóły (opcjonalnie)"></label>
          <label class="f"><span>&nbsp;</span><button class="btn block" type="submit">Dodaj</button></label>
        </form><div class="err" id="qErr"></div></div>
      <div class="card"><div id="txFilters"></div><div id="txStats"></div><div id="txTable"></div></div>`;
    this.setType("exp");
    const q = $("#quick");
    $("#qType").addEventListener("click", e => { const b = e.target.closest("button"); if (b) this.setType(b.dataset.v); });
    q.elements.name.addEventListener("change", () => {
      const last = [...state.transactions].reverse().find(t => t.name.toLowerCase() === q.elements.name.value.trim().toLowerCase());
      if (!last) return;
      this.setType(last.amount >= 0 ? "inc" : "exp");
      q.elements.category.value = last.category; q.elements.account.value = last.account;
    });
    q.addEventListener("submit", e => { e.preventDefault(); this.quickAdd(); });
    $("#txTable").addEventListener("dblclick", e => { const b = e.target.closest("tr")?.querySelector("[data-act=edit]"); if (b) editTransaction(b.dataset.id); });
    this.update(root);
  },
  setType(type) {
    this.type = type;
    $("#qType").querySelectorAll("button").forEach(b => b.className = b.dataset.v === type ? "on" + (type === "exp" ? " neg" : "") : "");
    const sel = $("#quick").elements.category, prev = sel.value;
    sel.innerHTML = categoryOptions(type).map(g => `<optgroup label="${esc(g.group)}">${g.items.map(([v]) => `<option>${esc(v)}</option>`).join("")}</optgroup>`).join("");
    if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
  },
  quickAdd() {
    const q = $("#quick"), err = $("#qErr");
    const amount = parseMoney(q.elements.amount.value), dinka = q.elements.dinka.value.trim() ? parseMoney(q.elements.dinka.value) : 0;
    const problems = [];
    if (!q.elements.date.value) problems.push("wybierz datę");
    if (amount === null || amount <= 0) problems.push("kwota musi być liczbą większą od zera");
    if (!q.elements.name.value.trim()) problems.push("wpisz nazwę");
    if (dinka === null) problems.push(`kwota, którą ${state.settings.dinkaName} oddaje, musi być liczbą`);
    if (problems.length) { err.textContent = "Popraw: " + problems.join(", ") + "."; return; }
    err.textContent = "";
    addTransaction({ date: q.elements.date.value, amount: this.type === "exp" ? -amount : amount, name: q.elements.name.value.trim(), desc: q.elements.desc.value.trim(),
                     category: q.elements.category.value, account: q.elements.account.value, dinka });
    q.elements.amount.value = ""; q.elements.name.value = ""; q.elements.desc.value = ""; q.elements.dinka.value = "";
    q.elements.amount.focus();
  },
  filtered() {
    const f = k => filt("transakcje", k);
    const s = f("q").toLowerCase();
    return state.transactions.filter(t =>
      (!f("month") || monthOf(t.date) === f("month")) &&
      (!f("group") || catOf(t.category).group === f("group")) &&
      (!f("cat") || t.category === f("cat")) &&
      (!f("acc") || t.account === f("acc")) &&
      (!f("kind") || kindOf(t) === f("kind")) &&
      (!s || (t.name + " " + t.desc).toLowerCase().includes(s)));
  },
  columns: [
    { key: "lp", label: "Lp.", type: "num", width: "64px" },
    { key: "date", label: "Data", type: "date", width: "100px" },
    { key: "name", label: "Nazwa / opis", type: "html", get: r => hideTx(r) ? MASK : `<span class="strong">${esc(r.name)}</span>${r.desc ? `<span class="sub">${esc(r.desc)}</span>` : ""}` },
    { key: "category", label: "Kategoria", type: "html", get: r => hideTx(r) ? MASK : catTag(r.category) },
    { key: "account", label: "Konto", cls: () => "muted" },
    { key: "dinka", label: "Dinka oddaje", type: "money", get: r => r.dinka || null, cls: () => "muted" },
    { key: "amount", label: "Kwota", type: "html", cls: () => "r", get: r => hideTx(r) ? MASK : `<span class="strong ${sign(r.amount)}">${fmtS(r.amount)}</span>` },
    { key: "a", label: "", type: "actions", render: r => hideTx(r) ? ibtn("unlock", r.id, "edit", "Odblokuj, aby edytować") : ibtn("edit", r.id, "edit", "Edytuj") + ibtn("del", r.id, "del", "Usuń", true) }
  ],
  update(root) {
    $("#txFilters").innerHTML = filterBar("transakcje", [
      { key: "month", label: "Miesiąc", options: () => [["", "Wszystkie miesiące"], ...months(state.transactions).map(m => [m, monthLabel(m)])] },
      { key: "group", label: "Grupa", options: () => [["", "Wszystkie grupy"], ...[...new Set(state.categories.map(c => c.group))].map(g => [g, g])] },
      { key: "cat", label: "Kategoria", options: () => [["", "Wszystkie kategorie"], ...categoryOptions().map(g => ({ group: g.group, items: g.items.filter(([v]) => !(isLocked() && isPrivateCat(v))) })).filter(g => g.items.length)] },
      { key: "acc", label: "Konto", options: () => [["", "Wszystkie konta"], ...accountOptions()] },
      { key: "kind", label: "Rodzaj", options: [["", "Wszystkie"], ["exp", "Wydatki"], ["inc", "Przychody"], ["trans", "Transfery"]] },
      { key: "q", label: "Szukaj", type: "search", placeholder: "nazwa lub opis…" }
    ]);
    this.columns[5].label = state.settings.dinkaName + " oddaje";
    this.updateList(root);
  },
  updateList() {
    const list = this.filtered();
    const T = totals(list);
    // przy zablokowanych kredytach nie pokazujemy sum, które składałyby się głównie z ukrytych pozycji
    const priv = list.filter(hideTx).length, hideSums = priv > 0 && priv >= list.length / 2;
    const v = x => hideSums ? MASK : x;
    $("#txStats").innerHTML = stats([
      stat("Przychody", v(fmt(T.inc)), "pos"), stat("Wydatki", v(fmt(T.exp)), "neg"),
      stat("Bilans", v(fmtS(T.net)), sign(T.net), !hideSums && T.trans ? `transfery: ${fmtS(T.trans)}` : ""), stat("Pozycji", String(list.length))
    ]);
    $("#txTable").innerHTML = renderTable("tx", this.columns, list, { sort: { key: "date", dir: -1 }, empty: "Brak transakcji dla wybranych filtrów." });
  },
  actions: {
    edit: id => editTransaction(id),
    del: id => deleteTransaction(id),
    csv: () => exportCsv("transakcje", TX_CSV_COLUMNS, PAGES.transakcje.filtered().filter(t => !hideTx(t)))
  }
};

const TX_CSV_COLUMNS = [{ key: "lp", label: "Lp." }, { key: "date", label: "Data", type: "date" }, { key: "name", label: "Nazwa" }, { key: "desc", label: "Opis" },
  { key: "category", label: "Kategoria" }, { key: "group", label: "Grupa", get: r => catOf(r.category).group }, { key: "account", label: "Konto" },
  { key: "dinka", label: "Dinka oddaje" }, { key: "amount", label: "Kwota" }];

/* =========================================================================
   PODSUMOWANIE
   ========================================================================= */
PAGES.podsumowanie = {
  title: "Podsumowanie",
  sub: "Przychody i wydatki według grup, kategorii i miesięcy (bez transferów)",
  render(root) { this.update(root); },
  update(root) {
    const all = months(state.transactions);
    if (ui.month.sum === undefined) ui.month.sum = all.includes(thisMonth()) ? thisMonth() : (all[0] || "");
    const m = ui.month.sum;
    const list = state.transactions.filter(t => !m || monthOf(t.date) === m);
    const T = totals(list);
    let days = 1;
    if (m) { const [y, mo] = m.split("-").map(Number); days = m === thisMonth() ? Number(today().slice(8)) : new Date(y, mo, 0).getDate(); }
    else if (all.length) days = Math.max(1, Math.round((new Date(today()) - new Date(all[all.length - 1] + "-01")) / 864e5));

    const groupRows = kind => {
      const g = new Map();
      for (const t of list) {
        if (kindOf(t) !== kind) continue;
        const c = catOf(t.category);
        const e = g.get(c.group) || { group: c.group, total: 0, cats: new Map() };
        const v = Math.abs(t.amount);
        e.total += v; e.cats.set(c.name, (e.cats.get(c.name) || 0) + v);
        g.set(c.group, e);
      }
      return [...g.values()].sort((a, b) => b.total - a.total);
    };
    const privGroups = new Set(state.categories.filter(c => c.private).map(c => c.group));
    const mg = (g, html) => isLocked() && privGroups.has(g) ? MASK : html;
    const mc = (c, html) => isLocked() && isPrivateCat(c) ? MASK : html;
    const groupTable = (kind, total) => {
      const rows = groupRows(kind);
      if (!rows.length) return `<p class="hint">Brak pozycji.</p>`;
      const cls = kind === "exp" ? "neg" : "pos";
      return `<div class="tbl-wrap free"><table><thead><tr><th>Grupa / kategoria</th><th class="r">Kwota</th><th class="r">Udział</th><th style="width:30%"></th></tr></thead><tbody>${
        rows.map(r => `<tr><td class="strong"><span class="dot" style="background:${groupColor(r.group) || "var(--muted)"}"></span>${esc(r.group)}</td><td class="r strong">${mg(r.group, fmt(r.total))}</td><td class="r">${mg(r.group, pct(r.total, total).toFixed(0) + "%")}</td>
          <td>${mg(r.group, `<div class="bar"><i class="${cls}" style="width:${pct(r.total, rows[0].total)}%;${groupColor(r.group) ? "background:" + groupColor(r.group) : ""}"></i></div>`)}</td></tr>` +
          [...r.cats.entries()].sort((a, b) => b[1] - a[1]).map(([n, v]) => `<tr><td style="padding-left:24px">${mc(n, catTag(n))}</td><td class="r muted">${mc(n, fmt(v))}</td><td class="r muted">${mc(n, pct(v, total).toFixed(0) + "%")}</td><td></td></tr>`).join("")
        ).join("")}</tbody><tfoot><tr><td>Razem</td><td class="r">${fmt(total)}</td><td class="r">100%</td><td></td></tr></tfoot></table></div>`;
    };

    const monthRows = all.map(mk => ({ id: mk, mk, ...totals(state.transactions.filter(t => monthOf(t.date) === mk)) }));
    const maxM = Math.max(1, ...monthRows.map(r => Math.max(r.inc, r.exp)));
    const groupsAll = [...new Set(state.transactions.filter(t => kindOf(t) !== "trans").map(t => catOf(t.category).group))].sort((a, b) => a.localeCompare(b, "pl"));
    const asc = [...all].reverse();
    const pv = (g, mk) => sum(state.transactions.filter(t => kindOf(t) !== "trans" && monthOf(t.date) === mk && catOf(t.category).group === g), t => t.amount);
    const biggest = groupRows("exp")[0];
    const savings = T.inc ? pct(T.net, T.inc) : 0;

    root.innerHTML = pageHead(this, `<select id="sumMonth" style="width:var(--btn-w)"><option value="">Cały okres</option>${all.map(x => `<option value="${x}" ${x === m ? "selected" : ""}>${monthLabel(x)}</option>`).join("")}</select>`) +
      stats([stat("Przychody", fmt(T.inc), "pos"), stat("Wydatki", fmt(T.exp), "neg"), stat("Bilans", fmtS(T.net), sign(T.net)),
             stat("Zostaje z przychodów", T.inc ? savings.toFixed(0) + "%" : "—", sign(savings))]) +
      stats([stat("Średnio wydatków dziennie", fmt(T.exp / days), "", plural(days, "dzień", "dni", "dni")),
             stat("Największa grupa wydatków", biggest ? esc(biggest.group) : "—", "", biggest ? (isLocked() && privGroups.has(biggest.group) ? "kwota ukryta" : fmt(biggest.total)) : ""),
             stat("Transfery (lokata, pożyczki)", fmtS(T.trans), sign(T.trans), "nie liczą się do bilansu"),
             stat("Liczba transakcji", String(list.length))]) +
      `<div class="grid-2 section">
        <div class="card"><div class="card-head"><div><h2>Wydatki</h2><p>Grupy i kategorie</p></div></div>${groupTable("exp", T.exp)}</div>
        <div class="card"><div class="card-head"><div><h2>Przychody</h2><p>Grupy i kategorie</p></div></div>${groupTable("inc", T.inc)}</div>
      </div>
      <div class="card section"><div class="card-head"><div><h2>Miesiące</h2><p>Kliknij nagłówek, aby sortować</p></div></div>
        ${renderTable("sum-months", [
          { key: "mk", label: "Miesiąc", get: r => r.mk, type: "html", cls: () => "strong" },
          { key: "inc", label: "Przychody", type: "money", cls: () => "pos" },
          { key: "exp", label: "Wydatki", type: "money", cls: () => "neg" },
          { key: "net", label: "Bilans", type: "signed" },
          { key: "bars", label: "Przychody / wydatki", sort: false, type: "html", width: "34%",
            get: r => `<div class="bar" style="margin-bottom:3px"><i class="pos" style="width:${r.inc / maxM * 100}%"></i></div><div class="bar"><i class="neg" style="width:${r.exp / maxM * 100}%"></i></div>` }
        ], monthRows.map(r => ({ ...r, mk: monthLabel(r.mk) })), { free: true })}
      </div>
      <div class="card"><div class="card-head"><div><h2>Grupy × miesiące</h2><p>Wynik netto każdej grupy (jak tabela przestawna)</p></div></div>
        <div class="tbl-wrap free"><table><thead><tr><th>Grupa</th>${asc.map(x => `<th class="r">${monthLabel(x, true)}</th>`).join("")}<th class="r">Razem</th></tr></thead><tbody>${
          groupsAll.map(g => { let s = 0; return `<tr><td class="strong"><span class="dot" style="background:${groupColor(g) || "var(--muted)"}"></span>${esc(g)}</td>${asc.map(x => { const v = pv(g, x); s += v; return `<td class="r ${sign(v)}">${v ? mg(g, fmt(v)) : "·"}</td>`; }).join("")}<td class="r strong ${sign(s)}">${mg(g, fmt(s))}</td></tr>`; }).join("")
        }</tbody><tfoot><tr><td>Bilans</td>${asc.map(x => { const v = totals(state.transactions.filter(t => monthOf(t.date) === x)).net; return `<td class="r ${sign(v)}">${fmt(v)}</td>`; }).join("")}<td class="r">${fmt(totals(state.transactions).net)}</td></tr></tfoot></table></div>
      </div>`;
    $("#sumMonth").addEventListener("change", e => { ui.month.sum = e.target.value; this.update(root); });
  }
};

/* =========================================================================
   BUDŻET – miesięczne limity na kategorie wydatków
   ========================================================================= */
PAGES.budzet = {
  title: "Budżet",
  sub: "Miesięczne limity na kategorie – wpisz limit, a pasek pokaże, ile zostało",
  render(root) { this.update(root); },
  update(root) {
    const all = months(state.transactions);
    if (!all.includes(thisMonth())) all.unshift(thisMonth());
    const m = ui.month.budget || thisMonth();
    const spent = new Map();
    for (const t of state.transactions) if (monthOf(t.date) === m && kindOf(t) === "exp") spent.set(t.category, (spent.get(t.category) || 0) - t.amount);
    const rows = state.categories.filter(c => c.kind === "exp" && !(isLocked() && c.private)).map(c => {
      const limit = Number(state.budgets[c.name]) || 0, s = spent.get(c.name) || 0;
      return { id: c.name, name: c.name, group: c.group, limit, spent: s, left: limit - s, p: limit ? pct(s, limit) : 0 };
    });
    const withLimit = rows.filter(r => r.limit > 0);
    const over = withLimit.filter(r => r.spent > r.limit);
    const L = sum(withLimit, r => r.limit), S = sum(withLimit, r => r.spent);
    root.innerHTML = pageHead(this, `<select id="budMonth" style="width:var(--btn-w)">${all.map(x => `<option value="${x}" ${x === m ? "selected" : ""}>${monthLabel(x)}</option>`).join("")}</select>`) +
      stats([stat("Suma limitów", fmt(L)), stat("Wydano (w kategoriach z limitem)", fmt(S), "neg"),
             stat("Zostało", fmt(L - S), sign(L - S)), stat("Przekroczone kategorie", String(over.length), over.length ? "neg" : "pos", over.map(o => o.name).join(", "))]) +
      `<div class="card">${renderTable("budget", [
        { key: "name", label: "Kategoria", type: "tag", color: r => catColor(r.name), sub: r => r.group },
        { key: "limit", label: "Limit miesięczny", type: "html", sort: false, width: "170px",
          get: r => `<input type="text" inputmode="decimal" data-budget="${esc(r.name)}" value="${r.limit ? String(r.limit).replace(".", ",") : ""}" placeholder="brak" style="text-align:right">` },
        { key: "spent", label: "Wydano", type: "money" },
        { key: "left", label: "Zostało", type: "html", get: r => r.limit ? `<span class="${sign(r.left)} strong">${fmt(r.left)}</span>` : '<span class="muted">—</span>' },
        { key: "p", label: "Wykorzystanie", type: "html", width: "26%",
          get: r => r.limit ? `<div class="row-gap" style="flex-wrap:nowrap"><div class="bar" style="flex:1"><i class="${r.p > 100 ? "neg" : r.p > 80 ? "warn" : "pos"}" style="width:${Math.min(100, r.p)}%"></i></div><span class="muted" style="width:44px;text-align:right">${r.p.toFixed(0)}%</span></div>` : "" }
      ], rows, { free: true, sort: { key: "spent", dir: -1 } })}</div>`;
    $("#budMonth").addEventListener("change", e => { ui.month.budget = e.target.value; this.update(root); });
    root.querySelectorAll("[data-budget]").forEach(inp => inp.addEventListener("change", () => {
      const v = inp.value.trim() ? parseMoney(inp.value) : 0;
      if (v === null) { toast("Limit musi być liczbą"); inp.focus(); return; }
      if (v) state.budgets[inp.dataset.budget] = v; else delete state.budgets[inp.dataset.budget];
      commit("Zapisano limit");
    }));
  }
};
