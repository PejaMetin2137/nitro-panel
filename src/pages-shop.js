/* =========================================================================
   WSPÓLNY SZABLON STRONY Z LISTĄ – ten sam układ dla każdej listy sklepu
   nagłówek + przyciski · 4 statystyki · filtry · tabela
   ========================================================================= */
function listPage(cfg) {
  const page = {
    title: cfg.title, sub: cfg.sub, badge: cfg.badge,
    rows: () => (cfg.rows ? cfg.rows() : state[cfg.key]),
    render(root) {
      root.innerHTML = pageHead(page, (cfg.fields ? btn("add", cfg.addLabel || "Dodaj") : "") + (cfg.toolbar || "") + btn("csv", "Eksport CSV", "ghost")) +
        `<div id="lpStats"></div><div id="lpExtra"></div><div class="card"><div id="lpFilters"></div><div id="lpTable"></div></div>`;
      page.update(root);
    },
    update() {
      const all = page.rows();
      $("#lpStats").innerHTML = stats(cfg.stats(all));
      $("#lpExtra").innerHTML = cfg.extra ? cfg.extra(all) : "";
      $("#lpFilters").innerHTML = filterBar(cfg.id, cfg.filters || [{ key: "q", label: "Szukaj", type: "search", span: 2 }]);
      page.updateList();
    },
    updateList() {
      const f = k => filt(cfg.id, k);
      const q = (f("q") || "").toLowerCase();
      page.list = page.rows().filter(r => (!q || (cfg.searchText ? cfg.searchText(r) : JSON.stringify(r)).toLowerCase().includes(q)) && (!cfg.match || cfg.match(r, f)));
      const columns = cfg.columns.concat(cfg.fields || cfg.rowActions ? [{ key: "a", label: "", type: "actions", render: r =>
        (cfg.rowActions ? cfg.rowActions(r) : "") + (cfg.fields ? ibtn("edit", r.id, "edit", "Edytuj") + ibtn("del", r.id, "del", "Usuń", true) : "") }] : []);
      $("#lpTable").innerHTML = renderTable(cfg.id, columns, page.list, { sort: cfg.sort, empty: cfg.empty });
    },
    actions: Object.assign({
      add: () => openItemForm(cfg),
      edit: id => openItemForm(cfg, state[cfg.key].find(x => x.id === id)),
      del: async id => {
        const it = state[cfg.key].find(x => x.id === id);
        if (!(await confirmDelete(cfg.label ? cfg.label(it) : "tę pozycję"))) return;
        state[cfg.key] = state[cfg.key].filter(x => x.id !== id);
        if (cfg.afterDelete) cfg.afterDelete(it);
        commit("Usunięto");
      },
      toggle: (id, el) => { const it = state[cfg.key].find(x => x.id === id); it[el.dataset.key] = el.checked; commit(); },
      csv: () => exportCsv(cfg.csvName || cfg.id, cfg.columns, page.list)
    }, cfg.actions || {})
  };
  PAGES[cfg.id] = page;
  return page;
}

function openItemForm(cfg, item) {
  const fields = typeof cfg.fields === "function" ? cfg.fields(item) : cfg.fields;
  formModal({
    title: item ? "Edycja" : (cfg.addLabel || "Nowa pozycja"), fields, saveLabel: item ? "Zapisz" : "Dodaj",
    values: item ? (cfg.valuesOf ? cfg.valuesOf(item) : { ...item }) : (cfg.defaults ? cfg.defaults() : {}),
    onChange: cfg.onChange,
    onSave: v => {
      if (cfg.validate) { const e = cfg.validate(v, item); if (e) return e; }
      if (v.code !== undefined) v.code = normCode(v.code);
      if (item) { Object.assign(item, v); if (cfg.afterSave) cfg.afterSave(item, v, false); commit("Zapisano"); }
      else { const it = { id: uid(), ...v }; state[cfg.key].push(it); if (cfg.afterSave) cfg.afterSave(it, v, true); commit("Dodano"); }
    }
  });
}

/** Gdy wpiszesz ID z katalogu – nazwa uzupełni się sama. */
function codeAutofill(changed, vals, api) {
  if (changed === "code") { const n = catalogName(vals.code); if (n) api.set("name", n); }
}
/** Nowe ID (z nazwą) trafia do katalogu, żeby było znane w innych zakładkach. */
function rememberInCatalog(code, name) {
  code = normCode(code);
  if (code && name && !state.catalog.some(c => String(c.code).toLowerCase() === code.toLowerCase())) state.catalog.push({ code, name });
}
/** Sprzedaż (zakładka Sprzedane) od razu trafia do „Zarobek z LEGO” w Ewidencji lokaty – jedna pozycja powiązana ze sprzedażą. */
function syncEarning(s) {
  const i = state.legoEarnings.findIndex(e => e.soldId === s.id);
  if (!(s.price > 0)) { if (i >= 0) state.legoEarnings.splice(i, 1); return; }
  const e = { id: i >= 0 ? state.legoEarnings[i].id : uid(), soldId: s.id, date: s.date || "", what: `${s.code} ${s.name || ""}`.trim(), amount: round2(s.price) };
  if (i >= 0) state.legoEarnings[i] = e; else state.legoEarnings.push(e);
}
const unlinkEarning = s => { state.legoEarnings = state.legoEarnings.filter(e => e.soldId !== s.id); };
const KIND_OPTIONS = ["Zestaw", "Minifigurka", "Instrukcja", "Pudełko", "Inne"];
const PLATFORMS = ["Vinted", "OLX", "BrickLink", "Allegro", "Facebook", "Osobiście", "Inne"];
const legoCategory = (kind) => kind === "inc" ? (state.categories.find(c => c.name === "Sprzedaż LEGO") ? "Sprzedaż LEGO" : categoryOptions("inc")[0]?.items[0][0])
                                              : (state.categories.find(c => c.name === "Zakup towaru LEGO") ? "Zakup towaru LEGO" : categoryOptions("exp")[0]?.items[0][0]);

/* =========================================================================
   MAGAZYN (Stan) – liczony automatycznie z Ruchu
   ========================================================================= */
PAGES.magazyn = {
  title: "Magazyn",
  sub: "Stan liczony automatycznie z zakładki Ruch (kupno − sprzedaż)",
  render(root) {
    const all = !!state.settings.mgShowAll;
    root.innerHTML = pageHead(this, btn("buy", "Kupno") + btn("sell", "Sprzedaż", "ghost") +
      btn("toggleCols", all ? "Mniej kolumn" : "Więcej kolumn", "ghost") + btn("csv", "Eksport CSV", "ghost")) +
      `<div id="mgStats"></div><div class="card"><div id="mgFilters"></div><div id="mgTable"></div></div>`;
    this.update(root);
  },
  allColumns: [
    { key: "code", label: "ID", strong: true, width: "110px" },
    { key: "name", label: "Nazwa", width: "24%" },
    { key: "kind", label: "Kategoria", type: "tag" },
    { key: "bought", label: "Kupione", type: "num", extra: true },
    { key: "soldQty", label: "Sprzedane", type: "num", extra: true },
    { key: "qty", label: "Na stanie", type: "num", cls: r => r.qty > 0 ? "strong" : "muted" },
    { key: "adj", label: "Korekta", type: "html", cls: () => "r muted", get: r => r.adj ? (r.adj > 0 ? "+" : "") + r.adj : "" },
    { key: "spent", label: "Wydane", type: "money", extra: true },
    { key: "avgCost", label: "Koszt szt.", type: "money", get: r => r.avgCost || null, cls: () => "muted" },
    { key: "earned", label: "Uzyskane", type: "money", extra: true },
    { key: "profit", label: "Zysk ze sprzedanych", type: "html", cls: () => "r", sortVal: r => r.profit,
      get: r => r.soldQty || r.profitManual ? `<button class="lnk" data-act="profitInfo" data-id="${esc(r.code)}" title="${r.profitManual ? "Zysk wpisany ręcznie" : "Suma po każdej sprzedaży: (cena sprzedaży szt. − koszt szt.)"} – kliknij, żeby zobaczyć wyliczenie lub zmienić"><span class="${sign(r.profit)}">${fmtS(r.profit)}${r.profitManual ? " ✎" : r.noCost ? " *" : ""}</span></button>` : '<span class="muted">—</span>' },
    { key: "stockValue", label: "Wartość stanu", type: "html", cls: () => "r", sortVal: r => r.stockValue,
      get: r => r.qty > 0 || r.valueManual ? `<span class="${r.valueManual ? "strong" : "muted"}" title="${r.valueManual ? "Wartość wpisana ręcznie" : "Liczona z kosztu zakupu"}">${fmt(r.stockValue)}${r.valueManual ? " ✎" : ""}</span>` : "" },
    { key: "a", label: "", type: "actions", render: r => ibtn("editValue", r.code, "edit", "Zmień wartość stanu") + ibtn("moves", r.code, "list", "Pokaż ruchy") }
  ],
  get columns() { return state.settings.mgShowAll ? this.allColumns : this.allColumns.filter(c => !c.extra); },
  update() {
    const st = stock();
    const on = st.filter(s => s.qty > 0);
    const P = sum(st, s => s.profit);
    $("#mgStats").innerHTML = stats([
      stat("Pozycji na stanie", String(on.length), "", `${sum(on, s => s.qty)} szt.`),
      stat("Wartość towaru na stanie", fmt(sum(st, s => s.stockValue)), "", st.some(s => s.valueManual) ? "część wartości wpisana ręcznie (✎)" : "po cenie zakupu"),
      stat("Sprzedane za", fmt(sum(st, s => s.earned)), "price", `koszt tych sztuk: ${fmt(sum(st, s => s.soldCost))}`),
      stat("Zysk ze sprzedanych", fmtS(P), sign(P), st.some(s => s.profitManual) ? "część wpisana ręcznie (✎)" : st.some(s => s.noCost) ? "* część bez kosztu zakupu w Ruchu" : "suma: cena sprzedaży szt. − koszt szt.")
    ]);
    $("#mgFilters").innerHTML = filterBar("magazyn", [
      { key: "kind", label: "Kategoria", options: [["", "Wszystkie"], ["Zestaw", "Zestawy"], ["Minifigurka", "Minifigurki"], ["Inne", "Inne"]] },
      { key: "stock", label: "Stan", def: "on", options: [["on", "Tylko na stanie"], ["", "Wszystkie"], ["out", "Wyprzedane"]] },
      { key: "q", label: "Szukaj", type: "search", span: 2, placeholder: "ID lub nazwa…" }
    ]);
    this.updateList();
  },
  updateList() {
    const f = (k, d) => filt("magazyn", k, d);
    const q = f("q").toLowerCase(), s = f("stock", "on");
    this.list = stock().filter(r => (!f("kind") || r.kind === f("kind")) && (s === "" || (s === "on" ? r.qty > 0 : r.qty <= 0)) &&
      (!q || (r.code + " " + r.name).toLowerCase().includes(q)));
    $("#mgTable").innerHTML = renderTable("magazyn", this.columns, this.list, { sort: { key: "qty", dir: -1 }, empty: "Brak pozycji – dodaj kupno w zakładce Ruch." });
  },
  actions: {
    buy: () => moveForm("Kupno"),
    sell: () => moveForm("Sprzedaż"),
    toggleCols: () => { state.settings.mgShowAll = !state.settings.mgShowAll; saveLocal(); go(); },
    moves: code => { (ui.filters.ruch ||= {}).q = code; location.hash = "#/ruch"; },
    profitInfo: code => {
      const s = stock().find(x => x.code === code);
      const rows = state.moves.filter(m => m.type !== "Kupno" && normCode(m.code) === code).sort((a, b) => (a.date || "").localeCompare(b.date || ""))
        .map(m => ({ ...m, cost: s.avgCost, profit: m.qty * (m.price - s.avgCost) }));
      openModal(`${modalHead(`Zysk ze sprzedanych: ${code} ${s.name}`)}<div class="body">
        <p class="hint">Każda sprzedaż: (cena sprzedaży sztuki − koszt zakupu sztuki) × ilość. Koszt sztuki = wydane na kupno ÷ kupione sztuki (${fmt(s.spent)} ÷ ${s.bought} szt. = ${fmt(s.avgCost)}).</p>
        ${renderTable("mg-profit", [{ key: "date", label: "Data", type: "date" }, { key: "qty", label: "Szt.", type: "num" },
          { key: "price", label: "Sprzedaż szt.", type: "money" }, { key: "cost", label: "Koszt szt.", type: "money", cls: () => "muted" },
          { key: "profit", label: "Zysk", type: "signed" }], rows,
          { free: true, footer: `<td>Razem</td><td class="r">${sum(rows, r => r.qty)}</td><td></td><td></td><td class="r">${fmtS(sum(rows, r => r.profit))}</td>` })}
        ${s.profitManual ? `<p class="hint" style="margin-top:12px">Teraz w magazynie liczy się zysk <b>wpisany ręcznie: ${fmtS(s.profit)}</b> (wyliczony byłby ${fmtS(s.profitAuto)}).</p>` : ""}</div>
        <footer><button class="btn ghost" data-close>Zamknij</button><button class="btn" data-setprofit>Ustaw ręcznie</button></footer>`, true)
        .el.querySelector("[data-setprofit]").addEventListener("click", e => { e.target.closest(".overlay").remove(); PAGES.magazyn.actions.setProfit(code); });
    },
    setProfit: code => {
      const s = stock().find(x => x.code === code);
      formModal({
        title: `Zysk ze sprzedanych: ${code} ${s.name}`, saveLabel: "Zapisz zysk",
        fields: [{ key: "profit", label: `Zysk (zł, może być na minusie) – puste = liczony automatycznie (${fmtS(s.profitAuto)})`, span: 2, placeholder: "np. 120 albo -30" }],
        values: { profit: s.profitManual ? String(round2(s.profit)).replace(".", ",") : "" },
        onSave: v => {
          let c = state.catalog.find(x => normCode(x.code) === code);
          if (v.profit === "") { if (c) delete c.profitManual; return void commit("Zysk liczony automatycznie"); }
          const val = parseMoney(v.profit, true);
          if (val === null) return "Wpisz liczbę, np. 120 albo -30.";
          if (!c) { c = { code, name: s.name }; state.catalog.push(c); }
          c.profitManual = round2(val);
          commit(`Zysk ustawiony ręcznie: ${fmtS(c.profitManual)}`);
        }
      });
    },
    editValue: code => {
      const s = stock().find(x => x.code === code);
      const qty = Math.max(s.qty, 0);
      formModal({
        title: `Wartość stanu: ${code} ${s.name}`, saveLabel: "Zapisz wartość",
        fields: [{ key: "value", label: `Wartość całego stanu (${qty} szt.) w zł – puste = koszt zakupu`, type: "money", span: 2 }],
        values: { value: s.valueManual ? round2(s.stockValue) : "" },
        onSave: v => {
          if (v.value > 0 && !(qty > 0)) return "Nie ma tej pozycji na stanie – najpierw popraw ilość.";
          let c = state.catalog.find(x => normCode(x.code) === code);
          if (!c) { c = { code, name: s.name }; state.catalog.push(c); }
          if (!(v.value > 0)) delete c.unitValue;
          else c.unitValue = v.value / qty;
          commit(c.unitValue ? `Wartość stanu: ${fmt(v.value)}` : "Wartość liczona z kosztu zakupu");
        }
      });
    },
    csv: () => exportCsv("magazyn", PAGES.magazyn.allColumns.filter(c => c.key !== "a"), PAGES.magazyn.list)
  }
};

/* =========================================================================
   RUCH – kupno i sprzedaż (źródło magazynu)
   ========================================================================= */
function moveForm(type, move) {
  formModal({
    title: move ? "Edycja ruchu" : type === "Kupno" ? "Kupno towaru" : "Sprzedaż towaru",
    fields: [
      { key: "type", label: "Typ", type: "seg", options: [["Kupno", "Kupno"], ["Sprzedaż", "Sprzedaż"]] },
      { key: "date", label: "Data", type: "date" },
      { key: "code", label: "ID (numer zestawu / sw…)", required: true, list: "dl-codes" },
      { key: "name", label: "Nazwa", placeholder: "uzupełni się z katalogu" },
      { key: "qty", label: "Ilość", type: "int", required: true, min: 1 },
      { key: "price", label: "Cena za sztukę (zł)", type: "money", required: true },
      { key: "comment", label: "Komentarz", span: 2 },
      ...(move ? [] : [{ key: "toFinance", label: "Dodaj też do transakcji (finanse)", type: "check", span: 2 }])
    ],
    values: move ? { ...move, name: catalogName(move.code) } : { type, date: today(), qty: 1, toFinance: true },
    onChange: codeAutofill,
    onSave: v => {
      const code = normCode(v.code);
      rememberInCatalog(code, v.name);
      const data = { type: v.type, date: v.date, code, qty: v.qty, price: v.price, comment: v.comment };
      if (move) Object.assign(move, data);
      else {
        state.moves.push({ id: uid(), ...data });
        if (v.toFinance && v.price * v.qty > 0) {
          const inc = v.type === "Sprzedaż";
          addTransaction({ date: v.date || today(), amount: inc ? v.qty * v.price : -v.qty * v.price, name: `${code} ${v.name || ""}`.trim(),
                           desc: `${v.qty} szt. · ${v.comment || (inc ? "sprzedaż" : "zakup")}`, category: legoCategory(inc ? "inc" : "exp") }, true);
        }
      }
      commit(move ? "Zapisano" : `${v.type}: ${code} × ${v.qty}`);
    }
  });
}
listPage({
  id: "ruch", key: "moves", title: "Ruch", sub: "Każde kupno i sprzedaż – z tego liczy się magazyn",
  toolbar: btn("buy", "Kupno", "") + btn("sell", "Sprzedaż", "ghost"),
  columns: [
    { key: "date", label: "Data", type: "date", width: "100px" },
    { key: "type", label: "Typ", type: "tag", tagCls: r => r.type === "Kupno" ? "neg" : "pos" },
    { key: "code", label: "ID", strong: true },
    { key: "name", label: "Nazwa", get: r => catalogName(r.code) },
    { key: "qty", label: "Ilość", type: "num" },
    { key: "price", label: "Cena/szt.", type: "money" },
    { key: "total", label: "Kwota", type: "signed", get: r => (r.type === "Kupno" ? -1 : 1) * r.qty * r.price },
    { key: "comment", label: "Komentarz", cls: () => "muted" }
  ],
  fields: null,
  rowActions: r => ibtn("editMove", r.id, "edit", "Edytuj") + ibtn("delMove", r.id, "del", "Usuń", true),
  searchText: r => r.code + " " + catalogName(r.code) + " " + r.comment,
  filters: [
    { key: "type", label: "Typ", options: [["", "Wszystkie"], ["Kupno", "Kupno"], ["Sprzedaż", "Sprzedaż"]] },
    { key: "q", label: "Szukaj", type: "search", span: 2, placeholder: "ID, nazwa, komentarz…" }
  ],
  match: (r, f) => !f("type") || r.type === f("type"),
  stats: rows => {
    const b = rows.filter(r => r.type === "Kupno"), s = rows.filter(r => r.type === "Sprzedaż");
    return [stat("Ruchów", String(rows.length)), stat("Kupno", fmt(sum(b, r => r.qty * r.price)), "neg", `${sum(b, r => r.qty)} szt.`),
            stat("Sprzedaż", fmt(sum(s, r => r.qty * r.price)), "pos", `${sum(s, r => r.qty)} szt.`),
            (() => { const p = sum(stock(), x => x.profit); return stat("Zysk ze sprzedanych", fmtS(p), sign(p), "przychód − koszt sprzedanych sztuk"); })()];
  },
  actions: {
    buy: () => moveForm("Kupno"), sell: () => moveForm("Sprzedaż"),
    editMove: id => moveForm(null, state.moves.find(m => m.id === id)),
    delMove: async id => { const m = state.moves.find(x => x.id === id); if (await confirmDelete(`${m.type} ${m.code} × ${m.qty}`)) { state.moves = state.moves.filter(x => x.id !== id); commit("Usunięto"); } }
  },
  empty: "Brak ruchów."
});

/* =========================================================================
   KATALOG (Dane) – ID → nazwa
   ========================================================================= */
listPage({
  id: "katalog", key: "catalog", title: "Katalog", sub: "Słownik ID → nazwa, używany we wszystkich zakładkach sklepu",
  rows: () => { const st = new Map(stock().map(s => [s.code, s.qty])); return state.catalog.map(c => ({ ...c, id: c.id || (c.id = uid()), kind: itemKind(c.code), qty: st.get(normCode(c.code)) || 0 })); },
  addLabel: "Dodaj do katalogu",
  columns: [{ key: "code", label: "ID", strong: true, width: "130px" }, { key: "name", label: "Nazwa" }, { key: "kind", label: "Kategoria", type: "tag" },
            { key: "qty", label: "Na stanie", type: "num", cls: r => r.qty > 0 ? "strong" : "muted" },
            { key: "stockAdj", label: "Korekta ręczna", type: "html", cls: () => "r muted", get: r => r.stockAdj ? (r.stockAdj > 0 ? "+" : "") + r.stockAdj : "" }],
  fields: [{ key: "code", label: "ID", required: true }, { key: "name", label: "Nazwa", required: true },
           { key: "qty", label: "Na stanie (szt.) – wpisz, ile faktycznie masz", type: "int", span: 2 }],
  valuesOf: item => { const st = stock().find(x => x.code === normCode(item.code)); return { ...item, qty: st ? st.qty : 0 }; },
  afterSave: (item, v) => {
    const st = stock().find(x => x.code === normCode(item.code));
    const fromMoves = st ? st.qty - (st.adj || 0) : 0;
    item.stockAdj = (Number(v.qty) || 0) - fromMoves;
    delete item.qty; delete item.kind;
  },
  validate: (v, item) => state.catalog.some(c => c !== item && String(c.code).toLowerCase() === normCode(v.code).toLowerCase()) ? "To ID już jest w katalogu." : null,
  filters: [{ key: "kind", label: "Kategoria", options: [["", "Wszystkie"], ["Zestaw", "Zestawy"], ["Minifigurka", "Minifigurki"], ["Inne", "Inne"]] },
            { key: "q", label: "Szukaj", type: "search", span: 2, placeholder: "ID lub nazwa…" }],
  match: (r, f) => !f("kind") || r.kind === f("kind"),
  searchText: r => r.code + " " + r.name,
  label: it => `${it.code} ${it.name}`,
  stats: rows => [stat("Pozycji w katalogu", String(rows.length)), stat("Zestawy", String(rows.filter(r => r.kind === "Zestaw").length)),
                  stat("Minifigurki", String(rows.filter(r => r.kind === "Minifigurka").length)), stat("Na stanie", String(rows.filter(r => r.qty > 0).length))],
  sort: { key: "code", dir: 1 }
});

/* =========================================================================
   WYSTAWIONE (Sklep – zestawy i minifigurki info)
   ========================================================================= */
function sellListing(id) {
  const l = state.listings.find(x => x.id === id);
  formModal({
    title: `Przenieś do sprzedanych: ${l.code} ${l.name}`,
    fields: [
      { key: "date", label: "Data sprzedaży", type: "date", required: true },
      { key: "price", label: "Cena sprzedaży (zł)", type: "money", required: true },
      { key: "platform", label: "Gdzie sprzedano", type: "select", options: PLATFORMS },
      { key: "qty", label: "Ilość", type: "int", min: 1 },
      { key: "cost", label: "Koszt zakupu sztuki (zł) – z magazynu, możesz zmienić", type: "money", span: 2 },
      { key: "toMoves", label: "Dodaj sprzedaż do Ruchu (magazyn)", type: "check", span: 2 },
      { key: "toFinance", label: "Dodaj przychód do transakcji (finanse)", type: "check", span: 2 }
    ],
    values: { date: today(), price: l.price, platform: "Vinted", qty: 1, toMoves: l.kind === "Zestaw" || l.kind === "Minifigurka", toFinance: true,
              cost: round2((stock().find(s => s.code === normCode(l.code)) || {}).avgCost || 0) || "" },
    saveLabel: "Przenieś do sprzedanych",
    onSave: v => {
      const qty = v.qty || 1;
      const sale = { id: uid(), date: v.date, code: l.code, name: l.name, kind: l.kind, price: v.price, cost: round2((v.cost || 0) * qty), platform: v.platform, note: l.comment || "", earn: true };
      state.sold.push(sale);
      syncEarning(sale);
      if (v.toMoves) state.moves.push({ id: uid(), date: v.date, type: "Sprzedaż", code: l.code, qty, price: round2(v.price / qty), comment: v.platform });
      if (v.toFinance && v.price > 0) addTransaction({ date: v.date, amount: v.price, name: `${l.code} ${l.name}`.trim(), desc: `${l.kind} · ${v.platform}`, category: legoCategory("inc") }, true);
      state.listings = state.listings.filter(x => x.id !== id);
      commit(`Sprzedano za ${fmt(v.price)} – przeniesiono do „Sprzedane”`);
    }
  });
}
listPage({
  id: "wystawione", key: "listings", title: "Wystawione", sub: "Aktualne oferty · „Sprzedane →” przenosi rzecz do zakładki Sprzedane",
  badge: () => state.listings.length || "", addLabel: "Nowa oferta",
  columns: [
    { key: "sell", label: "", type: "html", sort: false, get: r => `<button class="rowbtn" data-act="sellIt" data-id="${esc(r.id)}">Sprzedane →</button>` },
    { key: "kind", label: "Rodzaj", type: "tag" },
    { key: "code", label: "ID", strong: true },
    { key: "name", label: "Nazwa", sub: r => r.comment },
    { key: "photos", label: "Zdjęcia", type: "toggle" },
    { key: "packed", label: "Zapakowane", type: "toggle" },
    { key: "price", label: "Cena", type: "money", cls: () => "strong" }
  ],
  fields: [
    { key: "kind", label: "Rodzaj", type: "select", options: KIND_OPTIONS },
    { key: "code", label: "ID", required: true, list: "dl-codes" },
    { key: "name", label: "Nazwa", required: true, span: 2 },
    { key: "comment", label: "Opis (stan, braki)", type: "textarea", span: 2 },
    { key: "price", label: "Cena w ofercie (zł)", type: "money" },
    { key: "photos", label: "Zdjęcia zrobione", type: "check" },
    { key: "packed", label: "Zapakowane", type: "check" }
  ],
  defaults: () => ({ kind: "Zestaw" }),
  onChange: codeAutofill,
  afterSave: it => rememberInCatalog(it.code, it.name),
  rowActions: r => ibtn("sellIt", r.id, "sell", "Przenieś do sprzedanych"),
  filters: [
    { key: "kind", label: "Rodzaj", options: [["", "Wszystkie"], ...KIND_OPTIONS.map(k => [k, k])] },
    { key: "todo", label: "Do zrobienia", options: [["", "Wszystkie"], ["photos", "Bez zdjęć"], ["packed", "Niezapakowane"]] },
    { key: "q", label: "Szukaj", type: "search", span: 2 }
  ],
  match: (r, f) => (!f("kind") || r.kind === f("kind")) && (!f("todo") || !r[f("todo")]),
  label: it => `${it.code} ${it.name}`,
  stats: rows => [stat("Ofert", String(rows.length), "", `wartość: ${fmt(sum(rows, r => r.price))}`),
                  stat("Gotowe do wysyłki", String(rows.filter(r => r.photos && r.packed).length), "", "ze zdjęciami i zapakowane"),
                  stat("Bez zdjęć", String(rows.filter(r => !r.photos).length), rows.some(r => !r.photos) ? "warn" : "pos"),
                  stat("Niezapakowane", String(rows.filter(r => !r.packed).length), rows.some(r => !r.packed) ? "warn" : "pos")],
  toolbar: btn("restore", "Przywróć usunięte", "ghost"),
  actions: { sellIt: id => sellListing(id), restore: () => openRestore("listings") }
});

/* =========================================================================
   SPRZEDANE
   ========================================================================= */
/* =========================================================================
   IMPORT SPRZEDAŻY Z BRICKECONOMY (Sales Ledger CSV) – z przeliczeniem waluty kursem NBP
   ========================================================================= */
/** Prosty parser CSV (obsługuje pola w cudzysłowach z przecinkami). */
function parseCsv(text) {
  const rows = []; let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; } else field += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(field); rows.push(row); row = []; field = ""; }
    else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const head = (rows.shift() || []).map(h => h.trim());
  return rows.filter(r => r.some(v => v.trim())).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] || "").trim()])));
}
const beDate = d => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d || ""); return m ? `${m[3]}-${m[2]}-${m[1]}` : ""; };
const beCode = r => r.Type === "Set" ? normCode(r.Number.replace(/-1$/, "")) : normCode(r.Number);

/** Kursy średnie NBP (tabela A) z zakresu dat; zwraca mapę data → kurs. */
async function fetchNbpRates(currency, from, to) {
  const res = await fetch(`https://api.nbp.pl/api/exchangerates/rates/a/${currency.toLowerCase()}/${from}/${to}/?format=json`);
  if (!res.ok) throw new Error("NBP: " + res.status);
  const data = await res.json();
  return new Map(data.rates.map(r => [r.effectiveDate, r.mid]));
}
/** Kurs z ostatniego dnia roboczego PRZED datą sprzedaży (zasada jak przy rozliczeniach podatkowych). */
function rateBefore(rates, date) {
  const days = [...rates.keys()].sort();
  let best = null;
  for (const d of days) { if (d < date) best = d; else break; }
  return best ? rates.get(best) : rates.get(days[0]);
}
function addDays(iso, n) { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); }

async function importBrickEconomy(file) {
  let rows;
  try { rows = parseCsv(await file.text()); } catch (e) { return toast("Nie udało się odczytać pliku"); }
  rows = rows.filter(r => r.Number && r["Sold price"] !== undefined);
  if (!rows.length) return ask("Import", "To nie wygląda na eksport „Sales Ledger” z BrickEconomy.", [{ key: "ok", label: "OK" }]);
  formModal({
    title: `Import ${rows.length} sprzedaży z BrickEconomy`, saveLabel: "Importuj",
    fields: [
      { key: "currency", label: "Waluta w pliku", type: "select", options: [["EUR", "EUR – euro"], ["USD", "USD – dolar"], ["GBP", "GBP – funt"], ["PLN", "PLN – złotówki"]] },
      { key: "rate", label: "Kurs zapasowy (gdy NBP niedostępny)", type: "money", placeholder: "np. 4,30" },
      { key: "platform", label: "Gdzie sprzedano (dla wszystkich)", type: "select", options: ["", ...PLATFORMS] },
      { key: "replace", label: "Zastąp pozycje bez ceny o tym samym ID", type: "check" }
    ],
    values: { currency: "EUR", replace: true, platform: "" },
    onSave: v => { runBeImport(rows, v); }
  });
}

async function runBeImport(rows, opt) {
  let rates = null, source = "1:1";
  if (opt.currency !== "PLN") {
    const dates = rows.map(r => beDate(r["Sold date"])).filter(Boolean).sort();
    const from = addDays(dates[0] || today(), -10), to = dates[dates.length - 1] || today();
    try { rates = await fetchNbpRates(opt.currency, from, to); source = "kursy NBP"; }
    catch (e) {
      if (!opt.rate) return ask("Brak kursu", "Nie udało się pobrać kursów z NBP. Wpisz kurs zapasowy i spróbuj ponownie.", [{ key: "ok", label: "OK" }]);
      source = `stały kurs ${String(opt.rate).replace(".", ",")}`;
    }
  }
  const toPln = (amount, date) => {
    if (opt.currency === "PLN") return amount;
    const r = rates ? rateBefore(rates, date || today()) : opt.rate;
    return round2(amount * r);
  };
  const existingKeys = new Set(state.sold.map(s => s.beKey).filter(Boolean));
  const codes = new Set(rows.map(beCode));
  let removed = 0;
  if (opt.replace) {
    const before = state.sold.length;
    state.sold = state.sold.filter(s => !(codes.has(normCode(s.code)) && !s.price && !s.beKey));
    removed = before - state.sold.length;
  }
  let added = 0, skipped = 0;
  const seen = new Map();
  for (const r of rows) {
    const date = beDate(r["Sold date"]);
    const base = `${r.Number}|${r["Sold date"]}|${r["Sold price"]}|${r["Paid price"]}`;
    const n = (seen.get(base) || 0) + 1; seen.set(base, n);
    const key = `${base}|${n}`;                 // identyczne wiersze (np. 10× ta sama figurka) liczymy osobno
    if (existingKeys.has(key)) { skipped++; continue; }
    const qty = Number(r.Qty) || 1;
    const price = toPln((Number(r["Sold price"]) || 0) - (Number(r.Fees) || 0), date);
    const cost = toPln(Number(r["Paid price"]) || 0, date);
    state.sold.push({
      id: uid(), beKey: key, date, code: beCode(r), name: r.Name || catalogName(beCode(r)),
      kind: r.Type === "Set" ? "Zestaw" : r.Type === "Minifig" ? "Minifigurka" : "Inne",
      price, cost, platform: opt.platform || r["Sale channel"] || "",
      note: [r["Sale condition"], r["Acquired notes"]].filter(Boolean).join(" · ")
    });
    rememberInCatalog(beCode(r), r.Name);
    added++;
  }
  commit();
  ask("Import zakończony", `Dodano: ${added} sprzedaży (${source}).\nUsunięto starych pozycji bez ceny: ${removed}.\nPominięto już zaimportowane: ${skipped}.`, [{ key: "ok", label: "OK" }]);
}

listPage({
  id: "sprzedane", key: "sold", title: "Sprzedane", sub: "Historia sprzedaży ze sklepu · ceny w złotówkach",
  addLabel: "Dodaj sprzedaż",
  toolbar: btn("beImport", "Import BrickEconomy", "ghost") + btn("clearSold", "Usuń sprzedaże", "ghost"),
  columns: [
    { key: "date", label: "Data", type: "date", width: "100px" },
    { key: "code", label: "ID", strong: true },
    { key: "name", label: "Nazwa", sub: r => r.note },
    { key: "kind", label: "Rodzaj", type: "tag", get: r => r.kind || itemKind(r.code) },
    { key: "platform", label: "Gdzie", cls: () => "muted" },
    { key: "cost", label: "Koszt", type: "money", get: r => r.cost || null, cls: () => "muted" },
    { key: "price", label: "Cena", type: "money", get: r => r.price || null, cls: () => "strong price" },
    { key: "profit", label: "Zysk", type: "html", cls: () => "r", sortVal: r => r.cost ? r.price - r.cost : -1e9,
      get: r => r.cost && r.price ? `<span class="strong ${sign(r.price - r.cost)}">${fmtS(r.price - r.cost)}</span>` : '<span class="muted">—</span>' }
  ],
  fields: [
    { key: "date", label: "Data", type: "date" },
    { key: "platform", label: "Gdzie sprzedano", type: "select", options: ["", ...PLATFORMS] },
    { key: "code", label: "ID", required: true, list: "dl-codes" },
    { key: "name", label: "Nazwa" },
    { key: "price", label: "Cena sprzedaży (zł)", type: "money" },
    { key: "cost", label: "Koszt zakupu (zł)", type: "money" },
    { key: "kind", label: "Rodzaj", type: "select", options: KIND_OPTIONS },
    { key: "note", label: "Uwagi" }
  ],
  defaults: () => ({ date: today(), kind: "Minifigurka" }),
  onChange: codeAutofill,
  afterSave: (it, v, isNew) => { if (isNew) it.earn = true; if (it.earn) syncEarning(it); },
  afterDelete: it => unlinkEarning(it),
  filters: [
    { key: "month", label: "Miesiąc", options: () => [["", "Wszystkie"], ...months(state.sold).map(m => [m, monthLabel(m)])] },
    { key: "kind", label: "Rodzaj", options: [["", "Wszystkie"], ...KIND_OPTIONS.map(k => [k, k])] },
    { key: "price", label: "Cena", options: [["", "Wszystkie"], ["no", "Bez ceny"], ["yes", "Z ceną"]] },
    { key: "q", label: "Szukaj", type: "search", span: 2 }
  ],
  match: (r, f) => (!f("month") || monthOf(r.date) === f("month")) && (!f("kind") || (r.kind || itemKind(r.code)) === f("kind")) &&
                   (!f("price") || (f("price") === "yes") === !!r.price),
  label: it => `${it.code} ${it.name}`,
  stats: rows => {
    const m = rows.filter(r => monthOf(r.date) === thisMonth());
    const withCost = rows.filter(r => r.cost && r.price);
    const profit = sum(withCost, r => r.price - r.cost);
    return [stat("Sprzedanych pozycji", String(rows.length), "", `${rows.filter(r => !r.price).length} bez ceny`),
            stat("Suma sprzedaży", fmt(sum(rows, r => r.price)), "price"),
            stat("Zysk", fmtS(profit), sign(profit), `${withCost.length} pozycji ze znanym kosztem`),
            stat("W tym miesiącu", fmt(sum(m, r => r.price)), "", plural(m.length, "sprzedaż", "sprzedaże", "sprzedaży"))];
  },
  actions: {
    clearSold: async () => {
      const imported = state.sold.filter(x => x.beKey).length;
      const k = await ask("Usuwanie sprzedaży",
        `W zakładce jest ${state.sold.length} sprzedaży, w tym ${imported} z importu BrickEconomy.\nCo usunąć? Ruch i transakcje zostają bez zmian.`,
        [{ key: "no", label: "Anuluj", variant: "ghost" }, ...(imported ? [{ key: "be", label: "Tylko z importu", variant: "ghost" }] : []),
         { key: "all", label: "Wszystkie", variant: "danger" }]);
      if (k === "be") { state.sold = state.sold.filter(x => !x.beKey); commit(`Usunięto ${imported} zaimportowanych sprzedaży`); }
      if (k === "all") { const n = state.sold.length; state.sold.forEach(unlinkEarning); state.sold = []; commit(`Usunięto ${n} sprzedaży`); }
    },
    beImport: () => {
      const inp = document.createElement("input");
      inp.type = "file"; inp.accept = ".csv,text/csv";
      inp.addEventListener("change", () => { if (inp.files[0]) importBrickEconomy(inp.files[0]); });
      inp.click();
    }
  },
  sort: { key: "date", dir: -1 }
});

/* =========================================================================
   WYDATKI SKLEPOWE – brakujące elementy, reklama, wizytówki, opakowania…
   ========================================================================= */
const SHOP_EXP_TYPES = ["Brakujące elementy", "Reklama", "Opakowania i wysyłka", "Narzędzia i materiały", "Odsprzedaż / zwrot", "Inne"];
const shopExpCategory = type => {
  const want = type === "Brakujące elementy" ? "Części i braki" : type === "Opakowania i wysyłka" ? "Wysyłki" : "Opłaty, materiały i magazyn";
  return state.categories.some(c => c.name === want) ? want : legoCategory("exp");
};
listPage({
  id: "wydatki", key: "shopExpenses", title: "Wydatki sklepowe", sub: "Brakujące elementy, reklama, wizytówki, opakowania – koszty prowadzenia sklepu",
  addLabel: "Dodaj wydatek",
  columns: [
    { key: "date", label: "Data", type: "date", width: "100px" },
    { key: "type", label: "Rodzaj", type: "tag", tagCls: r => r.amount < 0 ? "pos" : "" },
    { key: "what", label: "Opis", strong: true },
    { key: "amount", label: "Kwota", type: "money", cls: r => r.amount < 0 ? "pos" : "neg" }
  ],
  fields: [
    { key: "date", label: "Data", type: "date" },
    { key: "type", label: "Rodzaj", type: "select", options: SHOP_EXP_TYPES },
    { key: "what", label: "Opis", required: true, span: 2, placeholder: "np. Wizytówki, części do 7676" },
    { key: "amount", label: "Kwota (zł) – minus = zwrot / odsprzedaż", type: "money", required: true, neg: true },
    { key: "toFinance", label: "Dodaj też do transakcji", type: "check" }
  ],
  defaults: () => ({ date: today(), type: "Brakujące elementy", toFinance: true }),
  afterSave: (it, v, isNew) => {
    if (isNew && v.toFinance && v.amount) addTransaction({ date: v.date || today(), amount: -v.amount, name: v.what, desc: v.type, category: v.amount > 0 ? shopExpCategory(v.type) : "Zwroty" }, true);
    delete it.toFinance;
  },
  filters: [{ key: "type", label: "Rodzaj", options: [["", "Wszystkie"], ...SHOP_EXP_TYPES.map(t => [t, t])] }, { key: "q", label: "Szukaj", type: "search", span: 2 }],
  match: (r, f) => !f("type") || r.type === f("type"),
  label: it => `${it.what} (${fmt(it.amount)})`,
  stats: rows => [stat("Razem", fmt(sum(rows, r => r.amount)), "neg"),
                  stat("Brakujące elementy", fmt(sum(rows.filter(r => r.type === "Brakujące elementy"), r => r.amount))),
                  stat("Reklama", fmt(sum(rows.filter(r => r.type === "Reklama"), r => r.amount))),
                  stat("Pozostałe", fmt(sum(rows.filter(r => !["Brakujące elementy", "Reklama"].includes(r.type)), r => r.amount)))],
  sort: { key: "date", dir: -1 }
});

/** Rozliczenie dużego zamówienia: zestawy + instrukcje + pudełka + wydatki sklepowe. */
function mixSettlement() {
  const rows = [
    { name: "Zestawy", page: "duze", cost: sum(state.bigOrder, r => r.paid + r.extra), sold: sum(state.bigOrder, r => r.sold) },
    { name: "Instrukcje mix", page: "instrukcje", cost: state.mixMeta.instrMix.cost || 0, sold: sum(state.instrMix, r => r.sold) },
    { name: "Pudełka mix", page: "pudelka", cost: state.mixMeta.boxMix.cost || 0, sold: sum(state.boxMix, r => r.sold) },
    { name: "Wydatki sklepowe", page: "wydatki", cost: sum(state.shopExpenses.filter(e => e.amount > 0), e => e.amount), sold: -sum(state.shopExpenses.filter(e => e.amount < 0), e => e.amount) }
  ];
  return { rows, cost: sum(rows, r => r.cost), sold: sum(rows, r => r.sold) };
}

/* =========================================================================
   LOTA I MIXY
   ========================================================================= */
listPage({
  id: "duze", key: "bigOrder", title: "Duże zamówienie", sub: "Zestawy z dużego zakupu: koszt, sprzedaż, zysk i kompletność",
  addLabel: "Dodaj zestaw",
  columns: [
    { key: "code", label: "Numer", strong: true },
    { key: "name", label: "Nazwa", sub: r => r.missing },
    { key: "paid", label: "Zapłacone", type: "money" },
    { key: "sim", label: "Symulacja", type: "money", get: r => r.sim || null, cls: () => "muted" },
    { key: "extra", label: "Dodatkowo", type: "money", get: r => r.extra || null },
    { key: "sold", label: "Sprzedane", type: "money", get: r => r.sold || null, cls: () => "pos" },
    { key: "profit", label: "Zysk", type: "signed", get: r => r.sold - r.paid - r.extra },
    { key: "figs", label: "Figurki", type: "toggle" }, { key: "box", label: "Pudełko", type: "toggle" },
    { key: "instr", label: "Instr.", type: "toggle" }, { key: "complete", label: "Komplet", type: "toggle" },
    { key: "sorted", label: "Posort.", type: "toggle" }, { key: "listed", label: "Wyst.", type: "toggle" }
  ],
  fields: [
    { key: "code", label: "Numer", list: "dl-codes" }, { key: "name", label: "Nazwa", required: true },
    { key: "paid", label: "Zapłacone (baza)", type: "money" }, { key: "extra", label: "Dodatkowo (części itp.)", type: "money" },
    { key: "sim", label: "Symulacja wartości", type: "money" }, { key: "sold", label: "Sprzedane za", type: "money" },
    { key: "missing", label: "Braki / uwagi", type: "textarea", span: 2 },
    { key: "figs", label: "Figurki", type: "check" }, { key: "box", label: "Pudełko", type: "check" },
    { key: "instr", label: "Instrukcja", type: "check" }, { key: "complete", label: "Komplet", type: "check" },
    { key: "sorted", label: "Posortowane", type: "check" }, { key: "listed", label: "Wystawione", type: "check" }
  ],
  onChange: codeAutofill,
  filters: [
    { key: "state", label: "Status", options: [["", "Wszystkie"], ["sold", "Sprzedane"], ["unsold", "Niesprzedane"], ["listed", "Wystawione"], ["complete", "Komplet"]] },
    { key: "q", label: "Szukaj", type: "search", span: 2 }
  ],
  match: (r, f) => !f("state") || (f("state") === "sold" ? r.sold > 0 : f("state") === "unsold" ? !r.sold : r[f("state")]),
  label: it => `${it.code} ${it.name}`,
  stats: rows => {
    const t = mixSettlement();
    return [stat("Koszt całości", fmt(t.cost), "neg", "zestawy + mixy + wydatki sklepowe"), stat("Sprzedane łącznie", fmt(t.sold), "pos"),
            stat("Wynik całego zamówienia", fmtS(t.sold - t.cost), sign(t.sold - t.cost)), stat("Symulacja wartości", fmt(sum(rows, r => r.sim)), "", "szacunek niesprzedanych zestawów")];
  },
  extra: () => {
    const t = mixSettlement();
    return `<div class="card section"><div class="card-head"><div><h2>Rozliczenie całego zamówienia</h2><p>Instrukcje i pudełka liczą się z ich zakładek, koszty dodatkowe z „Wydatków sklepowych”</p></div></div>
      ${renderTable("mix-settle", [{ key: "name", label: "Część", type: "html", get: r => `<a href="#/${r.page}" class="strong" style="color:inherit">${esc(r.name)}</a>` },
        { key: "cost", label: "Koszt", type: "money", cls: () => "neg" }, { key: "sold", label: "Sprzedane", type: "money", cls: () => "pos" },
        { key: "res", label: "Wynik", type: "signed", get: r => r.sold - r.cost }], t.rows,
        { free: true, footer: `<td>Razem</td><td class="r">${fmt(t.cost)}</td><td class="r">${fmt(t.sold)}</td><td class="r strong ${sign(t.sold - t.cost)}">${fmtS(t.sold - t.cost)}</td>` })}</div>`;
  }
});

listPage({
  id: "figurki", key: "figMix", title: "Figurki mix", sub: "Mix minifigurek: koszt, cena, sprzedaż i zarobek",
  addLabel: "Dodaj figurkę",
  columns: [
    { key: "code", label: "Numer", strong: true },
    { key: "name", label: "Nazwa", sub: r => r.cond },
    { key: "buy", label: "Zakup", type: "money" },
    { key: "price", label: "Cena", type: "money" },
    { key: "sale", label: "Sprzedaż", type: "money", get: r => r.sale || null, cls: () => "pos" },
    { key: "earn", label: "Zarobek", type: "signed", get: r => r.sale ? r.sale - r.buy : 0 },
    { key: "soldF", label: "Sprzedana", type: "bool", get: r => r.sale > 0 }
  ],
  fields: [
    { key: "code", label: "Numer", list: "dl-codes" }, { key: "name", label: "Nazwa", required: true },
    { key: "cond", label: "Stan / braki", span: 2 },
    { key: "buy", label: "Koszt zakupu (zł)", type: "money" }, { key: "price", label: "Cena (zł)", type: "money" },
    { key: "sale", label: "Sprzedano za (zł)", type: "money" }
  ],
  onChange: codeAutofill,
  rowActions: r => r.sale ? "" : ibtn("sellFig", r.id, "sell", "Sprzedana"),
  filters: [{ key: "st", label: "Status", def: "", options: [["", "Wszystkie"], ["unsold", "Niesprzedane"], ["sold", "Sprzedane"]] }, { key: "q", label: "Szukaj", type: "search", span: 2 }],
  match: (r, f) => !f("st") || (f("st") === "sold") === (r.sale > 0),
  label: it => `${it.code} ${it.name}`,
  stats: rows => {
    const s = rows.filter(r => r.sale > 0);
    return [stat("Figurek", String(rows.length), "", `${rows.length - s.length} niesprzedanych`), stat("Wartość cen (niesprzedane)", fmt(sum(rows.filter(r => !r.sale), r => r.price))),
            stat("Sprzedane", fmt(sum(s, r => r.sale)), "pos", `${s.length} szt.`), stat("Zarobek", fmtS(sum(s, r => r.sale - r.buy)), sign(sum(s, r => r.sale - r.buy)), `koszt całego mixu: ${fmt(sum(rows, r => r.buy))}`)];
  },
  actions: {
    sellFig: id => { const f = state.figMix.find(x => x.id === id); formModal({ title: `Sprzedana: ${f.name}`, saveLabel: "Zapisz",
      fields: [{ key: "sale", label: "Cena sprzedaży (zł)", type: "money", required: true }, { key: "toFinance", label: "Dodaj przychód do transakcji", type: "check" }],
      values: { sale: f.price, toFinance: false },
      onSave: v => { f.sale = v.sale; if (v.toFinance) addTransaction({ date: today(), amount: v.sale, name: `${f.code} ${f.name}`.trim(), desc: "Figurki mix", category: legoCategory("inc") }, true); commit("Zapisano sprzedaż"); } }); }
  }
});

const mixPage = (id, key, title, sub, withListed) => listPage({
  id, key, title, sub, addLabel: "Dodaj",
  toolbar: btn("mixCost", "Koszt mixu", "ghost"),
  columns: [
    { key: "code", label: "Numer", strong: true },
    { key: "name", label: "Nazwa", get: r => r.name || catalogName(r.code) },
    { key: "cond", label: "Stan", type: "tag" },
    { key: "price", label: "Cena", type: "money", get: r => r.price || null },
    { key: "bl", label: "BL wystawione", type: "toggle" },
    ...(withListed ? [{ key: "listed", label: "Wystawione", type: "toggle" }] : []),
    { key: "sold", label: "Sprzedane za", type: "money", get: r => r.sold || null, cls: () => "pos strong" }
  ],
  fields: [
    { key: "code", label: "Numer", list: "dl-codes" }, { key: "name", label: "Nazwa" },
    { key: "cond", label: "Stan", type: "select", options: ["Bardzo dobry", "Dobry", "OK", "Słaby", ""] }, { key: "price", label: "Cena (zł)", type: "money" },
    { key: "sold", label: "Sprzedane za (zł)", type: "money" },
    { key: "bl", label: "Wystawione na BL", type: "check" }, ...(withListed ? [{ key: "listed", label: "Wystawione", type: "check" }] : [])
  ],
  defaults: () => ({ cond: "Bardzo dobry" }),
  onChange: codeAutofill,
  rowActions: r => r.sold ? "" : ibtn("sellMix", r.id, "sell", "Sprzedane"),
  filters: [{ key: "st", label: "Status", options: [["", "Wszystkie"], ["unsold", "Niesprzedane"], ["sold", "Sprzedane"]] },
            { key: "bl", label: "BrickLink", options: [["", "Wszystkie"], ["yes", "Wystawione"], ["no", "Niewystawione"]] }, { key: "q", label: "Szukaj", type: "search", span: 2 }],
  match: (r, f) => (!f("bl") || (f("bl") === "yes") === !!r.bl) && (!f("st") || (f("st") === "sold") === r.sold > 0),
  label: it => `${it.code || it.name}`,
  stats: rows => {
    const cost = state.mixMeta[key].cost || 0, sold = sum(rows, r => r.sold);
    return [stat("Pozycji", String(rows.length), "", `${rows.filter(r => !r.sold).length} niesprzedanych`), stat("Koszt mixu", fmt(cost), "neg", "przycisk „Koszt mixu” zmienia"),
            stat("Sprzedane", fmt(sold), "pos"), stat("Wynik", fmtS(sold - cost), sign(sold - cost), "trafia do rozliczenia dużego zamówienia")];
  },
  actions: {
    mixCost: () => formModal({ title: `Koszt mixu: ${title}`, fields: [{ key: "cost", label: "Ile zapłaciłeś za cały mix (zł)", type: "money", span: 2 }],
      values: { cost: state.mixMeta[key].cost }, onSave: v => { state.mixMeta[key].cost = v.cost; commit("Zapisano koszt mixu"); } }),
    sellMix: rid => { const it = state[key].find(x => x.id === rid); formModal({ title: `Sprzedane: ${it.code} ${it.name || catalogName(it.code)}`, saveLabel: "Zapisz",
      fields: [{ key: "sold", label: "Cena sprzedaży (zł)", type: "money", required: true }, { key: "toFinance", label: "Dodaj przychód do transakcji", type: "check" }],
      values: { sold: it.price, toFinance: true },
      onSave: v => { it.sold = v.sold; if (v.toFinance && v.sold) addTransaction({ date: today(), amount: v.sold, name: `${it.code} ${it.name || catalogName(it.code)}`.trim(), desc: title, category: legoCategory("inc") }, true); commit("Zapisano sprzedaż"); } }); }
  }
});
mixPage("instrukcje", "instrMix", "Instrukcje mix", "Instrukcje z mixu – stan i wystawienie na BrickLink", false);
mixPage("pudelka", "boxMix", "Pudełka mix", "Pudełka z mixu – stan, kwota i wystawienie", true);

/* =========================================================================
   COBI – osobny mix (poza magazynem i katalogiem LEGO)
   ========================================================================= */
listPage({
  id: "cobi", key: "cobi", title: "COBI", sub: "Zestawy COBI – osobno od magazynu i katalogu LEGO",
  addLabel: "Dodaj zestaw",
  columns: [
    { key: "code", label: "Numer zestawu", strong: true },
    { key: "name", label: "Nazwa zestawu" },
    { key: "series", label: "Seria", type: "tag" },
    { key: "complete", label: "Komplet", type: "toggle" },
    { key: "value", label: "Wartość", type: "money", get: r => r.value || null },
    { key: "soldPrice", label: "Kwota sprzedaży", type: "money", get: r => r.soldPrice || null, cls: () => "strong price" }
  ],
  fields: [
    { key: "code", label: "Numer zestawu", required: true },
    { key: "name", label: "Nazwa zestawu", required: true },
    { key: "series", label: "Seria", list: "dl-cobi-series", placeholder: "np. Historical Collection" },
    { key: "value", label: "Wartość (zł)", type: "money" },
    { key: "soldPrice", label: "Kwota sprzedaży (zł) – puste = niesprzedany", type: "money", span: 2 },
    { key: "complete", label: "Komplet", type: "check", span: 2 }
  ],
  defaults: () => ({ complete: true }),
  filters: [
    { key: "series", label: "Seria", options: () => [["", "Wszystkie"], ...cobiSeries().map(x => [x, x])] },
    { key: "st", label: "Status", options: [["", "Wszystkie"], ["unsold", "Niesprzedane"], ["sold", "Sprzedane"], ["incomplete", "Bez kompletu"]] },
    { key: "q", label: "Szukaj", type: "search", span: 2 }
  ],
  match: (r, f) => (!f("series") || (r.series || "") === f("series")) &&
                   (!f("st") || (f("st") === "incomplete" ? !r.complete : (f("st") === "sold") === (r.soldPrice > 0))),
  searchText: r => `${r.code} ${r.name} ${r.series || ""}`,
  label: it => `${it.code} ${it.name}`,
  stats: rows => {
    const sold = rows.filter(r => r.soldPrice > 0), left = rows.filter(r => !(r.soldPrice > 0));
    return [stat("Zestawów", String(rows.length), "", `${left.length} niesprzedanych`),
            stat("Komplet", `${rows.filter(r => r.complete).length} / ${rows.length}`, rows.some(r => !r.complete) ? "warn" : ""),
            stat("Wartość (niesprzedane)", fmt(sum(left, r => r.value))),
            stat("Sprzedane za", fmt(sum(sold, r => r.soldPrice)), "price", plural(sold.length, "zestaw", "zestawy", "zestawów"))];
  },
  sort: { key: "code", dir: 1 }
});

/* =========================================================================
   INSTRUKCJE ITP. (DOM) – rzeczy z domu na sprzedaż
   ========================================================================= */
listPage({
  id: "dom", key: "homeItems", title: "Instrukcje itp. (dom)", sub: "Instrukcje i inne rzeczy z domu na sprzedaż",
  addLabel: "Dodaj pozycję",
  columns: [
    { key: "code", label: "Numer", strong: true },
    { key: "name", label: "Nazwa" },
    { key: "cond", label: "Stan", cls: () => "muted" },
    { key: "price", label: "Cena sprzedaży", type: "money", get: r => r.price || null, cls: () => "strong" }
  ],
  fields: [
    { key: "code", label: "Numer", required: true },
    { key: "name", label: "Nazwa", required: true },
    { key: "cond", label: "Stan", placeholder: "np. bardzo dobry, lekko zagięta" },
    { key: "price", label: "Cena sprzedaży (zł)", type: "money" }
  ],
  searchText: r => `${r.code} ${r.name} ${r.cond || ""}`,
  label: it => `${it.code} ${it.name}`,
  stats: rows => [stat("Pozycji", String(rows.length)),
                  stat("Suma cen", fmt(sum(rows, r => r.price)), "pos"),
                  stat("Bez ceny", String(rows.filter(r => !r.price).length), rows.some(r => !r.price) ? "warn" : ""),
                  stat("Średnia cena", fmt(rows.filter(r => r.price).length ? sum(rows, r => r.price) / rows.filter(r => r.price).length : 0))],
  sort: { key: "code", dir: 1 }
});
