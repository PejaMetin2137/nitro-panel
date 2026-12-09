/* =========================================================================
   PRZYWRACANIE USUNIĘTYCH POZYCJI – z automatycznej kopii w chmurze albo z pliku kopii (JSON)
   Porównuje kopię z obecnymi danymi i pokazuje tylko to, czego teraz brakuje.
   Nic nie jest nadpisywane – zaznaczone pozycje są dopisywane z powrotem.
   ========================================================================= */
const RESTORE_COLLECTIONS = [
  ["listings", "Wystawione", it => `${it.kind || ""} ${it.code} ${it.name}`, it => fmt(it.price)],
  ["sold", "Sprzedane", it => `${dateLabel(it.date)} · ${it.code} ${it.name}`, it => fmt(it.price)],
  ["transactions", "Transakcje", t => `${dateLabel(t.date)} · ${t.name}${t.desc ? " – " + t.desc : ""}`, t => fmtS(t.amount)],
  ["moves", "Ruch", m => `${dateLabel(m.date)} · ${m.type} ${m.code} × ${m.qty}`, m => fmt(m.qty * m.price)],
  ["catalog", "Katalog", c => `${c.code} ${c.name}`, () => ""],
  ["dinka", () => state.settings.dinkaName, d => `${dateLabel(d.date)} · ${d.what}`, d => fmt(d.amount)],
  ["shopExpenses", "Wydatki sklepowe", e => `${dateLabel(e.date)} · ${e.what}`, e => fmt(e.amount)],
  ["bigOrder", "Duże zamówienie", b => `${b.code} ${b.name}`, b => fmt(b.paid)],
  ["figMix", "Figurki mix", f => `${f.code} ${f.name}`, f => fmt(f.price)],
  ["instrMix", "Instrukcje mix", f => `${f.code} ${f.name || ""}`, f => fmt(f.price)],
  ["boxMix", "Pudełka mix", f => `${f.code} ${f.name || ""}`, f => fmt(f.price)],
  ["cobi", "COBI", c => `${c.code} ${c.name || ""}`, c => fmt(c.soldPrice || c.value)],
  ["homeItems", "Instrukcje itp. (dom)", h => `${h.code} ${h.name || ""}`, h => fmt(h.price)],
  ["legoEarnings", "Zarobek z LEGO", e => e.what, e => fmt(e.amount)]
];
const itemKey = (coll, it) => it.id || (coll === "catalog" ? "c:" + String(it.code).toLowerCase() : JSON.stringify(it));

function showRestoreDiff(snapshot, sourceLabel, focus) {
  let snap;
  try { snap = normalize(snapshot); } catch (e) { return ask("Przywracanie", "Ta kopia jest uszkodzona: " + e.message, [{ key: "ok", label: "OK" }]); }
  const groups = [];
  for (const [coll, label, desc, val] of RESTORE_COLLECTIONS) {
    const now = new Set((state[coll] || []).map(it => itemKey(coll, it)));
    const missing = (snap[coll] || []).filter(it => !now.has(itemKey(coll, it)));
    if (coll === "listings") missing.forEach(it => { it._sold = state.sold.some(x => normCode(x.code) === normCode(it.code) && (x.name || "") === (it.name || "")); });
    if (missing.length) groups.push({ coll, label: typeof label === "function" ? label() : label, desc, val, missing });
  }
  if (focus) groups.sort((a, b) => (b.coll === focus) - (a.coll === focus));
  if (!groups.length) return ask("Przywracanie", `W kopii (${sourceLabel}) nie ma niczego, czego brakowałoby teraz.`, [{ key: "ok", label: "OK" }]);

  let n = 0;
  const html = groups.map(g => `<h3 style="margin:16px 0 8px;font-size:14px">${esc(g.label)} <span class="muted">(${g.missing.length})</span></h3>
    <div class="tbl-wrap"><table><tbody>${g.missing.map(it => {
      const i = n++;
      return `<tr><td class="c" style="width:44px"><input type="checkbox" data-r="${i}" ${(!focus || g.coll === focus) && !it._sold ? "checked" : ""}></td><td>${esc(g.desc(it))}${it._sold ? ' <span class="muted">· jest już w Sprzedanych</span>' : ""}</td><td class="r">${esc(g.val(it))}</td></tr>`;
    }).join("")}</tbody></table></div>`).join("");
  const flat = groups.flatMap(g => g.missing.map(it => ({ coll: g.coll, it })));
  const m = openModal(`${modalHead("Przywróć usunięte pozycje")}<div class="body">
      <p class="hint">Kopia: <b>${esc(sourceLabel)}</b>. Poniżej jest tylko to, czego teraz brakuje. Zaznaczone pozycje wrócą na swoje miejsce – reszta danych zostaje bez zmian.</p>${html}</div>
    <footer><button class="btn ghost" data-close>Anuluj</button><button class="btn" data-apply>Przywróć zaznaczone</button></footer>`, true);
  m.el.querySelector("[data-apply]").addEventListener("click", () => {
    let restored = 0;
    m.el.querySelectorAll("input[data-r]").forEach(c => {
      if (!c.checked) return;
      const { coll, it } = flat[Number(c.dataset.r)];
      const copy = JSON.parse(JSON.stringify(it)); delete copy._sold;
      state[coll].push(copy);
      restored++;
    });
    m.close();
    commit(`Przywrócono: ${plural(restored, "pozycja", "pozycje", "pozycji")}`);
  });
}

/** Okno wyboru kopii: automatyczne kopie z chmury (jeśli zalogowany) albo plik JSON. */
async function openRestore(focus) {
  let snaps = [];
  if (typeof cloudOn === "function" && cloudOn() && cloud.session) {
    try { snaps = await sbFetch("/rest/v1/app_state_history?select=id,saved_at,version&order=saved_at.desc&limit=60") || []; }
    catch (e) { toast("Nie udało się pobrać listy kopii: " + e.message); }
  }
  const fromFile = () => {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = ".json,application/json";
    inp.addEventListener("change", async () => {
      const f = inp.files[0]; if (!f) return;
      try { showRestoreDiff(JSON.parse(await f.text()), f.name, focus); }
      catch (e) { ask("Przywracanie", "Nie udało się odczytać pliku: " + e.message, [{ key: "ok", label: "OK" }]); }
    });
    inp.click();
  };
  if (!snaps.length) {
    const k = await ask("Przywróć usunięte", "Nie ma automatycznych kopii w chmurze (albo nie jesteś zalogowany). Możesz wybrać plik kopii zapasowej (JSON).",
      [{ key: "no", label: "Anuluj", variant: "ghost" }, { key: "file", label: "Wybierz plik" }]);
    if (k === "file") fromFile();
    return;
  }
  const label = s => new Date(s.saved_at).toLocaleString("pl-PL", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const api = formModal({
    title: "Przywróć usunięte – wybierz kopię", saveLabel: "Pokaż różnice",
    fields: [{ key: "snap", label: "Automatyczna kopia z chmury (stan danych z tej chwili)", type: "select", span: 2, options: snaps.map(s => [String(s.id), label(s)]) }],
    onSave: v => {
      sbFetch(`/rest/v1/app_state_history?select=data,saved_at&id=eq.${encodeURIComponent(v.snap)}`)
        .then(rows => rows && rows[0] ? showRestoreDiff(rows[0].data, label(rows[0]), focus) : toast("Nie znaleziono kopii"))
        .catch(e => toast("Błąd: " + e.message));
    }
  });
  const foot = api.el.querySelector("footer");
  const b = document.createElement("button");
  b.className = "btn ghost"; b.textContent = "Z pliku JSON";
  b.addEventListener("click", () => { api.el.remove(); fromFile(); });
  foot.insertBefore(b, foot.firstChild);
}
