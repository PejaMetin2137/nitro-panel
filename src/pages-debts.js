/* =========================================================================
   KREDYTY
   ========================================================================= */
function loanStats(l) {
  const inst = [...l.installments].sort((a, b) => a.date.localeCompare(b.date));
  const paid = inst.filter(i => i.paid);
  const next = inst.find(i => !i.paid);
  return { inst, paidCount: paid.length, total: inst.length, paidSum: sum(paid, i => i.amount), left: loanLeft(l), next, all: sum(inst, i => i.amount) };
}

/** Oznaczenie raty jako zapłaconej – z opcją dodania wydatku do finansów. */
function installmentTx(loan, inst) {
  const n = loanStats(loan).inst.indexOf(inst) + 1;
  return addTransaction({ date: inst.date <= today() ? inst.date : today(), amount: -inst.amount, name: loan.name,
                          desc: `Rata ${n}/${loan.installments.length}`, category: pickCategory("Raty kredytów", "exp") }, true);
}
async function toggleInstallment(loan, inst) {
  if (inst.paid) {
    let removeTx = false;
    if (inst.txId) {
      const k = await ask("Cofnięcie raty", "Ta rata ma wydatek w transakcjach. Usunąć go też?",
        [{ key: "no", label: "Anuluj", variant: "ghost" }, { key: "keep", label: "Zostaw wydatek", variant: "ghost" }, { key: "del", label: "Usuń wydatek", variant: "danger" }]);
      if (!k || k === "no") { refresh(); return; }
      removeTx = k === "del";
    }
    inst.paid = false;
    if (removeTx) state.transactions = state.transactions.filter(t => t.id !== inst.txId);
    inst.txId = null;
    commit(removeTx ? "Rata cofnięta – usunięto też wydatek" : "Rata oznaczona jako niezapłacona");
    return;
  }
  const k = await ask("Zapłacona rata", `${loan.name}: ${fmt(inst.amount)} (termin ${dateLabel(inst.date)}).\nCzy dodać ten wydatek do transakcji?`,
    [{ key: "no", label: "Anuluj", variant: "ghost" }, { key: "only", label: "Tylko oznacz", variant: "ghost" }, { key: "tx", label: "Oznacz i dodaj" }]);
  if (!k || k === "no") { refresh(); return; }
  inst.paid = true;
  if (k === "tx") {
    const m = findMatchingTx(inst.amount, inst.date <= today() ? inst.date : today(), [pickCategory("Raty kredytów", "exp")], 10);
    inst.txId = m ? m.id : installmentTx(loan, inst).id;
  } else inst.noTx = true;
  commit("Rata zapłacona");
}

function loanForm(loan) {
  const isNew = !loan;
  const fields = isNew ? [
    { key: "name", label: "Nazwa kredytu", required: true, placeholder: "np. Rata Santander", span: 2 },
    { key: "amount", label: "Kwota raty (zł)", type: "money", required: true },
    { key: "count", label: "Liczba rat", type: "int", required: true, min: 1 },
    { key: "first", label: "Data pierwszej raty", type: "date", required: true },
    { key: "paidCount", label: "Ile rat już zapłacono", type: "int" },
    { key: "note", label: "Notatka", type: "textarea", span: 2, placeholder: "np. bank, oprocentowanie, numer umowy" }
  ] : [
    { key: "name", label: "Nazwa kredytu", required: true, span: 2 },
    { key: "note", label: "Notatka", type: "textarea", span: 2 }
  ];
  formModal({
    title: isNew ? "Nowy kredyt" : "Edycja kredytu", fields, saveLabel: isNew ? "Dodaj kredyt" : "Zapisz",
    values: isNew ? { first: today(), paidCount: 0 } : loan,
    onSave: v => {
      if (isNew) {
        if (v.amount <= 0) return "Kwota raty musi być większa od zera.";
        if (v.count > 600) return "Maksymalnie 600 rat.";
        if (v.paidCount > v.count) return "Zapłaconych rat nie może być więcej niż wszystkich.";
        const installments = Array.from({ length: v.count }, (_, i) => ({ id: uid(), date: addMonths(v.first, i), amount: v.amount, paid: i < v.paidCount }));
        state.loans.push({ id: uid(), name: v.name, note: v.note, installments });
        commit(`Dodano kredyt: ${v.name} (${v.count} rat)`);
      } else {
        Object.assign(loan, { name: v.name, note: v.note });
        commit("Zapisano");
      }
    }
  });
}

/** Harmonogram: każdą ratę można zmienić (kwota, data), odhaczyć albo usunąć. */
function scheduleModal(loanId) {
  const draw = () => {
    const loan = state.loans.find(l => l.id === loanId);
    if (!loan) return m.close();
    const s = loanStats(loan);
    m.el.querySelector(".body").innerHTML = stats([
      stat("Rat zapłaconych", `${s.paidCount} / ${s.total}`), stat("Zapłacono", fmt(s.paidSum), "pos"),
      stat("Zostało do spłaty", fmt(s.left), "neg"), stat("Następna rata", s.next ? dateLabel(s.next.date) : "—", "", s.next ? fmt(s.next.amount) : "spłacony")
    ]) + `<div class="tbl-wrap"><table><thead><tr><th style="width:56px">Nr</th><th>Termin</th><th class="r">Kwota</th><th class="c">Zapłacona</th><th></th></tr></thead><tbody>${
      s.inst.map((i, n) => `<tr><td class="muted">${n + 1}.</td>
        <td style="width:180px"><input type="date" data-f="date" data-i="${i.id}" value="${i.date}"></td>
        <td class="r" style="width:150px"><input type="text" inputmode="decimal" data-f="amount" data-i="${i.id}" value="${String(i.amount).replace(".", ",")}" style="text-align:right"></td>
        <td class="c"><input type="checkbox" data-f="paid" data-i="${i.id}" ${i.paid ? "checked" : ""}></td>
        <td class="r">${i.txId ? '<span class="tag acc">w transakcjach</span> ' : i.paid ? `<button class="ibtn" data-f="addtx" data-i="${i.id}" title="Dodaj wydatek do transakcji">${ICON.list}</button> ` : ""}<button class="ibtn danger" data-f="del" data-i="${i.id}" title="Usuń ratę">${ICON.del}</button></td></tr>`).join("")
    }</tbody></table></div>`;
  };
  const m = openModal(`${modalHead("Harmonogram rat")}<div class="body"></div><footer><button class="btn ghost" data-add>Dodaj ratę</button><button class="btn" data-close>Gotowe</button></footer>`, true);
  m.el.querySelector("header h3").textContent = "Harmonogram: " + state.loans.find(l => l.id === loanId).name;
  draw();
  const find = id => { const loan = state.loans.find(l => l.id === loanId); return [loan, loan.installments.find(i => i.id === id)]; };
  m.el.addEventListener("change", async e => {
    const f = e.target.dataset.f; if (!f) return;
    const [loan, inst] = find(e.target.dataset.i);
    if (f === "date" && e.target.value) { inst.date = e.target.value; commit(); }
    if (f === "amount") { const v = parseMoney(e.target.value); if (v === null) { toast("Kwota musi być liczbą"); draw(); return; } inst.amount = v; commit(); }
    if (f === "paid") { e.target.checked = inst.paid; await toggleInstallment(loan, inst); draw(); }
  });
  m.el.addEventListener("click", async e => {
    const b = e.target.closest("[data-f=del]"), add = e.target.closest("[data-add]"), tx = e.target.closest("[data-f=addtx]");
    const loan = state.loans.find(l => l.id === loanId);
    if (tx) { const inst = loan.installments.find(i => i.id === tx.dataset.i); inst.txId = installmentTx(loan, inst).id; inst.noTx = false; commit("Dodano wydatek do transakcji"); draw(); return; }
    if (b) {
      if (!(await confirmDelete("tę ratę"))) return;
      loan.installments = loan.installments.filter(i => i.id !== b.dataset.i);
      commit(); draw();
    }
    if (add) {
      const last = loanStats(loan).inst.slice(-1)[0];
      loan.installments.push({ id: uid(), date: last ? addMonths(last.date, 1) : today(), amount: last ? last.amount : 0, paid: false });
      commit(); draw();
    }
  });
}

/** Zapłacone raty bez transakcji. Najpierw łączymy je z istniejącymi wpisami (np. z Excela), resztę pokazujemy do przejrzenia. */
function missingInstallmentTx() {
  const from = monthOf(addMonths(thisMonth() + "-01", -2)) + "-01";
  const cat = pickCategory("Raty kredytów", "exp");
  const out = [];
  for (const l of state.loans) for (const i of l.installments) {
    if (!i.paid || i.txId || i.noTx || i.date < from) continue;
    const m = findMatchingTx(i.amount, i.date, [cat], 10);
    if (m) { i.txId = m.id; continue; }
    out.push({ l, i });
  }
  return out;
}
function reviewInstallments() {
  const list = missingInstallmentTx();
  saveLocal();
  reviewMissingModal("Zapłacone raty bez wydatku w transakcjach",
    "Zaznaczone dopiszę do transakcji jako wydatek „Raty kredytów”. Jeśli ratę masz już wpisaną ręcznie pod inną nazwą, odznacz ją.",
    list.map(x => ({ ...x, date: x.i.date, label: x.l.name, amount: -x.i.amount })),
    res => {
      let n = 0;
      for (const r of res) { if (r.add) { r.i.txId = installmentTx(r.l, r.i).id; n++; } else r.i.noTx = true; }
      commit(`Dodano do transakcji: ${plural(n, "rata", "raty", "rat")}`);
    });
}

PAGES.kredyty = {
  title: "Kredyty",
  private: true,
  sub: "Raty, sumy i harmonogram każdego kredytu",
  badge: () => isLocked() ? "" : state.loans.flatMap(l => l.installments).filter(i => !i.paid && monthOf(i.date) <= thisMonth()).length || "",
  render(root) { this.update(root); },
  update(root) {
    if (isLocked()) {
      root.innerHTML = `<div class="card lockbox"><h1 style="margin-top:0">🔒 Kredyty są ukryte</h1>
        <p class="hint">Podaj hasło, żeby je zobaczyć. Po zamknięciu karty przeglądarki znów się ukryją.</p>
        <form id="unlockForm" class="row-gap"><input type="password" name="pass" placeholder="Hasło" autocomplete="current-password"><button class="btn" type="submit">Odblokuj</button></form>
        <div class="err" id="unlockErr"></div></div>`;
      const f = $("#unlockForm");
      f.elements.pass.focus();
      f.addEventListener("submit", async e => {
        e.preventDefault();
        if (await unlockLoans(f.elements.pass.value)) { refresh(); toast("Kredyty odblokowane"); }
        else { $("#unlockErr").textContent = "Błędne hasło."; f.elements.pass.select(); }
      });
      return;
    }
    const m = thisMonth();
    const all = state.loans.flatMap(l => l.installments.map(i => ({ ...i, loanId: l.id })));
    const thisM = all.filter(i => monthOf(i.date) === m);
    const overdue = all.filter(i => !i.paid && i.date < today());
    const next = all.filter(i => !i.paid).sort((a, b) => a.date.localeCompare(b.date))[0];

    // tabela miesięczna: zaległe + 12 kolejnych miesięcy
    const monthsList = Array.from({ length: 12 }, (_, k) => monthOf(addMonths(m + "-01", k)));
    const rows = monthsList.map(mk => {
      const r = { id: mk, mk, total: 0, paid: 0 };
      for (const l of state.loans) {
        const v = sum(l.installments.filter(i => monthOf(i.date) === mk), i => i.amount);
        r[l.id] = v; r.total += v;
        r.paid += sum(l.installments.filter(i => monthOf(i.date) === mk && i.paid), i => i.amount);
      }
      r.left = r.total - r.paid;
      return r;
    });
    const loanCols = state.loans.map(l => ({ key: l.id, label: l.name, type: "money", get: r => r[l.id] || null, sort: false }));

    const missingInst = missingInstallmentTx();
    root.innerHTML = pageHead(this, btn("newLoan", "Nowy kredyt") + btn("csvMonths", "Eksport CSV", "ghost") + (state.settings.loanPass ? btn("lock", "Ukryj kredyty", "ghost") : "")) +
      (missingInst.length ? `<div class="banner"><span><b>${plural(missingInst.length, "zapłacona rata", "zapłacone raty", "zapłaconych rat")} bez wydatku w transakcjach</b> – saldo konta może się przez to nie zgadzać.</span>${btn("reviewInst", "Przejrzyj")}</div>` : "") +
      (state.settings.loanPass ? "" : `<div class="banner"><span>Kredyty są widoczne dla każdego, kto ma dostęp do aplikacji. Ustaw hasło, żeby je ukryć np. przy pokazywaniu aplikacji.</span>${btn("goPrivacy", "Ustaw hasło")}</div>`) +
      (overdue.length ? `<div class="banner"><span><b>Zaległe raty: ${overdue.length}</b> na kwotę ${fmt(sum(overdue, i => i.amount))} – jeśli są zapłacone, odhacz je w harmonogramie.</span>${btn("goOverdue", "Pokaż", "ghost", `data-id="${overdue[0].loanId}"`)}</div>` : "") +
      stats([
        stat("Zostało do spłaty", fmt(loansLeft()), "neg", plural(state.loans.length, "kredyt", "kredyty", "kredytów")),
        stat(`Raty – ${monthLabel(m)}`, fmt(sum(thisM, i => i.amount)), "", `zapłacono ${fmt(sum(thisM.filter(i => i.paid), i => i.amount))}`),
        stat("Do zapłaty w tym miesiącu", fmt(sum(thisM.filter(i => !i.paid), i => i.amount)), sum(thisM.filter(i => !i.paid), i => i.amount) ? "warn" : "pos"),
        stat("Najbliższa rata", next ? dateLabel(next.date) : "—", "", next ? `${state.loans.find(l => l.id === next.loanId).name} · ${fmt(next.amount)}` : "brak")
      ]) +
      `<div class="card section"><div class="card-head"><div><h2>Raty miesięcznie</h2><p>Suma rat wszystkich kredytów na 12 miesięcy do przodu</p></div></div>
        ${renderTable("loan-months", [{ key: "mk", label: "Miesiąc", get: r => monthLabel(r.mk), sort: false, strong: true }, ...loanCols,
          { key: "total", label: "Razem", type: "money", sort: false, cls: () => "strong" },
          { key: "paid", label: "Zapłacono", type: "money", sort: false, cls: () => "pos" },
          { key: "left", label: "Do zapłaty", type: "money", sort: false, cls: r => r.left ? "warn strong" : "muted" }], rows, { free: true })}
      </div>
      <div class="grid-2">${state.loans.map(l => {
        const s = loanStats(l);
        return `<div class="card"><div class="card-head"><div><h2>${esc(l.name)}</h2><p>${esc(l.note || `${s.total} rat · ${fmt(s.all)} łącznie`)}</p></div><span class="tag ${s.left ? "" : "pos"}">${s.left ? `${s.paidCount}/${s.total} rat` : "spłacony"}</span></div>
          <div class="grid-2" style="gap:12px;margin-bottom:12px">
            <div><span class="muted">Zapłacono</span><div class="strong pos" style="font-size:18px">${fmt(s.paidSum)}</div></div>
            <div><span class="muted">Zostało</span><div class="strong neg" style="font-size:18px">${fmt(s.left)}</div></div>
            <div><span class="muted">Następna rata</span><div class="strong">${s.next ? `${dateLabel(s.next.date)} · ${fmt(s.next.amount)}` : "—"}</div></div>
            <div><span class="muted">Ostatnia rata</span><div class="strong">${s.inst.length ? dateLabel(s.inst[s.inst.length - 1].date) : "—"}</div></div>
          </div>
          <div class="bar" style="margin-bottom:16px"><i class="pos" style="width:${pct(s.paidSum, s.all)}%"></i></div>
          <div class="grid-4" style="gap:8px">
            ${s.next ? btn("payNext", "Zapłać ratę", "", `data-id="${l.id}" style="width:100%"`) : `<button class="btn ghost" disabled style="width:100%">Spłacony</button>`}
            ${btn("schedule", "Harmonogram", "ghost", `data-id="${l.id}" style="width:100%"`)}
            ${btn("editLoan", "Edytuj", "ghost", `data-id="${l.id}" style="width:100%"`)}
            ${btn("delLoan", "Usuń", "ghost", `data-id="${l.id}" style="width:100%"`)}
          </div></div>`;
      }).join("") || `<div class="card span-all"><p class="hint">Brak kredytów. Dodaj pierwszy przyciskiem „Nowy kredyt”.</p></div>`}</div>`;
    this.rows = rows; this.loanCols = loanCols;
  },
  actions: {
    newLoan: () => loanForm(),
    reviewInst: () => reviewInstallments(),
    goPrivacy: () => { location.hash = "#/ustawienia"; },
    editLoan: id => loanForm(state.loans.find(l => l.id === id)),
    schedule: id => scheduleModal(id),
    goOverdue: id => scheduleModal(id),
    payNext: id => { const l = state.loans.find(x => x.id === id); const n = loanStats(l).next; if (n) toggleInstallment(l, n); },
    delLoan: async id => {
      const l = state.loans.find(x => x.id === id);
      if (!(await confirmDelete(`kredyt „${l.name}” z całym harmonogramem`))) return;
      state.loans = state.loans.filter(x => x.id !== id);
      commit("Usunięto kredyt");
    },
    csvMonths: () => { const p = PAGES.kredyty; exportCsv("raty_miesiecznie", [{ key: "mk", label: "Miesiąc" }, ...p.loanCols, { key: "total", label: "Razem" }, { key: "paid", label: "Zapłacono" }, { key: "left", label: "Do zapłaty" }], p.rows); }
  }
};

/* =========================================================================
   DINKA – rozliczenia (wydatki do zwrotu i jej wpłaty)
   ========================================================================= */
function dinkaRows() {
  let saldo = 0;
  return state.dinka.map((d, i) => {
    const v = d.kind === "pay" ? -d.amount : d.amount;
    saldo += v;
    return { ...d, lp: i + 1, signed: v, saldo };
  });
}
function dinkaForm(kind, entry) {
  const name = state.settings.dinkaName;
  formModal({
    title: entry ? "Edycja pozycji" : kind === "pay" ? `Wpłata od: ${name}` : `Wydatek do zwrotu (${name})`,
    fields: [
      { key: "kind", label: "Rodzaj", type: "seg", options: [["exp", "Wydatek do zwrotu"], ["pay", "Wpłata / zwrot"]], span: 2 },
      { key: "date", label: "Data", type: "date" },
      { key: "amount", label: "Kwota (zł)", type: "money", required: true },
      { key: "what", label: "Za co?", required: true, span: 2, placeholder: "np. Rossmann, Kaucja, Weterynarz" }
    ],
    values: entry ? { ...entry } : { kind, date: today() },
    onSave: v => {
      if (v.amount <= 0) return "Kwota musi być większa od zera.";
      if (entry) Object.assign(entry, v);
      else state.dinka.push({ id: uid(), txId: null, ...v });
      commit(entry ? "Zapisano" : `Zapisano · do zwrotu: ${fmt(dinkaBalance())}`);
    }
  });
}
PAGES.dinka = {
  title: () => state.settings.dinkaName,
  sub: () => `Wydatki, które ${state.settings.dinkaName} ma zwrócić, i jej wpłaty · wpisy z transakcji dodają się same`,
  badge: () => dinkaBalance() > 0 ? Math.round(dinkaBalance()) : "",
  render(root) {
    root.innerHTML = pageHead(this, btn("addExp", "Dodaj wydatek") + btn("addPay", "Dodaj wpłatę", "ghost") + btn("csv", "Eksport CSV", "ghost")) +
      `<div id="dkStats"></div><div class="card"><div id="dkFilters"></div><div id="dkTable"></div></div>`;
    this.update(root);
  },
  columns: [
    { key: "lp", label: "Lp.", type: "num", width: "64px" },
    { key: "date", label: "Data", type: "date", width: "100px" },
    { key: "what", label: "Za co?", strong: true },
    { key: "kind", label: "Rodzaj", type: "tag", get: r => r.kind === "pay" ? "wpłata" : "wydatek", tagCls: r => r.kind === "pay" ? "pos" : "warn" },
    { key: "src", label: "Źródło", type: "html", get: r => r.txId ? '<span class="tag acc">z transakcji</span>' : '<span class="muted">ręcznie</span>' },
    { key: "signed", label: "Kwota", type: "signed" },
    { key: "saldo", label: "Do zwrotu", type: "money", cls: () => "strong" },
    { key: "a", label: "", type: "actions", render: r => ibtn("edit", r.id, "edit", "Edytuj") + ibtn("del", r.id, "del", "Usuń", true) }
  ],
  update() {
    const rows = dinkaRows();
    const m = thisMonth();
    const inM = rows.filter(r => monthOf(r.date) === m);
    $("#dkStats").innerHTML = stats([
      stat("Do zwrotu", fmt(dinkaBalance()), "warn", "wydatki − wpłaty"),
      stat("Wydatki w tym miesiącu", fmt(sum(inM.filter(r => r.kind === "exp"), r => r.amount))),
      stat("Wpłaty w tym miesiącu", fmt(sum(inM.filter(r => r.kind === "pay"), r => r.amount)), "pos"),
      stat("Wszystkich pozycji", String(rows.length))
    ]);
    $("#dkFilters").innerHTML = filterBar("dinka", [
      { key: "kind", label: "Rodzaj", options: [["", "Wszystkie"], ["exp", "Wydatki"], ["pay", "Wpłaty"]] },
      { key: "src", label: "Źródło", options: [["", "Wszystkie"], ["tx", "Z transakcji"], ["manual", "Ręczne"]] },
      { key: "q", label: "Szukaj", type: "search", span: 2, placeholder: "za co…" }
    ]);
    this.updateList();
  },
  updateList() {
    const f = k => filt("dinka", k);
    const list = dinkaRows().filter(r => (!f("kind") || r.kind === f("kind")) && (!f("src") || (f("src") === "tx") === !!r.txId) &&
      (!f("q") || r.what.toLowerCase().includes(f("q").toLowerCase())));
    this.list = list;
    $("#dkTable").innerHTML = renderTable("dinka", this.columns, list, { sort: { key: "lp", dir: -1 } });
  },
  actions: {
    addExp: () => dinkaForm("exp"),
    addPay: () => dinkaForm("pay"),
    edit: id => {
      const d = state.dinka.find(x => x.id === id);
      if (d.txId) { toast("Ta pozycja pochodzi z transakcji – edytujesz transakcję"); editTransaction(d.txId); return; }
      dinkaForm(d.kind, d);
    },
    del: async id => {
      const d = state.dinka.find(x => x.id === id);
      if (d.txId) {
        const k = await ask("Pozycja z transakcji", "Ta pozycja powstała z transakcji. Usunąć tylko rozliczenie (transakcja zostaje)?",
          [{ key: "no", label: "Anuluj", variant: "ghost" }, { key: "yes", label: "Usuń rozliczenie", variant: "danger" }]);
        if (k !== "yes") return;
        const t = state.transactions.find(x => x.id === d.txId);
        if (t) { t.dinka = 0; if (t.category === state.settings.dinkaExpCat || t.category === state.settings.dinkaPayCat) t.legacy = true; }
      } else if (!(await confirmDelete(`${d.what} (${fmt(d.amount)})`))) return;
      state.dinka = state.dinka.filter(x => x.id !== id);
      commit("Usunięto");
    },
    csv: () => exportCsv("rozliczenia_" + state.settings.dinkaName, PAGES.dinka.columns, PAGES.dinka.list)
  }
};

/* =========================================================================
   EWIDENCJA LOKATY I LEGO
   ========================================================================= */
const simpleList = (collKey, labelWhat) => ({
  add: () => formModal({
    title: "Nowa pozycja", fields: [{ key: "date", label: "Data", type: "date" }, { key: "amount", label: "Kwota (zł)", type: "money", required: true, neg: collKey === "legoAdjustments" },
                                    { key: "what", label: labelWhat, required: true, span: 2 }],
    values: { date: today() },
    onSave: v => { state[collKey].push({ id: uid(), ...v }); commit("Dodano"); }
  }),
  edit: id => { const e = state[collKey].find(x => x.id === id); formModal({
    title: "Edycja", fields: [{ key: "date", label: "Data", type: "date" }, { key: "amount", label: "Kwota (zł)", type: "money", required: true, neg: collKey === "legoAdjustments" },
                              { key: "what", label: labelWhat, required: true, span: 2 }],
    values: e, onSave: v => { Object.assign(e, v); commit("Zapisano"); } }); },
  del: async id => { const e = state[collKey].find(x => x.id === id); if (await confirmDelete(`${e.what} (${fmt(e.amount)})`)) { state[collKey] = state[collKey].filter(x => x.id !== id); commit("Usunięto"); } }
});
const EARN = simpleList("legoEarnings", "Co sprzedano?"), INV = simpleList("legoInvest", "Co kupiono?"), ADJ = simpleList("legoAdjustments", "Opis korekty");

/* Wpłata na lokatę = pieniądze schodzą z konta; wypłata z lokaty = wracają na konto.
   Takie operacje mają swój odpowiednik w transakcjach (kategoria-transfer), żeby saldo konta się zgadzało. */
const depositMovesAccount = type => type === "Wpłata" || type === "Wypłata";
const pickCategory = (wanted, kind) => state.categories.some(c => c.name === wanted) ? wanted : (state.categories.find(c => c.kind === kind) || {}).name;

/** Tworzy, aktualizuje albo usuwa transakcję powiązaną z operacją na lokacie. */
function syncDepositTx(e, wantTx) {
  const tx = e.txId && state.transactions.find(t => t.id === e.txId);
  if (!wantTx || !depositMovesAccount(e.type)) {
    if (tx && !tx.legacy) state.transactions = state.transactions.filter(t => t.id !== tx.id);
    e.txId = null;
    return;
  }
  const data = {
    date: e.date || today(), name: e.what || e.type, desc: "Lokata · " + e.type,
    amount: round2(e.type === "Wpłata" ? -Math.abs(e.amount) : Math.abs(e.amount)),
    category: pickCategory(e.type === "Wpłata" ? "Wpłata na oszczędności" : "Wypłata z oszczędności", "trans")
  };
  if (tx) Object.assign(tx, data);
  else e.txId = addTransaction(data, true).id;
}

/** Szuka transakcji, która już opisuje tę operację (ta sama kwota, data ±3 dni) – żeby nie dublować. */
function findMatchingTx(amount, date, catNames, days = 3) {
  const linked = new Set([...state.deposit.entries.map(e => e.txId), ...state.loans.flatMap(l => l.installments.map(i => i.txId))].filter(Boolean));
  const t0 = new Date(date + "T12:00:00");
  return state.transactions.find(t => !linked.has(t.id) && catNames.includes(t.category) &&
    Math.abs(Math.abs(t.amount) - Math.abs(amount)) <= Math.max(2, Math.abs(amount) * 0.02) &&
    Math.abs(new Date(t.date + "T12:00:00") - t0) <= days * 864e5);
}

function depositForm(entry) {
  formModal({
    title: entry ? "Edycja operacji" : "Nowa operacja na lokacie",
    fields: [
      { key: "type", label: "Typ", type: "select", options: ["Wpłata", "Wypłata", "Zakup", "Odsetki", "Korekta"] },
      { key: "date", label: "Data", type: "date" },
      { key: "amount", label: "Kwota (zł)", type: "money", required: true },
      { key: "what", label: "Opis", required: true, placeholder: "np. Wpłata z LEGO, Wypłata na raty" },
      { key: "toTx", label: "Pokaż w transakcjach (wpłata zdejmuje pieniądze z konta, wypłata je dodaje)", type: "check", span: 2 }
    ],
    values: entry ? { ...entry, amount: Math.abs(entry.amount), toTx: !!entry.txId } : { type: "Wpłata", date: today(), toTx: true },
    onSave: v => {
      const signed = ["Wypłata", "Zakup"].includes(v.type) ? -Math.abs(v.amount) : v.type === "Korekta" ? v.amount : Math.abs(v.amount);
      const toTx = v.toTx; delete v.toTx;
      let e = entry;
      if (e) Object.assign(e, { ...v, amount: signed });
      else { e = { id: uid(), ...v, amount: signed, txId: null }; state.deposit.entries.push(e); }
      if (toTx && !e.txId && depositMovesAccount(e.type)) {          // może już jest wpisana ręcznie w transakcjach?
        const m = findMatchingTx(e.amount, e.date || today(), ["Wpłata na oszczędności", "Wypłata z oszczędności"]);
        if (m) e.txId = m.id;
      }
      syncDepositTx(e, toTx);
      e.noTx = !toTx;
      commit(`Saldo lokaty: ${fmt(depositBalance())}`);
    }
  });
}

/** Lista operacji/rat do przejrzenia: zaznaczone trafiają do transakcji, odznaczone już nie będą proponowane. */
function reviewMissingModal(title, intro, items, onApply) {
  const m = openModal(`${modalHead(title)}<div class="body"><p class="hint" style="margin-bottom:12px">${esc(intro)}</p>
    <div class="tbl-wrap"><table><thead><tr><th class="c" style="width:50px">Dodaj</th><th>Data</th><th>Opis</th><th class="r">Kwota</th></tr></thead><tbody>${
      items.map((it, i) => `<tr><td class="c"><input type="checkbox" data-i="${i}" checked></td><td>${dateLabel(it.date)}</td><td class="strong">${esc(it.label)}</td><td class="r">${fmtS(it.amount)}</td></tr>`).join("")
    }</tbody></table></div></div>
    <footer><button class="btn ghost" data-close>Anuluj</button><button class="btn" data-apply>Zapisz wybór</button></footer>`, true);
  m.el.querySelector("[data-apply]").addEventListener("click", () => {
    const checked = new Set([...m.el.querySelectorAll("input[data-i]")].filter(c => c.checked).map(c => Number(c.dataset.i)));
    onApply(items.map((it, i) => ({ ...it, add: checked.has(i) })));
    m.close();
  });
}
const missingDepositTx = () => state.deposit.entries.filter(e => e.date && !e.txId && !e.noTx && depositMovesAccount(e.type));
function reviewDeposit() {
  const list = missingDepositTx();
  reviewMissingModal("Operacje z lokaty bez transakcji",
    "Zaznaczone dopiszę do transakcji jako transfer (wpłata zdejmuje pieniądze z konta, wypłata dodaje). Jeśli taka transakcja już jest wpisana ręcznie, odznacz ją – nie będzie więcej proponowana.",
    list.map(e => ({ e, date: e.date, label: `${e.type}: ${e.what}`, amount: e.type === "Wpłata" ? -Math.abs(e.amount) : Math.abs(e.amount) })),
    res => {
      let n = 0;
      for (const r of res) {
        if (r.add) {
          const match = findMatchingTx(r.e.amount, r.e.date, ["Wpłata na oszczędności", "Wypłata z oszczędności"]);
          if (match) r.e.txId = match.id; else { syncDepositTx(r.e, true); n++; }
        } else r.e.noTx = true;
      }
      commit(`Dodano do transakcji: ${n}`);
    });
}

PAGES.lokata = {
  title: "Ewidencja lokaty",
  sub: "Stan lokaty oraz zarobki i inwestycje w LEGO",
  render(root) { this.update(root); },
  update(root) {
    let saldo = state.deposit.start;
    const dep = state.deposit.entries.map((e, i) => { saldo += e.amount; return { ...e, lp: i + 1, saldo }; });
    const earn = state.legoEarnings.map((e, i) => ({ ...e, lp: i + 1 })), inv = state.legoInvest.map((e, i) => ({ ...e, lp: i + 1 }));
    const E = sum(state.legoEarnings, e => e.amount), I = sum(state.legoInvest, e => e.amount), A = sum(state.legoAdjustments, e => e.amount);
    const acts = (p) => r => ibtn(p + "Edit", r.id, "edit", "Edytuj") + ibtn(p + "Del", r.id, "del", "Usuń", true);
    const missing = missingDepositTx();
    root.innerHTML = pageHead(this, btn("depAdd", "Operacja na lokacie") + btn("depStart", "Saldo początkowe", "ghost")) +
      (missing.length ? `<div class="banner"><span><b>${plural(missing.length, "operacja", "operacje", "operacji")} z lokaty nie ma w transakcjach</b> – dlatego saldo konta może się nie zgadzać.</span>${btn("depReview", "Przejrzyj")}</div>` : "") +
      stats([stat("Saldo lokaty", fmt(depositBalance()), "", `start: ${fmt(state.deposit.start)}`),
             stat("Zarobione na LEGO", fmt(E), "pos", plural(state.legoEarnings.length, "pozycja", "pozycje", "pozycji")),
             stat("Zainwestowane w LEGO (moje)", fmt(I), "neg", plural(state.legoInvest.length, "pozycja", "pozycje", "pozycji")),
             stat("Suma LEGO", fmtS(legoBalance()), sign(legoBalance()), `z korektami: ${fmtS(A)}`)]) +
      `<div class="card section"><div class="card-head"><div><h2>Lokata – operacje</h2><p>Inwestycja Dziadek (LEGO i ruch) · saldo liczone na bieżąco</p></div>${btn("depAdd", "Dodaj operację", "ghost")}</div>
        ${renderTable("dep", [{ key: "lp", label: "Lp.", type: "num", width: "64px" }, { key: "date", label: "Data", type: "date", width: "100px" },
          { key: "type", label: "Typ", type: "tag", tagCls: r => r.amount >= 0 ? "pos" : "neg" }, { key: "what", label: "Opis", strong: true },
          { key: "amount", label: "Kwota", type: "signed" }, { key: "saldo", label: "Saldo", type: "money", cls: () => "strong" },
          { key: "tx", label: "W transakcjach", type: "html", cls: () => "c", sortVal: r => r.txId ? 1 : 0,
            get: r => r.txId ? '<span class="tag acc">tak</span>' : depositMovesAccount(r.type) && r.date ? '<span class="muted">nie</span>' : '<span class="muted">—</span>' },
          { key: "a", label: "", type: "actions", render: acts("dep") }], dep, { sort: { key: "lp", dir: 1 } })}</div>
      <div class="grid-2 section">
        <div class="card"><div class="card-head"><div><h2>Zarobek z LEGO</h2><p>Razem: ${fmt(E)} · sprzedaże z zakładki Sprzedane dopisują się same</p></div>${btn("earnAdd", "Dodaj", "ghost")}</div>
          ${renderTable("earn", [{ key: "lp", label: "Lp.", type: "num", width: "56px" }, { key: "what", label: "Co?", strong: true, sub: r => r.soldId ? "z zakładki Sprzedane" + (r.date ? " · " + dateLabel(r.date) : "") : "" }, { key: "amount", label: "Kwota", type: "money", cls: () => "pos" },
            { key: "a", label: "", type: "actions", render: acts("earn") }], earn)}</div>
        <div class="card"><div class="card-head"><div><h2>Inwestycja LEGO (moje)</h2><p>Razem: ${fmt(I)}</p></div>${btn("invAdd", "Dodaj", "ghost")}</div>
          ${renderTable("inv", [{ key: "lp", label: "Lp.", type: "num", width: "56px" }, { key: "what", label: "Co?", strong: true }, { key: "amount", label: "Kwota", type: "money", cls: () => "neg" },
            { key: "a", label: "", type: "actions", render: acts("inv") }], inv)}</div>
      </div>
      <div class="card"><div class="card-head"><div><h2>Korekty sumy LEGO</h2><p>Ręczne pozycje z arkusza (np. przelewy między lokatą a LEGO)</p></div>${btn("adjAdd", "Dodaj", "ghost")}</div>
        ${renderTable("adj", [{ key: "what", label: "Opis", strong: true }, { key: "amount", label: "Kwota", type: "signed" }, { key: "a", label: "", type: "actions", render: acts("adj") }],
          state.legoAdjustments, { free: true, footer: `<td>Suma LEGO = zarobione − zainwestowane + korekty</td><td class="r">${fmtS(legoBalance())}</td><td></td>` })}</div>`;
  },
  actions: {
    depAdd: () => depositForm(),
    depEdit: id => depositForm(state.deposit.entries.find(e => e.id === id)),
    depDel: async id => {
      const e = state.deposit.entries.find(x => x.id === id);
      if (!(await confirmDelete(`${e.what} (${fmtS(e.amount)})${e.txId ? " razem z transakcją" : ""}`))) return;
      if (e.txId) state.transactions = state.transactions.filter(t => t.id !== e.txId || t.legacy);
      state.deposit.entries = state.deposit.entries.filter(x => x.id !== id);
      commit("Usunięto");
    },
    depReview: () => reviewDeposit(),
    depStart: () => formModal({ title: "Saldo początkowe lokaty", fields: [{ key: "start", label: "Saldo przed pierwszą operacją (zł)", type: "money", span: 2 }],
      values: { start: state.deposit.start }, onSave: v => { state.deposit.start = v.start; commit("Zapisano saldo początkowe"); } }),
    earnAdd: EARN.add, earnEdit: EARN.edit, earnDel: EARN.del,
    invAdd: INV.add, invEdit: INV.edit, invDel: INV.del,
    adjAdd: ADJ.add, adjEdit: ADJ.edit, adjDel: ADJ.del
  }
};
