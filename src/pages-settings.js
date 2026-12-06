/* =========================================================================
   USTAWIENIA
   ========================================================================= */
function categoryForm(cat) {
  formModal({
    title: cat ? `Kategoria: ${cat.name}` : "Nowa kategoria",
    fields: [
      { key: "name", label: "Nazwa", required: true },
      { key: "group", label: "Grupa", required: true, list: "dl-groups", placeholder: "np. Sklepy, Rodzina, Biznes" },
      { key: "kind", label: "Rodzaj", type: "select", options: [["exp", "Wydatek"], ["inc", "Przychód"], ["trans", "Transfer (nie wlicza się do bilansu)"]], span: 2 },
      { key: "color", label: "Kolor kategorii", type: "color" },
      { key: "useColor", label: "Własny kolor (inaczej kolor grupy)", type: "check" },
      { key: "private", label: "Ukrywaj razem z kredytami (prywatna)", type: "check", span: 2 }
    ],
    values: cat ? { ...cat, useColor: !!cat.color, color: cat.color || state.groupColors[cat.group] || "#9e9e9e" } : { kind: "exp", color: "#9e9e9e" },
    onSave: v => {
      v.color = v.useColor ? v.color : "";
      delete v.useColor;
      const clash = state.categories.find(c => c !== cat && c.name.toLowerCase() === v.name.toLowerCase());
      if (clash && !cat) return "Taka kategoria już istnieje.";
      if (cat && v.name !== cat.name) {
        // zmiana nazwy (albo scalenie z istniejącą) – przepinamy transakcje, budżet i ustawienia
        for (const t of state.transactions) if (t.category === cat.name) t.category = clash ? clash.name : v.name;
        if (state.budgets[cat.name] !== undefined) { state.budgets[clash ? clash.name : v.name] = state.budgets[cat.name]; delete state.budgets[cat.name]; }
        for (const k of ["dinkaExpCat", "dinkaPayCat"]) if (state.settings[k] === cat.name) state.settings[k] = clash ? clash.name : v.name;
        if (clash) { state.categories = state.categories.filter(c => c !== cat); commit(`Scalono z kategorią „${clash.name}”`); return; }
      }
      if (cat) Object.assign(cat, v); else state.categories.push(v);
      commit("Zapisano kategorię");
    }
  });
}

async function deleteCategory(name) {
  const used = state.transactions.filter(t => t.category === name).length;
  if (!used) {
    if (!(await confirmDelete(`kategorię „${name}”`))) return;
    state.categories = state.categories.filter(c => c.name !== name);
    delete state.budgets[name];
    commit("Usunięto kategorię");
    return;
  }
  formModal({
    title: `Usuń kategorię „${name}”`, saveLabel: "Przenieś i usuń",
    fields: [{ key: "target", label: `${used} transakcji przenieś do:`, type: "select", span: 2,
               options: () => categoryOptions().map(g => ({ group: g.group, items: g.items.filter(([v]) => v !== name) })) }],
    onSave: v => {
      for (const t of state.transactions) if (t.category === name) t.category = v.target;
      state.categories = state.categories.filter(c => c.name !== name);
      delete state.budgets[name];
      commit(`Przeniesiono ${used} transakcji do „${v.target}”`);
    }
  });
}

PAGES.ustawienia = {
  title: "Ustawienia",
  sub: "Wygląd, konta, majątek, kategorie i kopie zapasowe",
  render(root) { this.update(root); },
  update(root) {
    const s = state.settings;
    const counts = new Map();
    for (const t of state.transactions) counts.set(t.category, (counts.get(t.category) || 0) + 1);
    const preview = { light: ["#f3f5f4", "#ffffff", "#18211d"], dark: ["#111614", "#1a201d", "#e7ece9"], navy: ["#0e1424", "#151d31", "#e5eaf5"],
                      sepia: ["#f2ede3", "#fbf8f2", "#2e261c"], auto: ["linear-gradient(135deg,#f3f5f4 62%,#111614 62%)", "", "#18211d"] };
    const catRows = [...state.categories].map(c => ({ ...c, id: c.name, count: counts.get(c.name) || 0 }));
    const kindLabel = { exp: "Wydatek", inc: "Przychód", trans: "Transfer" };

    root.innerHTML = pageHead(this, btn("backup", "Kopia zapasowa") + btn("importData", "Importuj dane", "ghost")) +
      `<div class="grid-2 section">
        <div class="card"><div class="card-head"><div><h2>Motyw</h2><p>Kolory całej aplikacji</p></div></div>
          <div class="theme-grid">${THEMES.map(([k, l]) => {
            const p = preview[k];
            return `<button class="theme-tile ${s.theme === k ? "on" : ""}" data-act="theme" data-id="${k}" style="background:${p[0]};color:${p[2]}">${l}</button>`;
          }).join("")}</div>
          <p class="hint" style="margin-bottom:8px">Kolor akcentu</p>
          <div class="grid-6" style="gap:10px">${ACCENTS.map(([k, l, c]) => `<button class="swatch ${s.accent === k ? "on" : ""}" data-act="accent" data-id="${k}" style="background:${c}">${l}</button>`).join("")}</div>
        </div>
        <div class="card"><div class="card-head"><div><h2>Rozliczenia</h2><p>Osoba, z którą rozliczasz wspólne wydatki</p></div></div>
          <div class="form-grid">
            <label class="f">Imię (nazwa zakładki)<input id="setDinka" value="${esc(s.dinkaName)}"></label>
            <label class="f">&nbsp;<button class="btn block" data-act="saveDinka">Zapisz</button></label>
            <label class="f">Kategoria „wydatek za nią”<select id="setExpCat">${categoryOptions("exp").map(g => `<optgroup label="${esc(g.group)}">${g.items.map(([v]) => `<option ${v === s.dinkaExpCat ? "selected" : ""}>${esc(v)}</option>`).join("")}</optgroup>`).join("")}</select></label>
            <label class="f">Kategoria „jej zwrot”<select id="setPayCat">${categoryOptions("inc").map(g => `<optgroup label="${esc(g.group)}">${g.items.map(([v]) => `<option ${v === s.dinkaPayCat ? "selected" : ""}>${esc(v)}</option>`).join("")}</optgroup>`).join("")}</select></label>
          </div>
          <p class="hint" style="margin-top:12px">Transakcja w kategorii „wydatek za nią” albo z wpisaną kwotą „… oddaje” (jej część do zwrotu) dopisuje się do rozliczeń. Transakcja w kategorii „jej zwrot” zmniejsza dług.</p>
        </div>
      </div>
      <div class="grid-2 section">
        <div class="card"><div class="card-head"><div><h2>Ukrywanie kredytów</h2><p>${s.loanPass ? (isLocked() ? "🔒 Kredyty są teraz ukryte" : "🔓 Kredyty są teraz widoczne") : "Hasło nie jest ustawione – kredyty widzi każdy"}</p></div></div>
          <p class="hint" style="margin-bottom:14px">Po ustawieniu hasła kredyty, raty i kategorie oznaczone jako prywatne są zasłonięte na każdej stronie, dopóki nie podasz hasła. Hasło działa na wszystkich Twoich urządzeniach.</p>
          <div class="grid-2" style="gap:8px">${s.loanPass
            ? (isLocked() ? btn("unlock", "Odblokuj", "", 'style="width:100%"') : btn("lock", "Ukryj teraz", "", 'style="width:100%"')) + btn("setPass", "Zmień hasło", "ghost", 'style="width:100%"')
            : btn("setPass", "Ustaw hasło", "", 'style="width:100%"') + `<button class="btn ghost" disabled style="width:100%">Brak hasła</button>`}</div>
        </div>
        <div class="card"><div class="card-head"><div><h2>Chmura i urządzenia</h2><p>${cloudStatusText()}</p></div></div>
          <p class="hint" style="margin-bottom:14px">${cloudOn() ? (cloud.session ? `Zalogowano jako <b>${esc(cloud.session.email || "")}</b>. Zmiany zapisują się automatycznie i są widoczne na Twoich innych urządzeniach.` : "Nie zalogowano.") : "Chmura nie jest skonfigurowana – dane są tylko w tej przeglądarce."}</p>
          <div class="grid-2" style="gap:8px">${cloudOn() && cloud.session ? btn("syncNow", "Synchronizuj teraz", "", 'style="width:100%"') + btn("logout", "Wyloguj", "ghost", 'style="width:100%"') : `<button class="btn ghost" disabled style="width:100%">Tryb lokalny</button><button class="btn ghost" disabled style="width:100%">—</button>`}</div>
        </div>
      </div>
      <div class="grid-2 section">
        <div class="card"><div class="card-head"><div><h2>Konta</h2><p>Saldo = saldo początkowe + wszystkie transakcje</p></div>${btn("addAcc", "Dodaj konto", "ghost")}</div>
          ${renderTable("set-acc", [{ key: "name", label: "Konto", strong: true },
            { key: "start", label: "Saldo początkowe", type: "html", sort: false, get: r => `<input type="text" inputmode="decimal" data-start="${esc(r.name)}" value="${String(r.start).replace(".", ",")}" style="text-align:right">` },
            { key: "bal", label: "Saldo teraz (możesz wpisać)", type: "html", sort: false, get: r => `<input type="text" inputmode="decimal" data-now="${esc(r.name)}" value="${String(round2(accountBalance(r))).replace(".", ",")}" style="text-align:right;font-weight:650">` },
            { key: "a", label: "", type: "actions", render: r => state.transactions.some(t => t.account === r.name) || state.accounts.length === 1 ? "" : ibtn("delAcc", r.name, "del", "Usuń", true) }],
            state.accounts, { free: true })}
        </div>
        <div class="card"><div class="card-head"><div><h2>Majątek – pozycje ręczne</h2><p>Np. pożyczki dla znajomych, inwestycje (pokazywane na Pulpicie)</p></div>${btn("addAsset", "Dodaj pozycję", "ghost")}</div>
          ${renderTable("set-assets", [{ key: "name", label: "Pozycja", strong: true }, { key: "value", label: "Kwota", type: "money" },
            { key: "a", label: "", type: "actions", render: r => ibtn("editAsset", r.id, "edit", "Edytuj") + ibtn("delAsset", r.id, "del", "Usuń", true) }],
            state.assets, { free: true, empty: "Brak pozycji." })}
        </div>
      </div>
      <div class="card section"><div class="card-head"><div><h2>Kategorie</h2><p>Zmiana nazwy na istniejącą scala kategorie · usuwanie pozwala przenieść transakcje</p></div><div class="toolbar">${btn("groupColors", "Kolory grup", "ghost")}${btn("addCat", "Dodaj kategorię", "ghost")}</div></div>
        ${renderTable("set-cats", [{ key: "group", label: "Grupa", type: "tag", color: r => groupColor(r.group) }, { key: "name", label: "Kategoria", type: "tag", color: r => catColor(r.name) },
          { key: "private", label: "Prywatna", type: "bool" },
          { key: "kind", label: "Rodzaj", get: r => kindLabel[r.kind], cls: r => r.kind === "inc" ? "pos" : r.kind === "exp" ? "neg" : "muted" },
          { key: "count", label: "Transakcji", type: "num" },
          { key: "a", label: "", type: "actions", render: r => ibtn("editCat", r.name, "edit", "Edytuj") + ibtn("delCat", r.name, "del", "Usuń", true) }],
          catRows, { sort: { key: "group", dir: 1 } })}
      </div>
      <div class="card"><div class="card-head"><div><h2>Dane</h2><p>${storageBroken ? '<span class="neg strong">Przeglądarka nie zapisuje danych – zrób eksport przed zamknięciem!</span>' : `Dane są w tej przeglądarce · ostatnia kopia: ${s.lastBackup ? dateLabel(s.lastBackup) : "nigdy"}`}</p></div><div class="toolbar">${btn("restore", "Przywróć usunięte", "ghost")}</div></div>
        <div class="grid-4">${btn("backup", "Eksport kopii (JSON)", "", 'style="width:100%"')}${btn("importData", "Import kopii (JSON)", "ghost", 'style="width:100%"')}${btn("csvAll", "Transakcje do CSV", "ghost", 'style="width:100%"')}${btn("wipe", "Usuń wszystkie dane", "danger", 'style="width:100%"')}</div>
      </div>`;

    root.querySelectorAll("[data-start]").forEach(inp => inp.addEventListener("change", () => {
      const v = parseMoney(inp.value, true);
      if (v === null) { toast("Saldo musi być liczbą"); refresh(); return; }
      state.accounts.find(a => a.name === inp.dataset.start).start = v;
      commit("Zapisano saldo początkowe");
    }));
    root.querySelectorAll("[data-now]").forEach(inp => inp.addEventListener("change", () => {
      const v = parseMoney(inp.value, true);
      if (v === null) { toast("Saldo musi być liczbą"); refresh(); return; }
      const a = state.accounts.find(x => x.name === inp.dataset.now);
      a.start = round2(a.start + (v - accountBalance(a)));
      commit("Zapisano aktualne saldo");
    }));
    $("#setExpCat").addEventListener("change", e => { s.dinkaExpCat = e.target.value; commit("Zapisano"); });
    $("#setPayCat").addEventListener("change", e => { s.dinkaPayCat = e.target.value; commit("Zapisano"); });
  },
  actions: {
    theme: id => { state.settings.theme = id; applyTheme(); commit(); },
    accent: id => { state.settings.accent = id; applyTheme(); commit(); },
    saveDinka: () => { const v = $("#setDinka").value.trim(); if (!v) return toast("Wpisz imię"); state.settings.dinkaName = v; commit("Zapisano"); },
    addAcc: () => formModal({ title: "Nowe konto", fields: [{ key: "name", label: "Nazwa", required: true }, { key: "start", label: "Saldo początkowe", type: "money", neg: true }],
      onSave: v => { if (state.accounts.some(a => a.name.toLowerCase() === v.name.toLowerCase())) return "Takie konto już istnieje."; state.accounts.push(v); commit("Dodano konto"); } }),
    delAcc: async name => { if (await confirmDelete(`konto „${name}”`)) { state.accounts = state.accounts.filter(a => a.name !== name); commit("Usunięto"); } },
    addAsset: () => formModal({ title: "Nowa pozycja majątku", fields: [{ key: "name", label: "Nazwa", required: true }, { key: "value", label: "Kwota (zł)", type: "money", neg: true }],
      onSave: v => { state.assets.push({ id: uid(), ...v }); commit("Dodano"); } }),
    editAsset: id => { const a = state.assets.find(x => x.id === id); formModal({ title: "Edycja", fields: [{ key: "name", label: "Nazwa", required: true }, { key: "value", label: "Kwota (zł)", type: "money", neg: true }],
      values: a, onSave: v => { Object.assign(a, v); commit("Zapisano"); } }); },
    delAsset: async id => { const a = state.assets.find(x => x.id === id); if (await confirmDelete(a.name)) { state.assets = state.assets.filter(x => x.id !== id); commit("Usunięto"); } },
    addCat: () => categoryForm(),
    groupColors: () => {
      const groups = [...new Set(state.categories.map(c => c.group))];
      formModal({ title: "Kolory grup", fields: groups.map(g => ({ key: g, label: g, type: "color" })),
        values: Object.fromEntries(groups.map(g => [g, state.groupColors[g] || "#9e9e9e"])),
        onSave: v => { Object.assign(state.groupColors, v); commit("Zapisano kolory"); } });
    },
    setPass: () => {
      const has = !!state.settings.loanPass;
      formModal({
        title: has ? "Zmiana hasła do kredytów" : "Hasło do kredytów", saveLabel: "Zapisz hasło",
        fields: [...(has ? [{ key: "old", label: "Obecne hasło", type: "password", required: true, span: 2 }] : []),
                 { key: "p1", label: has ? "Nowe hasło (puste = usuń hasło)" : "Hasło", type: "password", required: !has },
                 { key: "p2", label: "Powtórz hasło", type: "password", required: !has }],
        onSave: v => {
          if (v.p1 !== v.p2) return "Hasła nie są takie same.";
          if (v.p1 && v.p1.length < 4) return "Hasło musi mieć co najmniej 4 znaki.";
          (async () => {
            if (has && await sha256(v.old) !== state.settings.loanPass) { toast("Błędne obecne hasło"); return; }
            state.settings.loanPass = v.p1 ? await sha256(v.p1) : "";
            ui.unlocked = false;
            try { sessionStorage.removeItem("nitro-unlocked"); } catch (_) {}
            commit(v.p1 ? "Hasło ustawione – kredyty ukryte" : "Hasło usunięte");
          })();
        }
      });
    },
    restore: () => openRestore(),
    syncNow: () => cloudSyncNow(),
    logout: () => cloudLogout(),
    editCat: name => categoryForm(state.categories.find(c => c.name === name)),
    delCat: name => deleteCategory(name),
    csvAll: () => exportCsv("transakcje_wszystkie", PAGES.transakcje.columns.concat([{ key: "desc", label: "Opis" }]), [...state.transactions].sort((a, b) => a.date.localeCompare(b.date))),
    wipe: async () => {
      const k = await ask("Usuwanie danych", "Na pewno usunąć WSZYSTKIE dane z tej przeglądarki? Najpierw zrób kopię zapasową.",
        [{ key: "no", label: "Anuluj", variant: "ghost" }, { key: "backup", label: "Najpierw kopia", variant: "ghost" }, { key: "yes", label: "Usuń wszystko", variant: "danger" }]);
      if (k === "backup") exportBackup();
      if (k !== "yes") return;
      const keep = { theme: state.settings.theme, accent: state.settings.accent };
      state = emptyState(); Object.assign(state.settings, keep);
      save(); location.hash = "#/pulpit"; go(); toast("Dane usunięte");
    }
  }
};

/* =========================================================================
   START
   ========================================================================= */
function startApp() {
  state = load();
  try { ui.unlocked = !!state.settings.loanPass && sessionStorage.getItem("nitro-unlocked") === state.settings.loanPass; } catch (_) {}
  applyTheme();
  refreshDatalists();
  go();
}
window.addEventListener("hashchange", go);
cloudBoot();
