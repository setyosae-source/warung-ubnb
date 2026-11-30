(function (root) {
  "use strict";

  const groups = ["Guru", "Cabe Rawit Tahap A", "Cabe Rawit Tahap B", "Cabe Rawit Tahap C", "Pra Remaja", "Remaja", "Usia Nikah", "Simpatisan", "Balita"];
  const priority = { T: 0, I: 1, S: 2, H: 3 };
  const labels = { H: "Hadir", I: "Izin", S: "Sakit", T: "Tanpa keterangan" };
  const older = new Set(["Remaja", "Usia Nikah"]);
  const sharedClass = "Remaja & Usia Nikah";
  const iso = date => date.toISOString().slice(0, 10);
  const shift = (date, days) => iso(new Date(Date.parse(date + "T12:00:00Z") + days * 86400000));

  function suggestedPeriod(today, lastEnd) {
    const [year, month] = today.split("-").map(Number);
    const cutoff = offset => {
      const last = new Date(Date.UTC(year, month + offset, 0, 12));
      last.setUTCDate(last.getUTCDate() - last.getUTCDay() - 1);
      return iso(last);
    };
    const offset = today <= cutoff(0) ? -1 : 0;
    const end = cutoff(offset);
    const start = shift(lastEnd && lastEnd < end ? lastEnd : cutoff(offset - 1), 1);
    return { start, end };
  }

  function normalizeClass(value) {
    const key = String(value || "").trim();
    return ({
      "Kelas A": groups[1], "Kelas B": groups[2], "Kelas C": groups[3],
      Dewasa: "Usia Nikah", "Remaja & Dewasa": sharedClass,
      "Remaja & Usia Nikah": sharedClass,
    })[key] || key;
  }

  function status(value) {
    return ({ hadir: "H", terlambat: "H", izin: "I", sakit: "S", h: "H", i: "I", s: "S" })[
      String(value || "").trim().toLowerCase()
    ] || "T";
  }

  function build(source) {
    const roster = new Map();
    const teachers = new Set(Object.keys(source.teacherNames || {}));
    const calendars = new Map();
    const observations = new Map();
    const exceptions = new Set();
    const allDays = new Set();

    for (const p of source.people) {
      if (p.unassignedOlder) {
        exceptions.add("Anggota Remaja / Usia Nikah tanpa penetapan kelas KBM perlu ditinjau.");
        continue;
      }
      const cls = normalizeClass(p.cls);
      if ((groups.includes(cls) && cls !== "Guru") || cls === sharedClass || p.sym)
        roster.set(String(p.did), { name: p.nama, cls, sym: p.sym });
    }
    for (const [did, name] of Object.entries(source.teacherNames || {}))
      if (!roster.has(did)) roster.set(did, { name, cls: "Guru" });

    function calendar(cls, date) {
      if (!calendars.has(cls)) calendars.set(cls, new Set());
      calendars.get(cls).add(date);
    }

    function observe(did, name, cls, date, value, override = false) {
      if (!did || !date || date < source.start || date > source.end) return;
      const id = String(did), code = status(value);
      if (!roster.has(id) && (groups.includes(cls) || cls === sharedClass))
        roster.set(id, { name: name || id, cls, sym: cls === "Simpatisan" });
      if (!observations.has(id)) observations.set(id, new Map());
      const days = observations.get(id);
      if (!days.has(date)) days.set(date, new Map());
      const entries = days.get(date), current = entries.get(cls);
      if (override || current === undefined || priority[code] > priority[current]) entries.set(cls, code);
    }

    for (const session of source.sessions) {
      const date = session.date;
      allDays.add(date);
      const sessionClass = value => {
        const cls = normalizeClass(value);
        return older.has(cls) ? sharedClass : cls;
      };
      const fallback = sessionClass(session.className);
      for (const v of session.classLearning || []) {
        const cls = sessionClass(v.className);
        if (groups.includes(cls) || cls === sharedClass) calendar(cls, date);
      }
      if (groups.includes(fallback) || fallback === sharedClass) calendar(fallback, date);

      for (const p of session.students || []) {
        const cls = sessionClass(p.className) || fallback;
        const did = String(p.did || "");
        if (groups.includes(cls) || cls === sharedClass) calendar(cls, date);
        const sym = p.kind === "simpatisan" || did.startsWith("SYM-");
        if (sym && !roster.has(did) && did) roster.set(did, { name: p.nama, cls, sym: true });
        observe(did, p.nama, cls, date, p.status);
      }

      const attendance = session.teacherAttendance?.length ? session.teacherAttendance :
        [{ did: session.teacherDid, nama: session.teacherName, status: "Hadir" }];
      for (const t of attendance) {
        if (!t.did) continue;
        teachers.add(String(t.did));
        observe(t.did, t.nama, "Guru", date, t.status);
      }
    }

    for (const { key, data } of source.teacherCorrections || []) {
      if (!allDays.has(data.date) || !data.teacherDid) continue;
      teachers.add(String(data.teacherDid));
      observe(data.teacherDid, data.nama, "Guru", data.date, data.status, key.includes("_override_"));
    }

    for (const event of source.activities) {
      older.forEach(cls => calendar(cls, event.date));
      for (const p of event.people || []) {
        if (String(p.is_guest) === "true") continue;
        const did = String(p.did || p.jamaah_did || "");
        const cls = roster.get(did)?.cls;
        if (!older.has(cls) && cls !== sharedClass) continue;
        observe(did, p.nama, cls, event.date, p.status_hadir ?? p.status_kehadiran);
      }
    }

    const sections = new Map(groups.map(label => [label, { label, rows: [], days: [] }]));
    for (const [did, person] of roster) {
      const days = observations.get(did) || new Map();
      const present = new Map();
      days.forEach(entries => entries.forEach((v, cls) => {
        if (v === "H" && cls !== "Guru" && groups.includes(cls))
          present.set(cls, (present.get(cls) || 0) + 1);
      }));
      let cls = person.cls === sharedClass ? "Remaja" : person.cls;
      const other = [...present].sort((a, b) => b[1] - a[1])[0];
      if (!person.sym && !teachers.has(did) && other && other[0] !== cls && other[1] >= 2 && other[1] > (present.get(cls) || 0)) {
        exceptions.add("Kelas kehadiran rutin berbeda dari kelas terdaftar; periksa rincian.");
        cls = other[0];
      }
      const section = sections.get(teachers.has(did) ? "Guru" : person.sym ? "Simpatisan" : cls);
      if (!section) continue;
      const teacher = section.label === "Guru";
      if (teacher && older.has(cls)) exceptions.add("Identitas yang bertugas sebagai guru dihitung satu kali pada bagian Guru.");
      const dates = new Set(teacher ? allDays : calendars.get(cls) || []);
      if (older.has(cls) && !teacher) for (const date of calendars.get(sharedClass) || []) dates.add(date);
      if (!teacher) days.forEach((entries, date) => {
        if (entries.has(cls) || older.has(cls) && entries.has(sharedClass)) dates.add(date);
      });
      const cells = {};
      for (const date of dates) {
        const entries = days.get(date);
        const codes = teacher ? [entries?.get("Guru")] : [entries?.get(cls), older.has(cls) ? entries?.get(sharedClass) : undefined];
        const code = codes.filter(Boolean).sort((a, b) => priority[b] - priority[a])[0];
        if (code || cls !== "Balita" || teacher) cells[date] = code || "T";
      }
      section.rows.push({ name: person.name, origin: person.sym && !teacher ? cls : "", cells });
    }

    const totals = (rows, dates) => {
      const counts = { H: 0, I: 0, S: 0, T: 0 };
      for (const r of rows) for (const date of dates) {
        const code = r.cells[date];
        if (code) counts[code]++;
      }
      const count = Object.values(counts).reduce((a, b) => a + b, 0);
      return { counts, percent: count ? (100 * counts.H / count).toFixed(1) + "%" : "–" };
    };
    for (const section of sections.values()) {
      section.rows.sort((a, b) => a.name.localeCompare(b.name, "id"));
      section.days = [...new Set(section.rows.flatMap(row => Object.keys(row.cells)))].sort();
      Object.assign(section, totals(section.rows, section.days));
      for (const row of section.rows) Object.assign(row, totals([row], section.days));
    }
    return { sections: [...sections.values()], exceptions: [...exceptions], active: source.sessions.filter(s => s.status === "active").length };
  }

  function renderPdf(report, result, PDF) {
    const doc = new PDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const dark = [23, 53, 73], muted = [74, 98, 114];
    const colors = { H: [219, 239, 225], I: [255, 242, 202], S: [220, 235, 248], T: [250, 223, 224] };
    const numbers = row => Object.keys(labels).map(key => row.counts[key]);
    const line = section => [section.label, section.rows.length, section.days.length, ...numbers(section), section.percent];

    function heading(label, note) {
      doc.setTextColor(...dark).setFont("helvetica", "bold").setFontSize(18).text("REKAP KEHADIRAN KBM", 10, 13);
      doc.setFontSize(11).text("KELOMPOK " + report.scope, 286, 12, { align: "right" });
      doc.setFont("helvetica", "normal").setTextColor(...muted).setFontSize(9)
        .text("Periode " + report.start_date + " s.d. " + report.end_date, 10, 19)
        .text((report.finalized_at ? "Final" : "Draf") + " | Revisi " + report.revision + " | Database UBNB", 286, 19, { align: "right" });
      doc.setDrawColor(...dark).line(10, 23, 286, 23);
      doc.setTextColor(...dark).setFont("helvetica", "bold").setFontSize(13).text(label, 10, 31);
      doc.setFont("helvetica", "normal").setFontSize(9).text(note, 10, 37);
    }

    function table(head, body, options = {}) {
      doc.autoTable({
        startY: 42, margin: { top: 42, right: 10, bottom: 13, left: 10 },
        head: [head], body, styles: { fontSize: 8, cellPadding: 1.8, valign: "middle" },
        headStyles: { fillColor: dark }, alternateRowStyles: { fillColor: [237, 243, 247] },
        ...options,
      });
    }

    heading("Ringkasan seluruh kelas", "Setiap identitas dihitung satu kali. Guru dan simpatisan ditampilkan terpisah.");
    table(["Kelas / kelompok", "Nama", "Hari / acara", "H", "I", "S", "T", "Hadir %"], result.sections.map(line));
    const notes = [
      "H = Hadir, I = Izin, S = Sakit, T = Tanpa keterangan. Persentase = H / seluruh status tercatat.",
      "Satu tanggal dihitung sekali. Prioritas status: H > S > I > T. Guru mengikuti hari sesi KBM dibuka.",
      "Sambung Kelompok dan HASDA dihitung untuk Remaja / Usia Nikah. Balita tidak wajib KBM.",
      "Sesi aktif yang masuk rekap: " + result.active + ". Kolom total tanggal menunjukkan jumlah hadir.",
      ...result.exceptions,
    ];
    doc.setFontSize(8).setTextColor(...muted).text(notes, 10, doc.lastAutoTable.finalY + 7);

    for (const section of result.sections) {
      const slices = [];
      for (let i = 0; i < section.days.length; i += 24) slices.push(section.days.slice(i, i + 24));
      if (!slices.length) slices.push([]);
      for (const dates of slices) {
        doc.addPage();
        const title = section.label + (slices.length > 1 ? " | " + (slices.indexOf(dates) + 1) + "/" + slices.length : "");
        const note = section.rows.length + " nama | " + section.days.length + " hari / kegiatan terhitung";
        heading(title, note);
        const hasOrigin = section.label === "Simpatisan";
        const prefix = ["No", "Nama", ...(hasOrigin ? ["Kelas asal"] : []), "H", "I", "S", "T", "%"];
        const rows = section.rows.map((row, i) => [i + 1, row.name, ...(hasOrigin ? [row.origin] : []), ...numbers(row), row.percent, ...dates.map(date => row.cells[date] || "–")]);
        rows.push(["", "TOTAL / RATA-RATA", ...(hasOrigin ? [""] : []), ...numbers(section), section.percent, ...dates.map(date => section.rows.filter(r => r.cells[date] === "H").length)]);
        table([...prefix, ...dates.map(d => d.slice(8) + "/" + d.slice(5, 7))], rows, {
          styles: { fontSize: 7, cellPadding: 1.2, valign: "middle" },
          columnStyles: { 1: { cellWidth: hasOrigin ? 40 : 52 } },
          didParseCell(data) {
            const value = data.cell.raw;
            if (data.section === "body" && data.column.index >= prefix.length && colors[value])
              data.cell.styles.fillColor = colors[value];
          },
          didDrawPage(data) { if (data.pageNumber > 1) heading(title, note); },
        });
      }
    }

    for (let page = 1; page <= doc.getNumberOfPages(); page++) {
      doc.setPage(page).setFont("helvetica", "normal").setFontSize(8).setTextColor(...muted);
      doc.text("Dokumen internal | " + report.scope, 10, 203)
        .text(page + "/" + doc.getNumberOfPages(), 286, 203, { align: "right" });
    }
    return doc;
  }

  function install(page, scopes, request) {
    if (!page || !scopes.length) return;
    const mounted = document.getElementById("ppg-monthly-recap");
    const active = page.classList.contains("active");
    if (mounted) {
      if (mounted.hidden === active) mounted.hidden = !active;
      return;
    }
    if (!active) return;
    const panel = document.createElement("section");
    panel.id = "ppg-monthly-recap";
    panel.className = "ppg56-report-flow";
    panel.innerHTML = `
      <section class="ppg56-report-card">
        <div class="ppg56-report-card-head"><b>Rekap KBM Bulanan</b></div>
        <div class="ppg56-report-body">
          <form class="ppg56-generate-row ppg-monthly-fields">
            <label>Kelompok <select data-field="scope"></select></label>
            <label>Dari <input type="date" data-field="start" required></label>
            <label>Sampai <input type="date" data-field="end" required></label>
            <button type="submit" class="ppg56-report-btn primary">Buat draf</button>
          </form>
        </div>
      </section>
      <section class="ppg56-report-card">
        <div class="ppg56-report-card-head"><b>Riwayat Rekap KBM Bulanan</b></div>
        <div class="ppg56-report-body">
          <div class="ppg56-generate-row ppg-monthly-fields">
            <label>Periode <select data-field="history"><option value="">Pilih periode</option></select></label>
            <div class="ppg56-report-buttons">
              <button type="button" class="ppg56-report-btn" data-action="refresh" hidden>Perbarui draf</button>
              <button type="button" class="ppg56-report-btn" data-action="finalize" hidden>Finalkan</button>
              <button type="button" class="ppg56-report-btn primary" data-action="pdf" hidden>Unduh PDF</button>
            </div>
          </div>
          <p class="ppg56-report-note ppg-monthly-status" role="status" data-field="status"></p>
          <div class="rr-table-wrap" data-field="preview" hidden></div>
        </div>
      </section>
      <div class="ppg56-report-buttons">
        <button type="button" class="ppg56-report-btn" data-action="legacy" aria-expanded="false" aria-controls="ppg-page-laporan">PDF Presentasi &amp; riwayat sebelumnya</button>
      </div>`;
    page.before(panel);
    const el = key => panel.querySelector("[data-field=" + key + "]");
    const btn = key => panel.querySelector("[data-action=" + key + "]");
    const scope = el("scope"), history = el("history"), notice = el("status"), preview = el("preview");
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta" }).format(new Date());
    const currentScope = (() => { try { return JSON.parse(sessionStorage.getItem("ubnb_ppg_v34_scope"))?.kelompok; } catch { return ""; } })();
    for (const value of scopes) scope.add(new Option(value, value));
    if (scopes.includes(currentScope)) scope.value = currentScope;
    el("end").max = today;
    page.classList.add("ppg-recap-with-archive");
    btn("legacy").onclick = () => {
      const visible = page.classList.toggle("ppg-recap-show-archive");
      btn("legacy").setAttribute("aria-expanded", String(visible));
    };
    let report, result, busy = false;

    function render(data) {
      report = data;
      result = data ? build(data.source) : null;
      for (const action of ["refresh", "finalize"]) btn(action).hidden = !data || !!data.finalized_at;
      btn("pdf").hidden = !data;
      preview.replaceChildren();
      preview.hidden = !data;
      if (!data) return;
      const table = document.createElement("table");
      table.className = "rr-table";
      const head = table.createTHead().insertRow();
      for (const name of ["Kelas", "Nama", "Hari", "H", "I", "S", "T", "%"]) {
        const th = document.createElement("th");
        th.textContent = name;
        head.append(th);
      }
      const body = table.createTBody();
      for (const section of result.sections) {
        const row = body.insertRow();
        for (const val of [section.label, section.rows.length, section.days.length, ...Object.values(section.counts), section.percent])
          row.insertCell().textContent = val;
      }
      preview.append(table);
      notice.textContent = (data.finalized_at ? "Final" : "Draf") + " · Revisi " + data.revision +
        (result.active ? " · " + result.active + " sesi aktif ikut dihitung." : " · Tidak ada sesi aktif.") +
        (result.exceptions.length ? " " + result.exceptions.join(" ") : "");
    }

    const call = (action, fields = {}) => request("ppg_monthly_recap", { p_action: action, p_scope: scope.value, ...fields });
    async function list(resetPeriod) {
      const { history: records, last_end: lastEnd } = await call("list");
      history.replaceChildren(new Option("Pilih periode", ""));
      for (const entry of records)
        history.add(new Option(entry.start_date + " s.d. " + entry.end_date + " · R" + entry.revision + (entry.finalized_at ? " · Final" : " · Draf"), entry.id));
      if (resetPeriod) {
        const period = suggestedPeriod(today, lastEnd);
        el("start").value = period.start;
        el("end").value = period.end;
      }
    }

    async function run(action) {
      if (busy) return;
      busy = true;
      const controls = [...panel.querySelectorAll("input, select, button")];
      controls.forEach(control => { control.disabled = true; });
      notice.textContent = "Memuat rekap…";
      try { await action(); }
      catch (error) { notice.textContent = error.message; }
      finally {
        busy = false;
        controls.forEach(control => { control.disabled = false; });
      }
    }

    scope.onchange = () => run(async () => { render(null); await list(true); notice.textContent = ""; });
    history.onchange = () => run(async () => {
      if (!history.value) { render(null); notice.textContent = ""; return; }
      const { report: data } = await call("get", { p_id: Number(history.value) });
      el("start").value = data.start_date;
      el("end").value = data.end_date;
      render(data);
    });
    panel.querySelector("form").onsubmit = event => {
      event.preventDefault();
      run(async () => {
        const { report: data } = await call("draft", { p_start: el("start").value, p_end: el("end").value });
        await list(false);
        history.value = data.id;
        render(data);
      });
    };
    btn("refresh").onclick = () => run(async () => render((await call("refresh", { p_id: report.id })).report));
    btn("finalize").onclick = () => run(async () => {
      if (!root.confirm("Finalkan rekap " + report.scope + " revisi " + report.revision + "?")) { render(report); return; }
      const { report: data } = await call("finalize", { p_id: report.id });
      await list(false);
      history.value = data.id;
      render(data);
    });
    btn("pdf").onclick = () => {
      try {
        if (!root.jspdf?.jsPDF) throw Error("PDF belum siap. Muat ulang halaman.");
        const doc = renderPdf(report, result, root.jspdf.jsPDF);
        doc.save("Rekap_KBM_" + report.scope + "_" + report.start_date + "_" + report.end_date + "_R" + report.revision + (report.finalized_at ? "" : "_Draf") + ".pdf");
      } catch (error) { notice.textContent = error.message; }
    };
    run(async () => { await list(true); notice.textContent = ""; });
  }

  const api = { build, renderPdf, suggestedPeriod, install };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.UBNBMonthlyRecap = api;
})(typeof window === "undefined" ? globalThis : window);
