const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const { implForWrapper } = require("jsdom/lib/jsdom/living/generated/utils");
const tick = () => new Promise((r) => setImmediate(r));
function environment(html, options = {}) {
  const dom = new JSDOM(html, {
      url: new URL(options.path || "/dashboard-kelompok.html", "https://ubnb.pw").href,
      runScripts: "outside-only",
    }),
    w = dom.window,
    calls = [],
    errors = [],
    navigation = [];
  const location = implForWrapper(w.location);
  for (const method of ["assign", "replace"])
    location[method] = (path) => navigation.push({ method, path });
  let alive = true;
  const observers = [];
  const Observer = w.MutationObserver;
  w.MutationObserver = class extends Observer {
    constructor(fn) {
      super(fn);
      observers.push(this);
    }
  };
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.scrollTo = () => {};
  w.matchMedia = () => ({
    matches: false,
    addListener() {},
    addEventListener() {},
  });
  w.confirm = () => true;
  w.alert = () => {};
  w.URL.revokeObjectURL = () => {};
  let scheduled = 0;
  w.setTimeout = (fn, ms = 0) => {
    if ((ms < 10 || (options.lookup && ms === 250)) && scheduled++ < 200)
      Promise.resolve().then(() => {
        if (!alive) return;
        try {
          fn();
        } catch (e) {
          errors.push(e);
        }
      });
    return 1;
  };
  w.clearTimeout = () => {};
  w.setInterval = () => 1;
  w.clearInterval = () => {};
  w.requestAnimationFrame = (fn) => w.setTimeout(fn, 0);
  w.Headers = Headers;
  w.Request = Request;
  w.Response = Response;
  w.addEventListener("error", (e) => {
    errors.push(e.error || Error(e.message));
    e.preventDefault();
  });
  const profile = {
    ok: true,
    did: "UAT-person",
    nama: "UAT Person",
    scope: "PW4",
    pw: "PW4",
    dapukan: [{ dapukan: "MT Kelompok" }],
    can_edit: true,
    ...options.profile,
  };
  const query = (table) => {
    calls.push({ table });
    const q = new Proxy(
      {
        then: (resolve, reject) =>
          Promise.resolve({ data: [], error: null }).then(resolve, reject),
      },
      { get: (target, key) => (key === "then" ? target.then : (...args) => q) },
    );
    return q;
  };
  const db = {
    from: query,
    rpc: (name, args) => {
      if (name === "dk_attendance_logout") return {
        then(resolve, reject) {
          calls.push({ rpc: name, args });
          const response = options.failAttendanceLogout
            ? Promise.reject(Error("Server unavailable"))
            : Promise.resolve({ data: { ok: true }, error: null });
          return response.then(resolve, reject);
        },
      };
      calls.push({ rpc: name, args });
      return Promise.resolve({
        data: {
          ok: true,
          data: [],
          items: [],
          rows: [],
          payload: [],
          token: "UAT-att",
        },
        error: null,
      });
    },
    channel: () => ({
      on() {
        return this;
      },
      subscribe() {
        return this;
      },
      unsubscribe() {},
    }),
    removeChannel() {},
    storage: { from: () => ({}) },
  };
  w.supabase = { createClient: () => db };
  w.UBNBSecurity = {
    logout() {},
    resume() {
      return null;
    },
  };
  w.fetch = async (url, init) => {
    const n = String(url).split("/").pop(),
      a = JSON.parse(init.body);
    calls.push({ rpc: n, args: a });
    let d = { ok: true };
    if (n === "ppg_monthly_report_access") d = {ok:true,scopes:!profile.ok ? [] : profile.scope === "Desa" ? ["Desa","PW1","PW2","PW3","PW4"] : [profile.scope]};
    if (n === "ppg_monthly_recap" && a.p_action === "list") d = {ok:true,history:[],last_end:null};
    if (n === "raport_v2_publish") d = {ok:true,documents:7};
    if (n === "ppg_online_names") d = {ok:true,people:[{did:"UAT-person",nama:"UAT Person",group:"PW4"}]};
    if (n === "ppg_online_personal_report") d = {ok:true,events:[{date:"2026-11-20",name:"Sambung",status:"H"}],snapshot:options.personalSnapshot || null};
    if (n === "ppg_online_children") d = {ok:true,children:[]};
    if (n === "ppg_online_chat") {
      if (a.p_action === "list") d={ok:true,threads:[{id:"UAT-thread",topic:"Ketertiban",child_name:"UAT Child",participants:["UAT Parent","UAT Teacher"],last_body:"Pesan terakhir",last_at:"2026-11-20T10:00:00Z",unread:1},{id:"UAT-thread-2",topic:"Grup Kedua",child_name:"UAT Child",participants:["UAT Parent","UAT Teacher"],unread:0}]};
      if (a.p_action === "read") d={ok:true,messages:[{id:1,sender:"UAT Parent",body:"Halo guru",mine:true,created_at:"2026-11-20T10:00:00Z"}]};
    }
    if (n === "ppg_online_photos") d={ok:true,photos:[]};
    if (n === "ppg_online_followup") d={ok:true,tasks:[],participants:[]};
    if (n === "ppg_online_select")
      d = {
        ok: true,
        did: "UAT-person",
        name: "UAT Person",
        group: "PW4",
        token: "UAT-selected",
        expires_at: new Date(Date.now() + 3600000).toISOString(),
      };
    if (n === "ppg_online_access")
      d =
        a.p_action === "skip"
          ? {
              ok: true,
              entry_token: "UAT-entry",
              verified: false,
              identity: {
                ok: true,
                name: "UAT Parent",
                group: "PW4",
                parent: true,
                staff: false,
                family_token: "UAT-family",
                workspace: false,
                ...options.identity,
              },
              ...(options.chat ? {pin_token:"UAT-pin"} : {}),
              profile,
              ...(options.publishGrant ? {grant_token:"UAT-publish-grant"} : {}),
              expires_at: new Date(Date.now() + 3600000).toISOString(),
            }
          : { ok: true, enabled: false };
    if (n === "ppg_online_family_extra")
      d = {
        ok: true,
        family: { name: "UAT Family", children: [] },
        sessions: [],
        snapshot: null,
        ...options.familyReport,
      };
    if (n === "ppg_online_workspace") d = { ok: true, profile };
    return { ok: true, json: async () => d };
  };
  return {
    dom,
    w,
    calls,
    errors,
    navigation,
    close() {
      alive = false;
      for (const observer of observers) observer.disconnect();
      dom.window.close();
    },
  };
}
function evaluateScripts(env) {
  for (const s of env.w.document.querySelectorAll("script")) {
    const src = s.getAttribute("src");
    if (src && /^https:/.test(src)) continue;
    let code;
    if (src) {
      const path = src.split("?")[0];
      if (!fs.existsSync(path)) continue;
      code = fs.readFileSync(path, "utf8");
    } else code = s.textContent;
    if (code.trim())
      try {
        vm.runInContext(code, env.dom.getInternalVMContext(), {
          filename: src || "inline-dashboard",
        });
      } catch (e) {
        env.errors.push(e);
      }
  }
}
(async () => {
  for (const path of [
    "dashboard-kelompok.html",
    "dashboard-kelompok-v1.html",
  ]) {
    const env = environment(fs.readFileSync(path, "utf8"), {lookup:true});
    evaluateScripts(env);
    await tick();
    await tick();
    const { w, calls, errors } = env,
      $ = (id) => w.document.getElementById(id);
    assert($("module-name-form"), path + " unified name login exists");
    assert.equal(
      $("ppg-shell"),
      null,
      "PPG runtime is removed from Database page",
    );
    assert.equal(
      calls.filter((c) => c.rpc === "ppg_online_access").length,
      0,
      "No PIN procedure before selecting a module",
    );
    assert.equal($("module-name-pick").tagName,"INPUT","No second dropdown");
    $("module-name-search").value="UA"; $("module-name-search").dispatchEvent(new w.Event("input"));
    await tick(); await tick();
    assert.equal($("module-name-results").children.length,1,"Suggestions appear while typing");
    $("module-name-results").querySelector("button").click();
    assert.equal($("module-name-pick").value,"UAT-person");
    $("module-name-search").value="Different name"; $("module-name-search").dispatchEvent(new w.Event("input"));
    assert.equal($("module-name-pick").value,"","Editing clears prior identity");
    assert($("module-name-form").querySelector('[type="submit"]').disabled);
    await w.UBNBModuleAccess.select("UAT-person");
    await w.init();
    assert.equal($("ubnb-module-menu").hidden, false);
    assert.equal($("app").style.display, "none");
    assert.equal(
      calls.filter((c) => c.rpc === "ppg_online_access").length,
      0,
      "Name login only shows module menu",
    );
    $("ubnb-module-menu").querySelector("[data-database]").click();
    await tick();
    const gate = w.document.querySelector(".ubnb-module-lock");
    assert(gate, "Database requests module lock only after click");
    assert.match(gate.textContent, /Set sekarang/);
    assert.match(gate.textContent, /Set nanti/);
    assert(!gate.textContent.includes("Tidak usah ditanyakan"));
    [...gate.querySelectorAll("button")]
      .find((b) => b.textContent === "Set nanti")
      .click();
    await tick();
    await tick();
    await tick();
    assert.equal(
      $("app").style.display,
      "flex",
      "Existing database init still renders after explicit skip",
    );
    assert.equal($("ubnb-module-menu").hidden, true);
    await w.ppgShowPortal();
    assert.equal($("ubnb-module-menu").hidden, false);
    assert.equal($("app").style.display, "none");
    const important = errors.filter(
      (e) => !String(e.message).includes("ResizeObserver"),
    );
    assert.deepEqual(
      important.map((e) => e.message),
      [],
      path +
        " loads all retained database scripts without missing PPG dependencies",
    );
    env.close();

    const resumed = environment(fs.readFileSync(path, "utf8"), {
      path: "/" + path + "?modules=1",
      failAttendanceLogout: path.includes("-v1"),
    });
    const storage = resumed.w.sessionStorage;
    const identity = { did: "UAT-person", name: "UAT Person", token: "UAT-selected", expires_at: new Date(Date.now() + 3600000).toISOString() };
    storage.setItem("ubnb_module_identity_v13", JSON.stringify(identity));
    storage.setItem("ubnb_ppg_online_entry_v13", JSON.stringify({ selected: identity.token, entry: "UAT-entry" }));
    storage.setItem("dk_attendance_token", "UAT-att");
    storage.setItem("dk_attendance_unlock_grant_UAT-person", "UAT-grant");
    evaluateScripts(resumed);
    await tick();
    const menu = resumed.w.document.getElementById("ubnb-module-menu");
    assert.equal(menu.hidden, false, path + " resumes directly to the module picker");
    const exit = menu.querySelector("[data-exit]");
    await exit.onclick();
    assert.deepEqual(resumed.navigation, [{ method: "replace", path: "/dashboard-kelompok.html" }]);
    assert.equal(resumed.w.UBNBModuleAccess.identity, null);
    for (const key of ["ubnb_module_identity_v13", "ubnb_ppg_online_entry_v13", "dk_attendance_token", "dk_attendance_unlock_grant_UAT-person"])
      assert.equal(storage.getItem(key), null, key + " cleared on logout");
    assert(resumed.calls.some(c => c.rpc === "ppg_review_logout"));
    assert(resumed.calls.some(c => c.rpc === "dk_attendance_logout" && c.args.p_token === "UAT-att"));
    assert.deepEqual(resumed.errors.map(e => e.message), []);
    resumed.close();
  }
  const date = "2026-11-30";
  const student = { did: "UAT-student", nama: "UAT Student", cls: "Cabe Rawit Tahap C" };
  const sibling = { ...student, did: "UAT-sibling", nama: "UAT Sibling" };
  const online = environment(fs.readFileSync("ppg-online/index.html", "utf8"), {
    path: "/ppg-online/",
    familyReport: {
      family: { name: "UAT Family", children: [student, sibling] },
      sessionTeachers: {
        "UAT-kbm": { teacherName: "Pembuka sesi", teachers: ["Guru pertama"] },
        "UAT-other": { teacherName: "Guru kedua" },
      },
      sessions: [
        {
          id: "UAT-kbm",
          date,
          className: "KBM",
          students: [{ ...student, className: "Kelas C", status: "Hadir" }],
          generalMaterials: [],
          classLearning: [
            {
              className: "Cabe Rawit Tahap C",
              updatedAt: "2026-11-30T13:20:19.478Z",
              generalNote: "Lanjut latihan",
              generalMaterials: [{ text: "Latihan menulis", at: "2026-11-30T13:20:19.478Z" }],
            },
            {
              className: "Pra Remaja",
              generalNote: "Lanjut pertemuan depan",
              generalMaterials: [{ text: "Baca ayat" }, "Latihan <ayat>"],
            },
            { className: "Kelas Kosong", generalMaterials: [] },
          ],
          studentMaterials: { [student.did]: [{ text: "Latihan pribadi", id: "internal" }] },
        },
        {
          id: "UAT-other",
          date,
          className: "KBM",
          students: [{ ...sibling, className: student.cls, status: "Izin" }],
          classLearning: [{ className: student.cls, generalMaterials: ["Materi sesi kedua"] }],
        },
        {
          id: "UAT-single",
          date: "2026-11-29",
          className: student.cls,
          students: [{ ...sibling, status: "Sakit" }],
          generalMaterials: ["Ulangi materi"],
        },
      ],
    },
  });
  online.w.sessionStorage.setItem(
    "ubnb_module_identity_v13",
    JSON.stringify({
      did: "UAT-person",
      name: "UAT Parent",
      group: "PW4",
      token: "UAT-selected",
      expires_at: new Date(Date.now() + 3600000).toISOString(),
    }),
  );
  evaluateScripts(online);
  await tick();
  await tick();
  assert(
    online.w.document.querySelector(".ubnb-module-lock"),
    "Online landing asks for module PIN/onboarding",
  );
  assert.equal(
    online.calls.some((c) => c.rpc === "ppg_online_family_extra"),
    false,
    "No report is fetched before choosing module-entry procedure",
  );
  [...online.w.document.querySelectorAll(".ubnb-module-lock button")]
    .find((b) => b.textContent === "Set nanti")
    .click();
  await tick();
  await tick();
  assert.equal(
    online.w.document.getElementById("identityPanel").hidden,
    true,
    "No second name login on PPG landing",
  );
  assert.equal(online.w.document.getElementById("parent").hidden, false);
  const values = (name) => [...online.w.document.querySelectorAll("#sessions b")]
    .filter((label) => label.textContent === name)
    .map((label) => label.nextElementSibling.textContent);
  const month = online.w.document.getElementById("month");
  month.value = "2026-11";
  month.dispatchEvent(new online.w.Event("change"));
  await tick();
  const siblingDay = () => online.w.document.querySelector('#calendar [data-date="2026-11-29"]');
  assert.equal(siblingDay().disabled, true);
  assert.deepEqual(values("Kelas"), [student.cls]);
  assert.deepEqual(values("Guru"), ["Guru pertama"]);
  assert.deepEqual(values("Materi umum"), ["Cabe Rawit Tahap C\nLatihan menulis\nCatatan kelas: Lanjut latihan"]);
  assert.deepEqual(values("Materi khusus"), ["Latihan pribadi"]);
  const childSelect = online.w.document.getElementById("child");
  childSelect.value = sibling.did;
  childSelect.dispatchEvent(new online.w.Event("change"));
  assert.deepEqual(values("Guru"), ["Guru kedua"]);
  assert.deepEqual(values("Kehadiran"), ["Izin"]);
  assert.deepEqual(values("Materi umum"), ["Cabe Rawit Tahap C\nMateri sesi kedua"]);
  assert.deepEqual(values("Materi khusus"), ["Belum tercatat"]);
  assert.equal(siblingDay().disabled, false);
  siblingDay().click();
  assert.deepEqual(values("Materi umum"), ["Ulangi materi"]);
  assert.equal(online.w.document.getElementById("chatApp").hidden, true);
  online.w.document.getElementById("chatMode").click();
  online.w.document
    .getElementById("chatLoginForm")
    .dispatchEvent(new online.w.Event("submit", { cancelable: true }));
  await tick();
  assert(online.w.document.querySelector(".ubnb-module-lock"));
  assert(
    ![...online.w.document.querySelectorAll(".ubnb-module-lock button")].some(
      (b) => b.textContent === "Set nanti",
    ),
    "Actual consultation cannot skip PIN",
  );
  [...online.w.document.querySelectorAll(".ubnb-module-lock button")]
    .find((b) => b.textContent === "Kembali")
    .click();
  await tick();
  assert.deepEqual(
    online.errors.map((e) => e.message),
    [],
  );
  online.close();
  for (const staff of [false,true]) {
    const env=environment(fs.readFileSync("ppg-online.html","utf8"),{path:"/ppg-online/?view=parent",identity:{parent:false,staff,workspace:staff,family_token:null},chat:true,personalSnapshot:{start:"2026-11-01",end:"2026-11-28",personal:true,name:"UAT Personal",parents:[],children:[]}});
    env.w.sessionStorage.setItem("ubnb_module_identity_v13",JSON.stringify({did:"UAT-person",token:"UAT-selected",expires_at:new Date(Date.now()+3600000).toISOString()}));
    evaluateScripts(env);await tick();await tick();
    [...env.w.document.querySelectorAll(".ubnb-module-lock button")].find(b=>b.textContent==="Set nanti").click();
    await tick();await tick();await tick();
    const $=id=>env.w.document.getElementById(id);
    assert.equal($("personalReport").hidden,false,"Self report without children");
    assert.equal($("childCalendarSection").hidden,true);
    assert.match($("personalAttendance").textContent,/Sambung/);
    assert.match($("personalStatus").textContent,/100/);
    assert.equal($("pdf").hidden,false,"Personal published PDF is visible");
    assert.equal($("pdf").disabled,false,"Personal published PDF can be opened");
    let renderedSnapshot;
    env.w.UBNBRaportPDF={render(snapshot){renderedSnapshot=snapshot;return{save(){}}}};
    $("savePdf").click();assert.equal(renderedSnapshot.name,"UAT Personal","PDF uses personal snapshot");
    if(staff){
      assert.equal($("workspaceFrame"), null, "No embedded workspace");
      $("teacherMode").click();
      assert.deepEqual(env.navigation, [{ method: "assign", path: "/ppg-online-workspace.html?v=20" }]);
      assert(!env.calls.some(c=>c.rpc==="ppg_online_staff_monitor"),"No replacement monitoring screen");
    }
    $("parentMode").click();assert.equal($("parent").hidden,false);
    $("chatMode").click();await tick();await tick();
    assert.match($("chatList").textContent,/Pesan terakhir/);
    $("chatSearch").value="missing group";$("chatSearch").dispatchEvent(new env.w.Event("input"));
    assert.match($("chatList").textContent,/Grup tidak ditemukan/);
    $("chatSearch").value="";$("chatSearch").dispatchEvent(new env.w.Event("input"));
    $("chatNewGroup").click();assert.equal($("newChat").open,true);
    $("newChat").querySelector('[data-chat-close]').click();assert.equal($("newChat").open,false);
    $("chatList").querySelector("button").click();await tick();await tick();await tick();
    assert($("chatPanel").classList.contains("room-open"),"Mobile opens one group");
    assert.match($("chatMembers").textContent,/UAT Teacher/);
    $("chatInfoOpen").click();assert.equal($("chatInfo").open,true);
    assert(!$("chatRoom").contains($("followupPanel")),"Followups do not crowd conversation");
    $("chatInfo").querySelector('[data-chat-close]').click();
    $("chatBack").click();assert(!$("chatPanel").classList.contains("room-open"));
    $("chatList").querySelector("button").click();await tick();await tick();
    assert.equal($("chatRoom").hidden,false);
    assert.equal($("chatSend").parentElement.id,"chatRoom");
    assert($("chatMessages").querySelector(".chat-message.mine"));
    assert.match($("chatMessages").textContent,/Halo guru/);
    assert.equal($("followupPanel").open,false);
    assert($("chatSend").compareDocumentPosition($("followupPanel"))&4,"Composer appears before followup");
    $("chatBody").value="Draf grup pertama";
    $("chatList").querySelectorAll("button")[1].click();await tick();await tick();await tick();
    assert.equal($("chatBody").value,"","Draft is not copied to another group");
    $("chatList").querySelector("button").click();await tick();await tick();await tick();
    assert.equal($("chatBody").value,"Draf grup pertama","Draft is retained in its own group");
    $("chatAttach").click();assert.equal($("chatPhotoDialog").open,true);
    $("chatPhotoDialog").querySelector('[data-chat-close]').click();
    $("chatBody").value="Balasan uji";
    $("chatSend").dispatchEvent(new env.w.Event("submit",{cancelable:true}));await tick();await tick();
    assert(env.calls.some(c=>c.rpc==="ppg_online_chat"&&c.args.p_action==="send"&&c.args.p_thread==="UAT-thread"&&c.args.p_body==="Balasan uji"));
    env.w.sessionStorage.setItem("dashboard_kelompok_editor_session","stale");env.w.sessionStorage.setItem("dk_attendance_unlock_grant_UAT-person","stale");
    env.w.UBNBModuleAccess.clear();
    assert.equal(env.w.sessionStorage.getItem("dashboard_kelompok_editor_session"),null);
    assert.equal(env.w.sessionStorage.getItem("dk_attendance_unlock_grant_UAT-person"),null);
    assert.deepEqual(env.errors.map(e=>e.message),[]);
    env.close();
  }
  for (const scope of ["PW4", "Desa", "denied", "needs-pin"]) {
    const env=environment(fs.readFileSync("ppg-online.html","utf8"),{path:"/ppg-online/?view=monthly",identity:{parent:false,staff:scope!=="denied",workspace:scope!=="denied",family_token:null},profile:scope==="denied"?{ok:false}:{scope:scope==="needs-pin"?"PW4":scope},publishGrant:scope!=="needs-pin"});
    env.w.sessionStorage.setItem("ubnb_module_identity_v13",JSON.stringify({did:"UAT-person",token:"UAT-selected",expires_at:new Date(Date.now()+3600000).toISOString()}));
    evaluateScripts(env);await tick();await tick();
    [...env.w.document.querySelectorAll(".ubnb-module-lock button")].find(b=>b.textContent==="Set nanti").click();
    await tick();await tick();await tick();
    const $=id=>env.w.document.getElementById(id);
    assert.equal($("pdf").disabled,true,"No published personal snapshot cannot be downloaded");
    if(scope==="denied") {
      assert.equal($("monthlyMode").hidden,true,"No publication UI for non-pengurus");
    } else {
      assert.equal($("monthlyPanel").hidden,false,"Workspace report link opens publication");
      assert.equal($("teacher").hidden,true);
      assert.equal($("monthlyScope").options.length,scope==="Desa"?5:1,"Scope follows server profile");
      $("monthlyStart").value="2026-11-01";$("monthlyEnd").value="2026-11-28";
      env.w.confirm=()=>false;
      $("monthlyForm").dispatchEvent(new env.w.Event("submit",{cancelable:true}));await tick();
      assert(!env.calls.some(c=>c.rpc==="raport_v2_publish"),"Cancel cannot publish");
      env.w.confirm=()=>true;
      $("monthlyStart").value="2026-11-29";
      $("monthlyForm").dispatchEvent(new env.w.Event("submit",{cancelable:true}));await tick();
      assert.match($("monthlyStatus").textContent,/Periode tidak valid/);
      $("monthlyStart").value="2026-11-01";
      $("monthlyForm").dispatchEvent(new env.w.Event("submit",{cancelable:true}));
      $("monthlyForm").dispatchEvent(new env.w.Event("submit",{cancelable:true}));await tick();await tick();
      if(scope==="needs-pin"){
        assert(env.w.document.querySelector(".ubnb-module-lock"),"Unverified entry requires PIN to publish");
        assert(!env.calls.some(c=>c.rpc==="raport_v2_publish"));
        [...env.w.document.querySelectorAll(".ubnb-module-lock button")].find(b=>b.textContent==="Kembali").click();await tick();
      }else{
        const calls=env.calls.filter(c=>c.rpc==="raport_v2_publish");
        assert.equal(calls.length,1,"Duplicate submits publish once");
        assert.equal(calls[0].args.p_scope,scope);
        assert.equal(calls[0].args.p_grant,"UAT-publish-grant");
        assert.equal(calls[0].args.p_did,"UAT-person");
        assert.match($("monthlyStatus").textContent,/Berhasil menerbitkan 7 raport/);
      }
      $("parentMode").click();assert.equal($("monthlyPanel").hidden,true);
    }
    assert.deepEqual(env.errors.map(e=>e.message),[]);
    env.close();
  }
  const direct = environment(fs.readFileSync("ppg-online/index.html", "utf8"), {
    path: "/ppg-online/",
    identity: { parent: false, staff: true, workspace: true, family_token: null },
  });
  direct.w.sessionStorage.setItem("ubnb_module_identity_v13", JSON.stringify({
    did: "UAT-person", token: "UAT-selected", expires_at: new Date(Date.now() + 3600000).toISOString(),
  }));
  evaluateScripts(direct);
  await tick();
  [...direct.w.document.querySelectorAll(".ubnb-module-lock button")]
    .find(b => b.textContent === "Set nanti").click();
  await tick();
  assert.deepEqual(direct.navigation, [{ method: "replace", path: "/ppg-online-workspace.html?v=20" }]);
  assert.deepEqual(direct.errors.map(e => e.message), []);
  direct.close();

  const workspace = environment(
    fs.readFileSync("ppg-online-workspace.html", "utf8"),
    { path: "/ppg-online-workspace.html?v=20" },
  );
  workspace.w.sessionStorage.setItem(
    "ubnb_module_identity_v13",
    JSON.stringify({
      did: "UAT-person",
      name: "UAT Teacher",
      group: "PW4",
      token: "UAT-selected",
      expires_at: new Date(Date.now() + 3600000).toISOString(),
    }),
  );
  workspace.w.sessionStorage.setItem(
    "ubnb_ppg_online_entry_v13",
    JSON.stringify({ selected: "UAT-selected", entry: "UAT-entry" }),
  );
  assert(workspace.w.document.getElementById("login-wrap").hidden, "Legacy form starts hidden");
  assert(workspace.w.document.getElementById("login-wrap").hasAttribute("inert"), "Legacy form cannot receive focus");
  assert.match(workspace.w.document.querySelector("#ppg-workspace-status [role=status]").textContent, /Memuat ruang kerja/);
  evaluateScripts(workspace);
  await tick();
  await tick();
  await tick();
  assert(
    workspace.w.document.getElementById("ppg-shell"),
    "Existing PPG workspace is present in its standalone document",
  );
  assert(
    workspace.calls.some((c) => c.rpc === "ppg_online_workspace"),
    "Workspace validates server-side module entry before loading",
  );
  assert.deepEqual(
    workspace.errors.map((e) => e.message),
    [],
    "Extracted workspace loads its original dependencies",
  );
  assert.equal(workspace.w.document.getElementById("ppg-workspace-status"), null, "Loading state clears on successful entry");
  const button = id => workspace.w.document.getElementById(id);
  const tab = page => workspace.w.document.querySelector(`.ppg-tab[data-page="${page}"]`);
  assert.equal(tab("keluarga-anak"), null, "Family and child report has no staff tab");
  workspace.w.kbmFamilyOpen();
  assert.equal(button("kfr-page"), null, "Legacy staff report cannot open directly");
  workspace.w.ppgOpenPage("laporan", tab("laporan"));
  await tick();
  const recap = button("ppg-monthly-recap");
  assert(recap && !recap.hidden, "Laporan opens the monthly summary");
  assert.equal(recap.querySelectorAll(".ppg56-report-card").length, 2);
  assert.equal(recap.querySelector("[data-action=pdf]").hidden, true);
  assert(workspace.calls.some(c => c.rpc === "ppg_monthly_recap" && c.args.p_action === "list"));
  const archive = recap.querySelector("[data-action=legacy]");
  archive.click();
  assert.equal(archive.getAttribute("aria-expanded"), "true");
  assert(button("ppg-page-laporan").classList.contains("ppg-recap-show-archive"));
  workspace.w.ppgOpenPage("dashboard", tab("dashboard"));
  await tick();
  assert.equal(recap.hidden, true, "Summary is hidden outside Laporan");
  assert.deepEqual(workspace.errors.map(e => e.message), []);
  workspace.w.ubnb69Menu.setupPPG();
  button("ppg69-door-btn").click();
  button("ppg69-switch").click();
  button("ppg-scope-back").click();
  button("ppg69-door-btn").click();
  assert.match(button("ppg69-logout").textContent, /Keluar dari PPG/);
  button("ppg69-logout").click();
  const onlineMenu = button("online-menu");
  const [reportLink, chatLink] = onlineMenu.querySelectorAll("button");
  reportLink.click();
  chatLink.click();
  workspace.w.keluar();
  assert.deepEqual(workspace.navigation, [
    { method: "assign", path: "/ppg-online/?view=modes" },
    { method: "assign", path: "/ppg-online/?view=modes" },
    { method: "assign", path: "/dashboard-kelompok.html?modules=1" },
    { method: "assign", path: "/ppg-online/?view=monthly" },
    { method: "assign", path: "/ppg-online/?view=chat" },
    { method: "replace", path: "/ppg-online/?view=logout" },
  ]);
  assert.equal(workspace.w.sessionStorage.getItem("ubnb_ppg_workspace_logout"), "UAT-selected");

  const picker = environment(fs.readFileSync("ppg-online/index.html", "utf8"), {
    path: "/ppg-online/?view=modes",
  });
  picker.w.sessionStorage.setItem("ubnb_module_identity_v13", workspace.w.sessionStorage.getItem("ubnb_module_identity_v13"));
  picker.w.sessionStorage.setItem("ubnb_ppg_online_entry_v13", JSON.stringify({
    selected: "UAT-selected", entry: "UAT-entry", profile: {ok: true},
    expires_at: new Date(Date.now() + 3600000).toISOString(),
  }));
  evaluateScripts(picker);
  await tick();
  assert.equal(picker.w.document.getElementById("modePicker").hidden, false);
  assert.match(picker.w.document.getElementById("staffModeLink").href, /ppg-online-workspace\.html\?v=20$/);
  assert.match(picker.w.document.querySelector("#modePicker a").href, /view=parent$/);
  assert(!picker.calls.some(c => c.rpc === "ppg_online_access"), "Mode picker does not prompt for PIN");
  assert.deepEqual(picker.errors.map(e => e.message), []);
  picker.close();

  const logout = environment(fs.readFileSync("ppg-online/index.html", "utf8"), {
    path: "/ppg-online/?view=logout",
  });
  for (const key of ["ubnb_module_identity_v13", "ubnb_ppg_online_entry_v13", "ubnb_ppg_workspace_logout"])
    logout.w.sessionStorage.setItem(key, workspace.w.sessionStorage.getItem(key));
  evaluateScripts(logout);
  await tick();
  assert.deepEqual(logout.navigation, [{ method: "replace", path: "/dashboard-kelompok.html" }]);
  assert.equal(logout.w.sessionStorage.getItem("ubnb_module_identity_v13"), null);
  assert.equal(logout.w.sessionStorage.getItem("ubnb_ppg_online_entry_v13"), null);
  assert(!logout.calls.some(c => c.rpc === "ppg_online_access"), "Logout does not prompt for PIN");
  assert.deepEqual(logout.errors.map(e => e.message), []);
  logout.close();
  workspace.close();
  const expired = environment(fs.readFileSync("ppg-online-workspace.html", "utf8"), { path: "/ppg-online-workspace.html?v=20" });
  evaluateScripts(expired);
  await tick();
  assert.match(expired.w.document.querySelector("#ppg-workspace-status [role=status]").textContent, /Masuk melalui PPG Online/);
  assert.equal(expired.w.document.querySelector("#ppg-workspace-status a").hidden, false);
  assert(expired.w.document.getElementById("login-wrap").hidden);
  assert.deepEqual(expired.errors.map(e => e.message), []);
  expired.close();
  console.log(
    "PASS: both actual Dashboard HTML entries defer PIN/data to module selection, retain Database initialization, and remove embedded PPG",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
