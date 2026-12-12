(function () {
  const SURL = "https://skltbmcrqutevmtcxqxj.supabase.co";
  const SKEY =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNrbHRibWNycXV0ZXZtdGN4cXhqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2NzM5ODIsImV4cCI6MjA5MTI0OTk4Mn0._nogUZg5UylVyP45QTGYw69u76pNxGryj9hZORIfE_A";
  const $ = (id) => document.getElementById(id);
  let token = "",
    data = null,
    seq = 0,
    publishScopes = [],
    publishGrant = "",
    publishing = false,
    personalSnapshot = null;
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Jakarta",
  }).format(new Date());
  $("month").value = today.slice(0, 7);
  $("month").max = today.slice(0, 7);
  async function rpc(n, a) {
    return UBNBModuleAccess.rpc(n, a, {
      selected: accountToken,
      entry: entryToken,
      pin: chatToken,
    });
  }

  $("ppgNavigation").append($("modeNav"));
  function markMode(mode) {
    document.body.classList.toggle("chat-mode", mode === "chat");
    if (mode !== "monthly") $("monthlyPanel").hidden = true;
    for (const id of ["parent", "teacher", "chat", "monthly"]) {
      if (id === mode) $(id + "Mode").setAttribute("aria-current", "page");
      else $(id + "Mode").removeAttribute("aria-current");
    }
  }
  $("parentMode").onclick = () => {
    markMode("parent");
    $("chatPanel").hidden = true;
    $("parent").hidden = false;
    $("teacher").hidden = true;
  };
  $("teacherMode").onclick = () => {
    markMode("teacher");
    $("chatPanel").hidden = true;
    $("parent").hidden = true;
    $("teacher").hidden = false;
  };
  $("monthlyStart").value = today.slice(0, 7) + "-01";
  $("monthlyEnd").value = today;
  $("monthlyStart").max = $("monthlyEnd").max = today;
  async function configurePublisher(result) {
    const generation = identityGeneration;
    publishScopes = [];
    $("monthlyMode").hidden = true;
    const permission = await rpc("ppg_monthly_report_access", {}).catch(() => ({ scopes: [] }));
    if (generation !== identityGeneration) return;
    publishScopes = Array.isArray(permission.scopes) ? permission.scopes : [];
    publishGrant = result.grant_token || "";
    $("monthlyPublisher").textContent = publishScopes.length ? "Penerbit: " + identity.name : "";
    const scope = $("monthlyScope"), previous = scope.value;
    scope.replaceChildren();
    if (!publishScopes.length) { $("monthlyPanel").hidden = true; return; }
    for (const value of publishScopes) {
      if (["Desa", "PW1", "PW2", "PW3", "PW4"].includes(value)) scope.add(new Option(value === "Desa" ? "Seluruh Desa Perwira" : value, value));
    }
    if ([...scope.options].some(o => o.value === previous)) scope.value = previous;
    $("monthlyMode").hidden = !scope.options.length;
  }
  function openMonthly() {
    if (!publishScopes.length || $("monthlyMode").hidden) return;
    markMode("monthly");
    for (const id of ["parent", "teacher", "chatPanel"]) $(id).hidden = true;
    $("monthlyPanel").hidden = false;
  }
  $("monthlyMode").onclick = openMonthly;
  $("monthlyForm").onsubmit = async e => {
    e.preventDefault();
    if (publishing || !publishScopes.length || !identity) return;
    const start = $("monthlyStart").value, end = $("monthlyEnd").value, scope = $("monthlyScope").value;
    const status = $("monthlyStatus"), did = identity.did || UBNBModuleAccess.identity?.did;
    const account = accountToken;
    if (!start || !end || start > end || end > today || (Date.parse(end) - Date.parse(start)) / 86400000 > 365) {
      status.textContent = "Periode tidak valid. Maksimal 366 hari dan tidak melewati hari ini."; return;
    }
    if (![...$("monthlyScope").options].some(o => o.value === scope)) { status.textContent = "Lingkup tidak diizinkan."; return; }
    if (!confirm("Terbitkan raport " + scope + " periode " + start + " s.d. " + end + "? Raport terbitan terbaru akan ditampilkan kepada orang tua.")) return;
    publishing = true;
    $("monthlyPublish").disabled = true;
    status.textContent = "Memverifikasi dan menerbitkan raport…";
    try {
      if (!publishGrant) {
        const result = await UBNBModuleAccess.gate("ppg", { requirePin: true });
        if (!result || account !== accountToken) { status.textContent = "Penerbitan dibatalkan."; return; }
        await applyOnlineEntry(result);
        if (account !== accountToken) return;
        openMonthly();
      }
      if (!publishScopes.length || !publishGrant) throw Error("Verifikasi Kunci Login pengurus diperlukan.");
      const result = await rpc("raport_v2_publish", {p_did: did, p_grant: publishGrant, p_scope: scope, p_start: start, p_end: end});
      if (account !== accountToken) return;
      status.textContent = "Berhasil menerbitkan " + result.documents + " raport · " + scope + " · " + start + " s.d. " + end + ". Orang tua dapat membuka PDF pada bagian Raport bulanan.";
      if (identity.parent && token) await load();
      else await loadPersonal();
    } catch (e) {
      if (account === accountToken) status.textContent = e.message;
    } finally {
      publishing = false;
      $("monthlyPublish").disabled = false;
    }
  };
  async function load() {
    const n = ++seq;
    personalSnapshot = null;
    data = null;
    clearPdf();
    $("personalReport").hidden = true;
    $("reportHeading").textContent = "1. Raport bulanan";
    for (const id of ["period", "pdf", "savePdf"]) $(id).hidden = false;
    $("pdf").disabled = $("savePdf").disabled = true;
    $("status").textContent = "Memuat KBM…";
    $("calendar").replaceChildren();
    $("detail").hidden = true;
    try {
      const d = await rpc("ppg_online_family_extra", {
        p_token: token,
        p_month: $("month").value,
      });
      if (n !== seq) return;
      data = d;
      clearPdf();
      $("pdf").disabled = $("savePdf").disabled = !d.snapshot;
      $("period").textContent = d.snapshot
        ? "Periode " + d.snapshot.start + " s.d. " + d.snapshot.end
        : "Raport belum diterbitkan";
      $("family").textContent = "Keluarga " + (d.family.name || "");
      const prev = $("child").value;
      $("child").replaceChildren();
      for (const c of d.family.children || []) {
        const o = new Option(c.nama + " · " + c.cls, c.did);
        $("child").add(o);
      }
      if ([...$("child").options].some((o) => o.value === prev))
        $("child").value = prev;
      render();
    } catch (e) {
      if (n === seq) $("status").textContent = e.message;
    }
  }
  $("personalMonth").value = today.slice(0, 7);
  $("personalMonth").max = today.slice(0, 7);
  $("personalMonth").onchange = loadPersonal;
  let personalSeq = 0;
  async function loadPersonal() {
    const n = ++personalSeq, g = identityGeneration;
    ++seq;
    data = null;
    $("personalReport").hidden = false;
    $("reportHeading").textContent = "1. Raport bulanan ketertiban saya";
    $("family").textContent = identity?.name || "";
    for (const id of ["period", "pdf", "savePdf", "pdfStatus", "pdfViewer", "childCalendarSection", "detail"]) $(id).hidden = true;
    personalSnapshot = null;
    clearPdf();
    $("pdf").disabled = $("savePdf").disabled = true;
    $("personalStatus").textContent = "Memuat ketertiban…";
    $("personalAttendance").replaceChildren();
    try {
      const d = await rpc("ppg_online_personal_report", { p_month: $("personalMonth").value });
      if (n !== personalSeq || g !== identityGeneration) return;
      personalSnapshot = d.snapshot || null;
      $("pdf").hidden = $("savePdf").hidden = $("period").hidden = false;
      $("pdf").disabled = $("savePdf").disabled = !personalSnapshot;
      $("period").textContent = personalSnapshot ? "Raport resmi · " + personalSnapshot.start + " s.d. " + personalSnapshot.end : "Raport PDF belum diterbitkan pengurus untuk bulan ini.";
      const events = d.events || [], count = {H:0,I:0,S:0,T:0};
      for (const e of events) count[e.status in count ? e.status : "T"]++;
      $("personalStatus").textContent = events.length ? `Hadir ${count.H} · Izin ${count.I} · Sakit ${count.S} · Tanpa keterangan ${count.T} · Kehadiran ${(100*count.H/events.length).toLocaleString("id-ID",{maximumFractionDigits:1})}%` : "Belum ada kegiatan wajib pada bulan ini.";
      if (!events.length) return;
      const table = document.createElement("table"), head = table.createTHead().insertRow(), body = table.createTBody();
      for (const title of ["Tanggal", "Kegiatan", "Kehadiran"]) { const th = document.createElement("th"); th.textContent = title; head.append(th); }
      for (const e of events) {
        const row = body.insertRow(); row.className = "attendance-" + (e.status in count ? e.status : "T");
        for (const value of [e.date, e.name, ({H:"Hadir",I:"Izin",S:"Sakit",T:"Tanpa keterangan"})[e.status] || "Tanpa keterangan"]) row.insertCell().textContent = value;
      }
      $("personalAttendance").append(table);
    } catch (e) { if (n === personalSeq && g === identityGeneration) $("personalStatus").textContent = e.message; }
  }
  function norm(s) {
    return (
      {
        "Kelas A": "Cabe Rawit Tahap A",
        "Kelas B": "Cabe Rawit Tahap B",
        "Kelas C": "Cabe Rawit Tahap C",
        Remaja: "Remaja & Dewasa",
        Dewasa: "Remaja & Dewasa",
      }[s] || s
    );
  }
  function relevant(childId) {
    return (data.sessions || []).filter((s) =>
      (s.students || []).some((student) => student.did === childId),
    );
  }
  function render() {
    if (!data) return;
    const selected = data.family.children.find(c => c.did === $("child").value);
    $("selectedChildName").textContent = selected ? selected.nama + " · " + selected.cls : "";
    $("childCalendarSection").hidden = !selected;
    const ss = selected ? relevant(selected.did) : [],
      days = new Set(ss.map((s) => s.date)),
      el = $("calendar");
    el.replaceChildren();
    $("detail").hidden = true;
    $("status").textContent = days.size + " hari KBM tersedia";
    const m = $("month").value;
    const first = new Date(m + "-01T12:00:00Z"),
      count = new Date(
        Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
      ).getUTCDate();
    for (const w of ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"]) {
      const x = document.createElement("small");
      x.textContent = w;
      el.append(x);
    }
    for (let i = 0; i < (first.getUTCDay() + 6) % 7; i++)
      el.append(document.createElement("span"));
    for (let i = 1; i <= count; i++) {
      const date = m + "-" + String(i).padStart(2, "0"),
        b = document.createElement("button");
      b.textContent = i;
      b.disabled = !days.has(date);
      b.dataset.date = date;
      b.onclick = () => show(date, true);
      el.append(b);
    }
    if (days.size) show([...days].sort().pop(), false);
  }
  function formatValue(v) {
    if (Array.isArray(v)) return v.map(formatValue).filter(Boolean).join("\n");
    if (typeof v === "string") return v;
    if (typeof v === "number") return String(v);
    return typeof v?.text === "string" ? v.text : "";
  }
  function formatClassLearning(rows) {
    return (rows || []).map((row) => {
      const materials = formatValue(row?.generalMaterials).trim();
      const note = formatValue(row?.generalNote).trim();
      if (!materials && !note) return "";
      return [formatValue(row.className), materials, note && "Catatan kelas: " + note]
        .filter(Boolean).join("\n");
    }).filter(Boolean).join("\n\n");
  }
  function add(el, label, value) {
    const b = document.createElement("b");
    b.textContent = label;
    const p = document.createElement("pre");
    p.textContent = formatValue(value).trim() || "Belum tercatat";
    el.append(b, p);
  }
  function show(date, scroll) {
    const id = $("child").value;
    const child = data.family.children.find((c) => c.did === id);
    if (!child) return;
    $("date").textContent = new Date(date + "T12:00:00Z").toLocaleDateString(
      "id-ID",
      { dateStyle: "full", timeZone: "UTC" },
    );
    const el = $("sessions");
    el.replaceChildren();
    for (const s of relevant(id).filter((s) => s.date === date)) {
      const box = document.createElement("section"),
        st = (s.students || []).find((x) => x.did === id);
      const className = st.className || st.kelas || child.cls || s.className;
      const classLearning = (s.classLearning || []).filter(
        (row) => norm(row.className) === norm(className),
      );
      const sessionTeachers = data.sessionTeachers?.[s.id];
      const presentTeachers = (sessionTeachers?.teachers || []).filter(Boolean);
      add(box, "Kelas", norm(className));
      add(box, "Kehadiran", st.status || "Belum diabsen");
      add(
        box,
        "Guru",
        presentTeachers.length
          ? [...new Set(presentTeachers)].join(", ")
          : sessionTeachers?.teacherName,
      );
      add(
        box,
        "Materi umum",
        formatClassLearning(classLearning) || s.generalMaterials,
      );
      add(box, "Materi khusus", s.studentMaterials?.[id]);
      add(box, "Catatan", s.studentNotes?.[id]);
      el.append(box);
    }
    $("detail").hidden = false;
    for (const b of $("calendar").querySelectorAll("button"))
      b.classList.toggle("selected", b.dataset.date === date);
    if (scroll) $("detail").scrollIntoView({ behavior: "smooth" });
  }
  let chatToken = "",
    activeThread = null,
    chatTimer = null,
    chatGeneration = 0,
    chatReadSeq = 0,
    chatThreads = [],
    chatListSignature = "";
  const chatDrafts = new Map();
  function openChatDialog(id) {
    const dialog = $(id);
    dialog.querySelector(".chat-dialog-status")?.remove();
    if (!dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    }
  }
  function closeChatDialog(id) {
    const dialog = $(id);
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
  }
  for (const b of document.querySelectorAll("[data-chat-close]")) b.onclick = () => closeChatDialog(b.dataset.chatClose);
  $("chatNewGroup").onclick = $("chatEmptyNew").onclick = () => { openChatDialog("newChat"); if ($("chatChild").value) $("chatContacts").click(); };
  $("chatAttach").onclick = () => openChatDialog("chatPhotoDialog");
  $("chatInfoOpen").onclick = $("chatRoomMenu").onclick = () => openChatDialog("chatInfo");
  $("chatBack").onclick = () => { $("chatPanel").classList.remove("room-open"); $("chatSearch").focus(); };
  $("chatSearch").oninput = () => renderChatList();
  $("chatBody").oninput = () => { const el = $("chatBody"); el.style.height = "auto"; el.style.height = Math.min(el.scrollHeight || 44, 140) + "px"; };
  $("chatBody").onkeydown = e => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && window.matchMedia("(min-width: 761px)").matches) {
      e.preventDefault(); $("chatSend").requestSubmit();
    }
  };
  function chatInitials(name) { return String(name || "K").trim().split(/\s+/).slice(0,2).map(x => x[0]).join("").toUpperCase(); }
  function renderChatList() {
    const query = $("chatSearch").value.trim().toLocaleLowerCase("id-ID");
    const signature = JSON.stringify([chatThreads, query, activeThread]);
    if (signature === chatListSignature) return;
    chatListSignature = signature;
    const el = $("chatList"); el.replaceChildren();
    for (const t of chatThreads.filter(t => [t.topic,t.child_name,...(t.participants || [])].join(" ").toLocaleLowerCase("id-ID").includes(query))) {
      const b = document.createElement("button"), avatar = document.createElement("span"), content = document.createElement("span"), title = document.createElement("b"), preview = document.createElement("small"), meta = document.createElement("span");
      b.type = "button"; b.className = "chat-list-item";
      avatar.className = "chat-avatar"; avatar.textContent = chatInitials(t.topic);
      content.className = "chat-list-content";
      title.textContent = t.topic;
      preview.textContent = t.last_body || [t.child_name,...(t.participants || [])].filter(Boolean).join(" · ");
      content.append(title,preview); meta.className = "chat-list-meta";
      if (t.last_at && !Number.isNaN(Date.parse(t.last_at))) {
        const time = document.createElement("time");time.textContent = new Date(t.last_at).toLocaleTimeString("id-ID",{timeZone:"Asia/Jakarta",hour:"2-digit",minute:"2-digit"});meta.append(time);
      }
      if (t.unread) { const unread = document.createElement("span");unread.className = "chat-unread";unread.textContent = t.unread;meta.append(unread); }
      b.append(avatar,content,meta);b.classList.toggle("active",activeThread === t.id);
      b.onclick = () => readThread(t).catch(chatError);el.append(b);
    }
    if (!el.children.length) { const p = document.createElement("p");p.className = "chat-list-empty";p.textContent = query ? "Grup tidak ditemukan." : "Belum ada grup. Mulai konsultasi untuk membuat grup pertama.";el.append(p); }
  }
  const chatError = (e) => {
    $("chatStatus").textContent = e.message;
    for (const dialog of document.querySelectorAll(".chat-dialog[open]")) {
      let msg = dialog.querySelector(".chat-dialog-status");
      if (!msg) { msg = document.createElement("p");msg.className = "chat-dialog-status";msg.setAttribute("role","status");dialog.append(msg); }
      msg.textContent = e.message;
    }
  };
  async function chatCall(action, args = {}) {
    return privateRpc("ppg_online_chat", { p_action: action, ...args });
  }

  function openChat() {
    markMode("chat");
    if (!chatToken) {
      $("chatStatus").textContent =
        "Konsultasi/komunikasi wajib memakai PIN Kunci Login.";
    }
    $("parent").hidden = true;
    $("teacher").hidden = true;
    $("chatPanel").hidden = false;
    if (chatToken) {
      loadChatChildren()
        .then(() => refreshChat())
        .catch(chatError);
    }
  }
  $("chatMode").onclick = openChat;
  $("contactTeacher").onclick = openChat;
  $("chatLoginForm").onsubmit = async (e) => {
    e.preventDefault();
    const g = identityGeneration;
    try {
      const result = await UBNBModuleAccess.gate("ppg", { requirePin: true });
      if (!result || g !== identityGeneration) return;
      await applyOnlineEntry(result);
      openChat();
    } catch (e) {
      chatError(e);
    }
  };

  async function refreshChat() {
    const g = chatGeneration,
      d = await chatCall("list");
    if (g !== chatGeneration) return;
    chatThreads = d.threads || [];
    const unread = chatThreads.reduce((n,t) => n + Number(t.unread || 0), 0);
    $("chatBadge").textContent = unread ? "(" + unread + ")" : "";
    renderChatList();
  }
  async function readThread(t, focus = true) {
    const g = chatGeneration, request = ++chatReadSeq;
    t = {...chatThreads.find(x => x.id === t.id), ...t};
    if (focus) $("chatPanel").classList.add("room-open");
    if (activeThread !== t.id) {
      if (activeThread) chatDrafts.set(activeThread, $("chatBody").value);
      $("chatMessages").replaceChildren();
      delete $("chatMessages").dataset.signature;
      $("followupTasks").replaceChildren();
      $("followupAssignee").replaceChildren();
      $("followupForm").reset();
      $("chatBody").value = chatDrafts.get(t.id) || "";
      $("chatPhoto").value = "";
    }
    activeThread = t.id;
    $("chatTitle").textContent = t.topic;
    $("chatAvatar").textContent = chatInitials(t.topic);
    $("chatMembers").textContent = (t.participants || []).join(", ");
    $("chatInfoTitle").textContent = t.topic;
    $("chatInfoMembers").textContent = (t.participants || []).join(", ");
    $("chatRoom").hidden = false;
    $("chatEmpty").hidden = true;
    closeChatDialog("newChat");
    const d = await chatCall("read", { p_thread: t.id });
    if (g !== chatGeneration || activeThread !== t.id || request !== chatReadSeq) return;
    const el = $("chatMessages"),
      nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 90,
      previousScroll = el.scrollTop,
      signature = JSON.stringify(d.messages || []);
    const changed = el.dataset.signature !== signature;
    if (changed) {
      el.replaceChildren();
      let previousDay = "";
      for (const m of d.messages || []) {
        if (m.created_at && !Number.isNaN(Date.parse(m.created_at))) {
          const day = new Intl.DateTimeFormat("id-ID",{timeZone:"Asia/Jakarta",day:"numeric",month:"long",year:"numeric"}).format(new Date(m.created_at));
          if (day !== previousDay) { const label = document.createElement("div");label.className = "chat-day";label.textContent = day;el.append(label);previousDay = day; }
        }
        const div = document.createElement("article"), sender = document.createElement("b"), body = document.createElement("p"), time = document.createElement("time");
        div.className = "chat-message" + (m.mine ? " mine" : "");
        sender.textContent = m.sender;
        body.textContent = m.body;
        if (m.created_at && !Number.isNaN(Date.parse(m.created_at))) {
          time.dateTime = m.created_at;
          time.textContent = new Date(m.created_at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" });
        }
        div.append(sender, body, time);
        div.dataset.message = String(m.id);
        el.append(div);
      }
      el.dataset.signature = signature;
    }
    await loadThreadPhotos(t.id, g);
    if (g !== chatGeneration || activeThread !== t.id || request !== chatReadSeq) return;
    await loadFollowups(t.id, g);
    if (g !== chatGeneration || activeThread !== t.id || request !== chatReadSeq) return;
    if (changed) el.scrollTop = nearBottom ? el.scrollHeight : previousScroll;
    await refreshChat();
  }
  $("chatRefresh").onclick = () =>
    (activeThread
      ? readThread({ id: activeThread, topic: $("chatTitle").textContent })
      : refreshChat()
    ).catch(chatError);
  $("chatContacts").onclick = async () => {
    const g = chatGeneration;
    try {
      const child = $("chatChild").value.trim(),
        d = await chatCall("contacts", { p_child: child });
      if (g !== chatGeneration || child !== $("chatChild").value.trim()) return;
      const el = $("chatPeople");
      el.replaceChildren();
      el.dataset.child = child;
      for (const c of d.contacts || []) {
        const l = document.createElement("label"),
          i = document.createElement("input");
        i.type = "checkbox";
        i.value = c.did;
        i.style.width = "auto";
        l.append(
          i,
          document.createTextNode(" " + c.nama + " · " + c.roles.join(", ")),
        );
        l.style.display = "block";
        el.append(l);
      }
      if (!d.contacts?.length)
        el.textContent = "Tidak ada peserta yang tersedia.";
    } catch (e) {
      chatError(e);
    }
  };
  $("chatCreate").onclick = async () => {
    const g = chatGeneration;
    try {
      const child = $("chatChild").value.trim();
      if ($("chatPeople").dataset.child !== child)
        throw Error("Pilih peserta kembali");
      const d = await chatCall("create", {
        p_child: child,
        p_recipients: [
          ...$("chatPeople").querySelectorAll("input:checked"),
        ].map((x) => x.value),
        p_topic: $("chatTopic").value,
      });
      if (g !== chatGeneration) return;
      await readThread({ id: d.id, topic: $("chatTopic").value });
      $("chatTopic").value = "";
    } catch (e) {
      chatError(e);
    }
  };
  $("chatSend").onsubmit = async (e) => {
    e.preventDefault();
    const b = e.currentTarget.querySelector("button");
    if (b.disabled) return;
    b.disabled = true;
    try {
      const id = activeThread,
        g = chatGeneration;
      if (!id) return;
      await chatCall("send", { p_thread: id, p_body: $("chatBody").value });
      if (g !== chatGeneration || activeThread !== id) return;
      $("chatBody").value = "";
      chatDrafts.delete(id);
      $("chatBody").style.height = "auto";
      $("chatMessages").scrollTop = $("chatMessages").scrollHeight;
      if (activeThread === id)
        await readThread({ id, topic: $("chatTitle").textContent });
    } catch (e) {
      chatError(e);
    } finally {
      b.disabled = false;
    }
  };
  $("chatExit").onclick = () => {
    ++chatGeneration;
    chatToken = "";
    activeThread = null;
    chatDrafts.clear(); chatThreads = []; chatListSignature = "";
    $("chatPanel").classList.remove("room-open");
    $("chatSearch").value = "";
    for (const id of ["newChat", "chatInfo", "chatPhotoDialog"]) closeChatDialog(id);
    clearInterval(chatTimer);
    $("chatApp").hidden = true;
    $("chatPanel").classList.remove("chat-ready");
    $("chatLogin").hidden = false;
    $("chatRoom").hidden = true;
    $("chatEmpty").hidden = false;
    delete $("chatMessages").dataset.signature;
    for (const id of ["chatList", "chatPeople", "chatMessages"])
      $(id).replaceChildren();
    for (const id of [
      "chatChild",
      "chatTopic",
      "chatBody",
      "chatSecret",
      "chatTitle",
      "chatBadge",
      "chatStatus",
    ]) {
      const e = $(id);
      if ("value" in e) e.value = "";
      else e.textContent = "";
    }
  };
  async function privateRpc(
    name,
    args,
    session = accountToken,
    pin = chatToken,
  ) {
    return UBNBModuleAccess.rpc(name, args, {
      selected: session,
      entry: entryToken,
      pin,
    });
  }
  async function loadChatChildren() {
    const g = chatGeneration,
      d = await privateRpc("ppg_online_children", {});
    if (g !== chatGeneration) return;
    const e = $("chatChild"),
      prev = $("child").value || e.value;
    e.replaceChildren(new Option("Pilih anak", ""));
    for (const c of d.children || [])
      e.add(
        new Option(c.nama + " · " + c.group + " · " + (c.class || ""), c.did),
      );
    if ([...e.options].some((o) => o.value === prev)) e.value = prev;
    $("chatPeople").replaceChildren();
    $("chatPeople").dataset.child = "";
  }
  $("chatChild").onchange = () => {
    $("chatPeople").replaceChildren();
    $("chatPeople").dataset.child = "";
    if ($("chatChild").value) $("chatContacts").click();
  };
  async function loadThreadPhotos(id, g) {
    const d = await privateRpc("ppg_online_photos", {
      p_action: "list",
      p_thread: id,
    });
    if (g !== chatGeneration || id !== activeThread) return;
    for (const p of d.photos || []) {
      const host = [...$("chatMessages").children].find(
        (e) => e.dataset.message === String(p.message_id),
      );
      if (!host || host.dataset.photo === String(p.id)) continue;
      host.dataset.photo = String(p.id);
      const b = document.createElement("button");
      b.textContent = "Lihat foto";
      b.onclick = async () => {
        b.disabled = true;
        try {
          const x = await privateRpc("ppg_online_photos", {
            p_action: "get",
            p_thread: id,
            p_photo: p.id,
          });
          if (g !== chatGeneration || id !== activeThread || !host.isConnected)
            return;
          const image = document.createElement("img");
          image.alt = "Foto komunikasi privat";
          image.style.cssText =
            "display:block;max-width:100%;max-height:420px;border-radius:8px;margin-top:8px";
          image.src = "data:image/jpeg;base64," + x.jpeg.replace(/\s/g, "");
          host.append(image);
          b.remove();
        } catch (e) {
          b.disabled = false;
          chatError(e);
        }
      };
      host.append(b);
    }
  }
  async function compressPhoto(file) {
    if (!file || !file.type.startsWith("image/") || file.size > 20000000)
      throw Error("Pilih gambar maksimal 20 MB");
    const im = await createImageBitmap(file);
    try {
      const c = document.createElement("canvas");
      let scale = Math.min(1, 1200 / Math.max(im.width, im.height));
      for (let i = 0; i < 8; i++) {
        c.width = Math.max(1, Math.round(im.width * scale));
        c.height = Math.max(1, Math.round(im.height * scale));
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(im, 0, 0, c.width, c.height);
        const s = c
          .toDataURL("image/jpeg", Math.max(0.45, 0.86 - i * 0.06))
          .split(",")[1];
        if (s && s.length <= 400000) return s;
        scale *= 0.8;
      }
      throw Error("Foto terlalu besar setelah kompresi");
    } finally {
      im.close();
    }
  }
  $("chatPhotoSend").onclick = async () => {
    const id = activeThread,
      g = chatGeneration,
      b = $("chatPhotoSend");
    if (!id) return;
    b.disabled = true;
    try {
      const jpeg = await compressPhoto($("chatPhoto").files[0]);
      if (g !== chatGeneration || id !== activeThread) return;
      await privateRpc("ppg_online_photos", {
        p_action: "send",
        p_thread: id,
        p_jpeg: jpeg,
      });
      if (g !== chatGeneration || id !== activeThread) return;
      $("chatPhoto").value = "";
      closeChatDialog("chatPhotoDialog");
      if (g === chatGeneration && id === activeThread)
        await readThread({ id, topic: $("chatTitle").textContent });
    } catch (e) {
      chatError(e);
    } finally {
      b.disabled = false;
    }
  };
  const oldExit = $("chatExit").onclick;
  $("chatExit").onclick = () => {
    oldExit();
    $("chatChild").replaceChildren(new Option("Pilih anak", ""));
    $("chatPhoto").value = "";
  };
  let staffRows = [],
    staffSeq = 0;
  const staffButton = $("teacherMode"),
    oldStaffMode = staffButton.onclick;
  staffButton.onclick = () => {
    if (identity?.workspace) {
      location.assign(workspacePage);
      return;
    }
    oldStaffMode();
    loadStaff();
  };
  $("staffMonth").value = today.slice(0, 7);
  $("staffMonth").max = today.slice(0, 7);
  $("staffLoginButton").onclick = openChat;
  $("staffMonth").onchange = loadStaff;
  $("staffScope").onchange = renderStaff;
  async function loadStaff() {
    const n = ++staffSeq,
      g = identityGeneration;
    $("staffView").hidden = true;
    $("staffLogin").hidden = !!accountToken;
    $("staffStatus").textContent = "";
    $("staffSessions").replaceChildren();
    $("staffProfile").textContent = "Monitoring KBM";
    staffRows = [];
    if (!accountToken) return;
    try {
      $("staffStatus").textContent = "Memuat data…";
      const d = await privateRpc("ppg_online_staff_monitor", {
        p_month: $("staffMonth").value,
      });
      if (n !== staffSeq || g !== identityGeneration) return;
      const p = d.profile;
      $("staffProfile").textContent =
        p.name +
        " · " +
        (p.master ? "Master" : p.teacher ? "Guru" : "Pengurus") +
        " · " +
        (p.master || p.teacher ? "Edit sesi sesuai kewenangan" : "Hanya baca");
      const s = $("staffScope"),
        prev = s.value;
      s.replaceChildren(new Option("Semua kelompok yang diizinkan", ""));
      for (const k of [
        ...new Set([...(p.monitorScopes || []), ...(p.teacherScopes || [])]),
      ].sort())
        s.add(new Option(k, k));
      if ([...s.options].some((o) => o.value === prev)) s.value = prev;
      staffRows = d.sessions || [];
      $("openClassButton").hidden = !(p.master || p.teacher);
      $("openClassForm").replaceChildren();
      $("staffView").hidden = false;
      $("staffStatus").textContent = "";
      renderStaff();
    } catch (e) {
      if (n === staffSeq && g === identityGeneration)
        $("staffStatus").textContent = e.message;
    }
  }
  function renderStaff() {
    const k = $("staffScope").value,
      rows = staffRows.filter((s) => !k || s.scope === k),
      el = $("staffSessions");
    el.replaceChildren();
    $("staffSummary").textContent =
      rows.length +
      " sesi KBM · " +
      rows.reduce((a, s) => a + Number(s.present || 0), 0) +
      " kehadiran siswa";
    for (const s of rows) {
      const box = document.createElement("section"),
        title = document.createElement("b");
      title.textContent = s.className + " · " + s.scope;
      box.append(title);
      for (const [label, value] of [
        ["Tanggal", s.date],
        ["Guru", s.teacherName],
        ["Status kelas", s.status],
        ["Kehadiran siswa", s.present + " / " + s.students],
        ["Guru hadir", s.teachers],
      ])
        add(box, label, value);
      const btn = document.createElement("button");
      btn.textContent = "Lihat detail kelas";
      btn.onclick = () => openStaffDetail(s);
      box.append(btn);
      el.append(box);
    }
    if (!rows.length) el.textContent = "Belum ada sesi KBM pada periode ini.";
  }

  let detailSeq = 0;
  function closeStaffDetail() {
    ++detailSeq;
    $("staffDetail").hidden = true;
    $("staffDetailBody").replaceChildren();
  }
  $("staffDetailClose").onclick = closeStaffDetail;
  async function openStaffDetail(s) {
    const n = ++detailSeq,
      g = identityGeneration;
    $("staffDetail").hidden = false;
    $("staffDetailTitle").textContent = s.className + " · " + s.date;
    const el = $("staffDetailBody");
    el.textContent = "Memuat…";
    try {
      const d = await privateRpc("ppg_online_staff_detail", {
        p_scope: s.scope,
        p_session: s.id,
        p_month: $("staffMonth").value,
      });
      if (n !== detailSeq || g !== identityGeneration) return;
      el.replaceChildren();
      const v = d.session;
      add(el, "Guru pembuka", v.teacherName);
      add(el, "Materi umum", v.generalMaterials);
      add(el, "Materi per kelas", formatClassLearning(v.classLearning));
      for (const [label, rows] of [
        ["Absensi siswa", v.students],
        ["Absensi guru", v.teacherAttendance],
      ]) {
        const title = document.createElement("h4");
        title.textContent = label;
        el.append(title);
        const table = document.createElement("table");
        table.style.cssText = "width:100%;border-collapse:collapse";
        for (const x of rows || []) {
          const tr = table.insertRow();
          for (const y of [x.nama, x.status || "Belum diabsen"]) {
            const td = tr.insertCell();
            td.textContent = y || "-";
            td.style.cssText = "padding:8px;border-bottom:1px solid #ddd";
          }
        }
        el.append(table);
      }
      const p = document.createElement("p");
      p.textContent = d.eligibleEditor
        ? "Guru pemilik kelas / master teridentifikasi."
        : "Hak akses monitoring saja.";
      el.append(p);
      if (d.eligibleEditor && ["active", "finished"].includes(v.status)) {
        const b = document.createElement("button");
        b.textContent = "Koreksi tanggal / absensi";
        b.onclick = () => editStaff(s, n, g, b);
        el.append(b);
        const tb = document.createElement("button");
        tb.textContent = "Absensi dewan guru";
        tb.onclick = () => editTeacherAttendance(s, n, g, tb);
        el.append(tb);
        if (v.status === "active") {
          const m = document.createElement("button");
          m.textContent = "Materi, catatan dan selesaikan kelas";
          m.onclick = () => learningStaff(s, n, g, m);
          el.append(m);
        }
      }
      $("staffDetail").scrollIntoView({ behavior: "smooth" });
    } catch (e) {
      if (n === detailSeq && g === identityGeneration)
        el.textContent = e.message;
    }
  }
  const originalLoadStaff = loadStaff;
  $("staffMonth").onchange = () => {
    closeStaffDetail();
    originalLoadStaff();
  };
  $("staffScope").onchange = () => {
    closeStaffDetail();
    renderStaff();
  };
  async function editStaff(s, n, g, b) {
    b.disabled = true;
    const month = $("staffMonth").value;
    try {
      const d = await privateRpc("ppg_online_edit_roster", {
        p_scope: s.scope,
        p_session: s.id,
        p_month: month,
      });
      if (n !== detailSeq || g !== identityGeneration) return;
      const form = document.createElement("form"),
        date = document.createElement("input");
      date.type = "date";
      date.value = d.date;
      date.max = today;
      date.required = true;
      const title = document.createElement("h4");
      title.textContent = "Koreksi kelas";
      form.append(title, document.createTextNode("Tanggal KBM"), date);
      const rows = [];
      for (const x of d.students || []) {
        const l = document.createElement("label"),
          sel = document.createElement("select");
        l.textContent = x.nama;
        for (const status of [
          ...new Set([
            x.status || "Belum Hadir",
            "Hadir",
            "Izin",
            "Sakit",
            "Belum Hadir",
          ]),
        ])
          sel.add(new Option(status || "Belum tercatat", status));
        sel.value = x.status || "Belum Hadir";
        l.append(sel);
        form.append(l);
        rows.push({ x, sel });
      }
      const reason = document.createElement("textarea");
      reason.placeholder = "Alasan koreksi (wajib)";
      reason.required = true;
      reason.minLength = 3;
      reason.maxLength = 500;
      reason.style.cssText = "width:100%;padding:12px;margin:8px 0";
      const save = document.createElement("button");
      save.textContent = "Simpan koreksi";
      const info = document.createElement("p");
      info.setAttribute("role", "status");
      form.append(reason, save, info);
      b.after(form);
      form.onsubmit = async (e) => {
        e.preventDefault();
        if (n !== detailSeq || g !== identityGeneration) return;
        const changes = rows
          .filter((r) => r.sel.value !== (r.x.status || ""))
          .map((r) => ({ did: r.x.did, status: r.sel.value }));
        if (!changes.length && date.value === d.date) {
          info.textContent = "Belum ada perubahan";
          return;
        }
        if (
          !confirm(
            "Simpan koreksi data KBM? Perubahan akan dicatat pada audit log.",
          )
        )
          return;
        save.disabled = true;
        try {
          const result = await privateRpc("ppg_online_staff_edit", {
            p_scope: s.scope,
            p_session: s.id,
            p_month: month,
            p_revision: d.revision,
            p_reason: reason.value,
            p_date: date.value,
            p_changes: changes,
          });
          if (n !== detailSeq || g !== identityGeneration) return;
          closeStaffDetail();
          $("staffMonth").value = result.date.slice(0, 7);
          await loadStaff();
          $("staffStatus").textContent = "Koreksi berhasil disimpan.";
        } catch (e) {
          info.textContent = e.message;
          save.disabled = false;
        }
      };
    } catch (e) {
      if (n === detailSeq && g === identityGeneration) {
        b.disabled = false;
        $("staffStatus").textContent = e.message;
      }
    }
  }
  $("openClassButton").onclick = async () => {
    const el = $("openClassForm"),
      g = identityGeneration;
    el.textContent = "Memuat penugasan…";
    try {
      const d = await privateRpc("ppg_online_open_class", {});
      if (g !== identityGeneration) return;
      el.replaceChildren();
      const form = document.createElement("form"),
        s = document.createElement("select"),
        date = document.createElement("input"),
        btn = document.createElement("button"),
        msg = document.createElement("p");
      s.required = true;
      s.add(new Option("Pilih kelompok dan kelas", ""));
      for (const o of d.options || [])
        s.add(new Option(o.scope + " · " + o.cls, JSON.stringify(o)));
      date.type = "date";
      date.value = today;
      date.max = today;
      date.required = true;
      btn.textContent = "Buka kelas";
      form.append(s, date, btn, msg);
      el.append(form);
      form.onsubmit = async (e) => {
        e.preventDefault();
        if (g !== identityGeneration) return;
        btn.disabled = true;
        try {
          const o = JSON.parse(s.value);
          if (!confirm("Buka kelas " + o.cls + " tanggal " + date.value + "?"))
            return;
          const r = await privateRpc("ppg_online_open_class", {
            p_scope: o.scope,
            p_class: o.cls,
            p_date: date.value,
          });
          if (g !== identityGeneration) return;
          $("staffMonth").value = r.date.slice(0, 7);
          await loadStaff();
          const row = staffRows.find((x) => x.id === r.id);
          if (row) await openStaffDetail(row);
          $("staffStatus").textContent = "Kelas berhasil dibuka.";
        } catch (e) {
          msg.textContent = e.message;
        } finally {
          btn.disabled = false;
        }
      };
    } catch (e) {
      el.textContent = e.message;
    }
  };
  async function learningStaff(s, n, g, b) {
    b.disabled = true;
    try {
      const month = $("staffMonth").value,
        d = await privateRpc("ppg_online_learning", {
          p_scope: s.scope,
          p_session: s.id,
          p_month: month,
        });
      if (n !== detailSeq || g !== identityGeneration) return;
      const form = document.createElement("form"),
        gen = document.createElement("textarea"),
        rows = [],
        msg = document.createElement("p");
      gen.placeholder = "Tambahan materi umum";
      gen.maxLength = 4000;
      const prev = document.createElement("p");
      prev.textContent = "Materi sebelumnya: " + formatValue(d.general);
      form.append(prev, gen);
      for (const x of d.students || []) {
        const details = document.createElement("details"),
          sum = document.createElement("summary"),
          note = document.createElement("textarea"),
          mat = document.createElement("textarea"),
          old = document.createElement("p");
        sum.textContent = x.nama + " · " + (x.status || "");
        note.placeholder = "Catatan khusus siswa";
        note.maxLength = 4000;
        note.value = x.note || "";
        mat.placeholder = "Tambahan materi khusus";
        mat.maxLength = 4000;
        old.textContent = "Materi sebelumnya: " + formatValue(x.materials);
        details.append(sum, old, mat, note);
        form.append(details);
        rows.push({ x, note, mat });
      }
      const save = document.createElement("button"),
        finish = document.createElement("button");
      save.textContent = "Simpan materi";
      save.type = "submit";
      finish.type = "button";
      finish.textContent = "Selesaikan kelas";
      form.append(save, finish, msg);
      b.after(form);
      async function submit(done) {
        if (n !== detailSeq || g !== identityGeneration) return;
        if (
          done &&
          !confirm(
            "Selesaikan kelas? Periksa absensi dan materi terlebih dahulu.",
          )
        )
          return;
        save.disabled = finish.disabled = true;
        try {
          const changes = rows
            .filter(
              (r) => r.note.value !== (r.x.note || "") || r.mat.value.trim(),
            )
            .map((r) => ({
              did: r.x.did,
              ...(r.note.value !== (r.x.note || "")
                ? { note: r.note.value }
                : {}),
              ...(r.mat.value.trim() ? { material: r.mat.value } : {}),
            }));
          await privateRpc("ppg_online_learning", {
            p_scope: s.scope,
            p_session: s.id,
            p_month: month,
            p_revision: d.revision,
            p_general: gen.value,
            p_individual: changes,
            p_finish: done,
          });
          if (n !== detailSeq || g !== identityGeneration) return;
          closeStaffDetail();
          await loadStaff();
          $("staffStatus").textContent = done
            ? "Kelas selesai."
            : "Materi tersimpan.";
        } catch (e) {
          msg.textContent = e.message;
          save.disabled = finish.disabled = false;
        }
      }
      form.onsubmit = (e) => {
        e.preventDefault();
        submit(false);
      };
      finish.onclick = () => submit(true);
    } catch (e) {
      b.disabled = false;
      $("staffStatus").textContent = e.message;
    }
  }
  async function loadFollowups(id, g) {
    const d = await privateRpc("ppg_online_followup", {
      p_action: "list",
      p_thread: id,
    });
    if (g !== chatGeneration || id !== activeThread) return;
    if (d.participants?.length) {
      const names = d.participants.map(p => p.nama).join(", ");
      $("chatMembers").textContent = names;
      $("chatInfoMembers").textContent = names;
    }
    const el = $("followupTasks"),
      sel = $("followupAssignee"),
      prev = sel.value;
    el.replaceChildren();
    sel.replaceChildren(new Option("Pilih penanggung jawab", ""));
    for (const p of d.participants || []) sel.add(new Option(p.nama, p.did));
    if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
    for (const t of d.tasks || []) {
      const box = document.createElement("section");
      add(box, t.status === "done" ? "Selesai" : "Terbuka", t.task);
      add(box, "Penanggung jawab", t.assignee);
      add(box, "Target", t.due || "Belum ditetapkan");
      if (t.status === "open" && t.canClose) {
        const b = document.createElement("button");
        b.textContent = "Tandai selesai";
        b.onclick = async () => {
          if (
            id !== activeThread ||
            g !== chatGeneration ||
            !confirm("Tandai tindak lanjut selesai?")
          )
            return;
          b.disabled = true;
          try {
            await privateRpc("ppg_online_followup", {
              p_action: "close",
              p_thread: id,
              p_id: t.id,
            });
            if (id === activeThread && g === chatGeneration)
              await readThread({ id, topic: $("chatTitle").textContent });
          } catch (e) {
            chatError(e);
            b.disabled = false;
          }
        };
        box.append(b);
      }
      el.append(box);
    }
    if (!d.tasks?.length) el.textContent = "Belum ada tindak lanjut.";
  }
  $("followupForm").onsubmit = async (e) => {
    e.preventDefault();
    const id = activeThread,
      g = chatGeneration,
      b = e.currentTarget.querySelector("button");
    if (!id) return;
    b.disabled = true;
    try {
      await privateRpc("ppg_online_followup", {
        p_action: "create",
        p_thread: id,
        p_task: $("followupTask").value,
        p_assignee: $("followupAssignee").value,
        p_due: $("followupDue").value || null,
      });
      if (id !== activeThread || g !== chatGeneration) return;
      $("followupForm").reset();
      await readThread({ id, topic: $("chatTitle").textContent });
    } catch (e) {
      chatError(e);
    } finally {
      b.disabled = false;
    }
  };
  async function editTeacherAttendance(s, n, g, b) {
    b.disabled = true;
    const month = $("staffMonth").value;
    try {
      const d = await privateRpc("ppg_online_teacher_attendance", {
        p_scope: s.scope,
        p_session: s.id,
        p_month: month,
      });
      if (n !== detailSeq || g !== identityGeneration) return;
      const form = document.createElement("form"),
        rows = [],
        reason = document.createElement("textarea"),
        save = document.createElement("button"),
        info = document.createElement("p");
      for (const x of d.roster || []) {
        const l = document.createElement("label"),
          sel = document.createElement("select"),
          status =
            (d.attendance || []).find((a) => a.did === x.did)?.status || "";
        l.textContent = x.nama;
        for (const v of [
          ...new Set([status, "", "Hadir", "Izin", "Sakit", "Belum Hadir"]),
        ])
          sel.add(new Option(v || "Belum tercatat", v));
        sel.value = status;
        l.append(sel);
        form.append(l);
        rows.push({ did: x.did, status, sel });
      }
      reason.required = true;
      reason.minLength = 3;
      reason.maxLength = 500;
      reason.placeholder = "Alasan perubahan absensi guru";
      save.textContent = "Simpan absensi guru";
      form.append(reason, save, info);
      b.after(form);
      form.onsubmit = async (e) => {
        e.preventDefault();
        if (n !== detailSeq || g !== identityGeneration) return;
        const changes = rows
          .filter((x) => x.sel.value && x.sel.value !== x.status)
          .map((x) => ({ did: x.did, status: x.sel.value }));
        if (!changes.length) {
          info.textContent = "Belum ada perubahan";
          return;
        }
        save.disabled = true;
        try {
          await privateRpc("ppg_online_teacher_attendance", {
            p_scope: s.scope,
            p_session: s.id,
            p_month: month,
            p_revision: d.revision,
            p_changes: changes,
            p_reason: reason.value,
          });
          if (n !== detailSeq || g !== identityGeneration) return;
          closeStaffDetail();
          await loadStaff();
          $("staffStatus").textContent = "Absensi guru tersimpan.";
        } catch (e) {
          info.textContent = e.message;
          save.disabled = false;
        }
      };
    } catch (e) {
      b.disabled = false;
      $("staffStatus").textContent = e.message;
    }
  }
  const oldFollowupExit = $("chatExit").onclick;
  $("chatExit").onclick = () => {
    oldFollowupExit();
    $("followupTasks").replaceChildren();
    $("followupForm").reset();
    $("followupAssignee").replaceChildren();
    $("followupPanel").open = false;
  };
  $("month").onchange = load;
  $("child").onchange = render;
  let pdfUrl = "";
  function clearPdf() {
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    pdfUrl = "";
    $("pdfViewer").removeAttribute("src");
    $("pdfViewer").hidden = true;
    $("pdfStatus").textContent = "";
  }
  function makePdf(download) {
    try {
      const snapshot = personalSnapshot || data?.snapshot;
      if (!snapshot) return;
      const doc = UBNBRaportPDF.render(snapshot);
      if (download) {
        doc.save("Raport-PPG.pdf");
        return;
      }
      clearPdf();
      pdfUrl = URL.createObjectURL(doc.output("blob"));
      $("pdfViewer").src = pdfUrl;
      $("pdfViewer").hidden = false;
    } catch (e) {
      $("pdfStatus").textContent = e.message;
    }
  }
  $("pdf").onclick = () => makePdf(false);
  $("savePdf").onclick = () => makePdf(true);
  window.addEventListener("pagehide", clearPdf);

  // V1.2: chosen-name operational session; a separate PIN session protects all private content.
  let accountToken = "",
    identity = null,
    identityGeneration = 0,
    searchGeneration = 0,
    searchTimer,
    expiryTimer,
    lastPrivateActivity = Date.now();
  const pendingThread = new URLSearchParams(location.search).get("thread");
  let pendingThreadOpened = false;
  function startChatTimer() {
    clearInterval(chatTimer);
    lastPrivateActivity = Date.now();
    let polling = false;
    chatTimer = setInterval(async () => {
      if (!chatToken || polling) return;
      if (Date.now() - lastPrivateActivity > 10 * 60 * 1000) {
        $("chatExit").click();
        $("chatStatus").textContent =
          "Komunikasi dikunci setelah 10 menit tidak digunakan.";
        return;
      }
      if (document.hidden) return;
      polling = true;
      try {
        if (activeThread && !$("chatPanel").hidden)
          await readThread({
            id: activeThread,
            topic: $("chatTitle").textContent,
          }, false);
        else await refreshChat();
      } catch (e) {
        chatError(e);
      } finally {
        polling = false;
      }
    }, 3000);
  }
  for (const event of ["pointerdown", "keydown"])
    document.addEventListener(
      event,
      () => {
        lastPrivateActivity = Date.now();
      },
      { passive: true },
    );
  async function openPendingThread() {
    if (!pendingThread || pendingThreadOpened || !chatToken) return;
    const d = await chatCall("list"),
      t = d.threads.find((t) => t.id === pendingThread);
    pendingThreadOpened = true;
    if (t) await readThread(t);
  }
  const lockPrivate = $("chatExit").onclick;
  $("chatExit").onclick = () => {
    if (chatToken) privateRpc("ppg_online_pin_logout", {}).catch(() => {});
    lockPrivate();
    $("chatSecret").value = "";
    $("chatConfirm").value = "";
    $("chatMessages").replaceChildren();
    $("chatPhoto").value = "";
    $("followupTasks").replaceChildren();
  };
  async function logoutAccount() {
    window.UBAIDPPGShared?.close(); $("ppgSharedHost")?.remove();
    const old = accountToken,
      familyToken = token;
    ++identityGeneration;
    ++seq;
    ++staffSeq;
    ++detailSeq;
    ++searchGeneration;
    // Remove this device's PPG notification binding before revoking the operational session.
    const removePush = unbindPush().catch(() => {});
    $("chatExit").click();
    accountToken = "";
    identity = null;
    publishScopes = [];
    personalSnapshot = null;
    publishGrant = "";
    $("monthlyPanel").hidden = true;
    $("monthlyMode").hidden = true;
    $("monthlyStatus").textContent = "";
    token = "";
    data = null;
    staffRows = [];
    clearTimeout(expiryTimer);
    clearPdf();
    closeStaffDetail();
    for (const id of [
      "identityAccount",
      "modeNav",
      "parent",
      "teacher",
      "chatPanel",
      "staffView",
      "app",
    ])
      $(id).hidden = true;
    $("identityPanel").hidden = false;
    $("staffLogin").hidden = false;
    for (const id of [
      "identityLabel",
      "chatIdentity",
      "family",
      "period",
      "calendar",
      "sessions",
      "staffSessions",
      "staffSummary",
      "staffProfile",
      "staffStatus",
      "openClassForm",
    ])
      $(id).replaceChildren();
    $("child").replaceChildren();
    $("identitySearch").value = "";
    $("identityName").replaceChildren(
      new Option("Cari lalu pilih nama Anda", ""),
    );
    $("identityStatus").textContent = "";
    $("pushStatus").textContent = "";
    $("pushEnable").hidden = false;
    $("pushDisable").hidden = true;
    await removePush;
    if (familyToken)
      rpc("kbm_family_logout", { p_token: familyToken }).catch(() => {});
    if (old)
      fetch(SURL + "/rest/v1/rpc/ppg_review_logout", {
        method: "POST",
        headers: {
          apikey: SKEY,
          Authorization: "Bearer " + SKEY,
          "Content-Type": "application/json",
          "x-ubnb-ppg-session": old,
        },
        body: "{}",
        keepalive: true,
      }).catch(() => {});
  }
  $("identityExit").onclick = logoutAccount;
  const VAPID_PUBLIC_KEY =
    "BFsnhsU9_8_bhgexhV4h8bzVkskJPYDyzQmHkjN4EpNpsGhzCLqPWgFn_NduzOPQMMlks4ud04zKvUbf-DzYCIY";
  function pushKey() {
    return Uint8Array.from(
      atob(
        VAPID_PUBLIC_KEY.replace(/-/g, "+").replace(/_/g, "/") +
          "=".repeat((4 - (VAPID_PUBLIC_KEY.length % 4)) % 4),
      ),
      (c) => c.charCodeAt(0),
    );
  }
  async function pushRegistration() {
    return navigator.serviceWorker.register("/ppg-online-sw.js", {
      scope: "/ppg-online-push/",
    });
  }
  async function unbindPush() {
    const session = accountToken;
    if (!session || !("serviceWorker" in navigator)) return;
    const reg =
        await navigator.serviceWorker.getRegistration("/ppg-online-push/"),
      sub = await reg?.pushManager.getSubscription();
    if (sub)
      await privateRpc(
        "ppg_online_push",
        {
          p_action: "remove",
          p_subscription: { ...sub.toJSON(), app: "ppg-online" },
        },
        session,
        "",
      );
  }
  $("pushEnable").onclick = async () => {
    const b = $("pushEnable"),
      g = chatGeneration,
      account = accountToken;
    b.disabled = true;
    try {
      if (!chatToken) throw Error("Buka komunikasi dengan PIN terlebih dahulu");
      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      )
        throw Error(
          "Push belum didukung. Pada iPhone, tambahkan halaman ini ke Layar Utama lalu buka dari ikonnya.",
        );
      const permission = await Notification.requestPermission();
      if (permission !== "granted")
        throw Error(
          "Izin notifikasi belum diberikan. Aktifkan melalui pengaturan browser HP.",
        );
      const reg = await pushRegistration();
      if (!reg.active)
        await new Promise((resolve, reject) => {
          const w = reg.installing || reg.waiting;
          if (!w) return reject(Error("Service worker belum siap"));
          const timer = setTimeout(
            () => reject(Error("Service worker belum aktif. Coba lagi.")),
            15000,
          );
          w.addEventListener("statechange", () => {
            if (w.state === "activated") {
              clearTimeout(timer);
              resolve();
            }
          });
        });
      if (g !== chatGeneration || account !== accountToken) return;
      let sub = await reg.pushManager.getSubscription();
      if (!sub)
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: pushKey(),
        });
      if (g !== chatGeneration || account !== accountToken) return;
      await privateRpc("ppg_online_push", {
        p_action: "save",
        p_subscription: { ...sub.toJSON(), app: "ppg-online" },
      });
      if (g !== chatGeneration || account !== accountToken) return;
      $("pushStatus").textContent =
        "Notifikasi HP aktif. Isi pesan tetap dibuka melalui PIN.";
      b.hidden = true;
      $("pushDisable").hidden = false;
    } catch (e) {
      $("pushStatus").textContent = e.message;
    } finally {
      b.disabled = false;
    }
  };
  $("pushDisable").onclick = async () => {
    try {
      await unbindPush();
      $("pushStatus").textContent =
        "Notifikasi PPG di perangkat ini dimatikan.";
      $("pushEnable").hidden = false;
      $("pushDisable").hidden = true;
    } catch (e) {
      $("pushStatus").textContent = e.message;
    }
  };

  const workspacePage = "/ppg-online-workspace.html?v=21";
  const requestedView = new URLSearchParams(location.search).get("view");
  let entryToken = "";
  UBNBModuleAccess.configure(SURL, SKEY);
  function installSharedPPG() {
    const target = $("teacher");
    if (!target || !identity?.staff) return;
    let host = $("ppgSharedHost");
    if (!host) { host=document.createElement("div");host.id="ppgSharedHost";target.before(host); }
    if (window.UBAIDPPGShared) return window.UBAIDPPGShared.install(host);
    if (document.getElementById("ubaidPPGScript")) return;
    const tag=document.createElement("script");tag.id="ubaidPPGScript";tag.src="/assets/js/ubaid-ppg-shared.js?v=3";tag.onload=()=>window.UBAIDPPGShared?.install(host);document.head.append(tag);
  }
  async function applyOnlineEntry(result) {
    const n = ++identityGeneration;
    entryToken = result.entry_token;
    identity = result.identity;
    token = identity?.family_token || "";
    chatToken = result.pin_token || "";
    if (!identity?.ok)
      throw Error(identity?.error || "Profil PPG tidak tersedia");
    $("identityPanel").hidden = true;
    $("identityAccount").hidden = false;
    $("modeNav").hidden = false;
    $("modePickerLink").hidden = false;
    $("identityLabel").textContent = identity.name + " · " + identity.group;
    $("chatIdentity").textContent = identity.name;
    await configurePublisher(result);
    if (n !== identityGeneration) return;
    $("login").hidden = true;
    $("app").hidden = false;
    const showMonitoring = !identity.parent && identity.staff && !identity.workspace && !requestedView && !pendingThread;
    $("parent").hidden = showMonitoring;
    $("teacher").hidden = !showMonitoring;
    $("chatPanel").hidden = true;
    markMode(showMonitoring ? "teacher" : "parent");
    $("chatLogin").hidden = !!chatToken;
    $("chatApp").hidden = !chatToken;
    $("chatPanel").classList.toggle("chat-ready", !!chatToken);
    $("onlineEntryStatus").textContent = "";
    installSharedPPG();
    if (result.grant_token)
      sessionStorage.setItem(
        "dk_attendance_unlock_grant_" + UBNBModuleAccess.identity.did,
        result.grant_token,
      );
    if (identity.parent && token) await load();
    else await loadPersonal();
    if (n !== identityGeneration) return;
    if (showMonitoring) await loadStaff();
    if (n !== identityGeneration) return;
    if (chatToken) {
      await loadChatChildren();
      if (n !== identityGeneration) return;
      await refreshChat();
      startChatTimer();
      await openPendingThread();
    }
    clearTimeout(expiryTimer);
    expiryTimer = setTimeout(
      () => {
        logoutAccount();
        UBNBModuleAccess.clear();
        location.assign("/dashboard-kelompok.html");
      },
      Math.max(0, Date.parse(result.expires_at) - Date.now()),
    );
  }
  async function startOnline() {
    try {
      const person = await UBNBModuleAccess.resume();
      if (!person)
        throw Error("Pilih nama di Dashboard Kelompok terlebih dahulu.");
      accountToken = person.token;
      if (requestedView === "logout" && sessionStorage.getItem("ubnb_ppg_workspace_logout") === person.token) {
        const entry = UBNBModuleAccess.storedEntry();
        if (entry?.selected === person.token) entryToken = entry.entry;
        await $("identityExit").onclick();
        return;
      }
      if (requestedView === "modes") {
        $("onlineEntryStatus").textContent = "";
        $("rolePickerName").textContent = [person.name, person.group].filter(Boolean).join(" · ");
        $("ppgNavigation").hidden = true;
        document.body.classList.add("ppg-role-picker");
        $("modePicker").hidden = false;
        const entry = UBNBModuleAccess.storedEntry();
        if (entry?.selected === person.token && entry.profile?.ok && Date.parse(entry.expires_at) > Date.now())
          $("staffModeLink").href = workspacePage;
        $("modePickerTitle").focus();
        return;
      }
      const result = await UBNBModuleAccess.gate("ppg");
      if (result) {
        const defaultWorkspace = !result.identity?.parent && !requestedView && !pendingThread;
        if (result.identity?.ok && result.identity.workspace && (requestedView === "workspace" || defaultWorkspace)) {
          location.replace(workspacePage);
          return;
        }
        await applyOnlineEntry(result);
        if (requestedView === "monthly") {
          openMonthly();
          if (!publishScopes.length) $("onlineEntryStatus").textContent = "Penerbitan raport hanya untuk pemilik dan MT sesuai kelompok.";
        }
        if (requestedView === "chat") openChat();
        if (requestedView === "workspace" && result.identity?.staff) $("teacherMode").click();
        if (requestedView === "workspace" && !result.identity?.staff)
          $("onlineEntryStatus").textContent = "Akses Guru / Pengurus tidak tersedia untuk akun ini.";
      }
      else
        $("onlineEntryStatus").textContent =
          "Pilih kembali PPG Online dari pilihan modul untuk melanjutkan.";
    } catch (e) {
      $("onlineEntryStatus").textContent = e.message;
    }
  }
  const onlineLogout = logoutAccount;
  $("identityExit").onclick = async () => {
    sessionStorage.removeItem("ubnb_ppg_workspace_logout");
    $("identityExit").disabled = true;
    await Promise.race([onlineLogout(), new Promise(resolve => setTimeout(resolve, 1500))]).catch(() => {});
    UBNBModuleAccess.clear();
    location.replace("/dashboard-kelompok.html");
  };
  $("rolePickerExit").onclick = () => $("identityExit").click();
  startOnline();
})();
