// DOM regression tests with synthetic fixtures. No real network/browser accounts.
// Install jsdom@26.1.0 in your test environment, then run node tests/ppg-review-ui.cjs.
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm");
const { JSDOM } = require("jsdom");
const html = fs
  .readFileSync("ppg-review.html", "utf8")
  .replace(/<script[\s\S]*?<\/script>/g, "");
const code = fs.readFileSync("assets/js/ppg-review.js", "utf8");
const materialCode = fs.readFileSync("assets/js/ppg-material-display.js", "utf8");
let calls = [],
  pendingFamily = null,
  pendingNames = null,
  profile = "dual";
const family = {
  ok: true,
  family: {
    name: "UAT Family",
    children: [{ did: "UAT-child", nama: "UAT Child", cls: "Kelas A" }],
  },
  snapshot: null,
  sessions: [
    {
      id: "UAT-session",
      date: "2026-11-20",
      className: "Cabe Rawit Tahap A",
      students: [{ did: "UAT-child", status: "Hadir" }],
      classLearning: [
        { className: "Cabe Rawit Tahap A", generalMaterials: [{ text: "Materi kelas A", at: "internal timestamp" }], generalNote: "Catatan guru", updatedAt: "internal timestamp" },
        { className: "Pra Remaja", generalMaterials: [{ text: "Materi kelas lain" }] },
      ],
      studentMaterials: { "UAT-child": ["Materi lama", { text: "Materi baru", source: "internal" }] },
    },
  ],
};
const dom = new JSDOM(html, {
    url: "https://ubnb.pw/ppg-review.html",
    runScripts: "outside-only",
  }),
  w = dom.window,
  $ = (id) => w.document.getElementById(id);
w.HTMLElement.prototype.scrollIntoView = () => {};
w.confirm = () => true;
w.URL.revokeObjectURL = () => {};
w.fetch = async (url, init) => {
  const name = String(url).split("/").pop(),
    args = JSON.parse(init.body),
    headers = init.headers;
  calls.push({ name, args, headers });
  let d;
  if (name === "ppg_review_names") {
    if (pendingNames) return pendingNames;
    d = {
      ok: true,
      people: [{ did: "UAT-dual", nama: "UAT Parent Teacher", group: "PW4" }],
    };
  } else if (name === "ppg_review_login")
    d = {
      ok: true,
      token: "UAT-operational-" + profile,
      expires_at: new Date(Date.now() + 3600000).toISOString(),
      identity: {
        name: "UAT " + profile,
        group: "PW4",
        parent: profile !== "teacher",
        staff: profile !== "parent",
        family_token: profile === "teacher" ? null : "UAT-family",
        pin_set: false,
      },
    };
  else if (name === "ppg_review_family_extra") {
    if (pendingFamily) return pendingFamily;
    d = family;
  } else if (name === "ppg_review_staff_monitor")
    d = {
      ok: true,
      profile: {
        name: "UAT Teacher",
        teacher: true,
        monitorScopes: [],
        teacherScopes: ["PW4"],
      },
      sessions: [
        {
          id: "UAT-session",
          scope: "PW4",
          date: "2026-11-20",
          className: "Kelas A",
          students: 1,
          present: 1,
          teachers: 1,
          status: "active",
        },
      ],
    };
  else if (name === "ppg_review_staff_detail") d = { ok: true, session: family.sessions[0] };
  else if (name === "ppg_review_unlock") d = { ok: true, token: "UAT-PIN" };
  else if (name === "ppg_review_children")
    d = {
      ok: true,
      children: [
        { did: "UAT-child", nama: "UAT Child", group: "PW4", class: "Kelas A" },
      ],
    };
  else if (name === "ppg_review_chat")
    d =
      args.p_action === "read"
        ? {
            ok: true,
            messages: [
              {
                id: 1,
                sender: "UAT Teacher",
                body: "<img src=x onerror=alert(1)>",
                mine: false,
              },
            ],
          }
        : { ok: true, threads: [] };
  else if (name === "ppg_review_photos") d = { ok: true, photos: [] };
  else if (name === "ppg_review_followup")
    d = { ok: true, tasks: [], participants: [] };
  else d = { ok: true };
  return { ok: true, json: async () => d };
};
vm.runInContext(materialCode, dom.getInternalVMContext());
vm.runInContext(code, dom.getInternalVMContext());
const event = (id) => ({ preventDefault() {}, currentTarget: $(id) });
const login = async () => {
  await w.searchIdentity();
  $("identityName").value = "UAT-dual";
  await $("identityForm").onsubmit(event("identityForm"));
};
(async () => {
  $("identitySearch").value = "UAT";
  await login();
  assert.equal($("identityPanel").hidden, true);
  assert.equal($("parentMode").hidden, false);
  assert.equal($("teacherMode").hidden, false);
  assert.match($("family").textContent, /UAT Family/);
  assert.match($("sessions").textContent, /Hadir/);
  const fields = [...$("sessions").querySelectorAll("b")];
  assert.equal(fields.find(b => b.textContent === "Materi umum").nextElementSibling.textContent, "Materi kelas A");
  assert.equal(fields.find(b => b.textContent === "Materi khusus").nextElementSibling.textContent, "Materi lama\nMateri baru");
  assert.equal($("pdf").disabled, true);
  assert.equal(
    calls.some((c) => c.name === "ppg_review_pin_login"),
    false,
  );
  assert.equal(
    calls.some((c) => c.name === "ppg_review_unlock"),
    false,
    "Ordinary login never asks for PIN",
  );
  $("teacherMode").click();
  await new Promise((r) => setImmediate(r));
  assert.equal($("staffView").hidden, false);
  assert.equal($("openClassButton").hidden, false);
  const staff = calls.find((c) => c.name === "ppg_review_staff_monitor");
  assert.match(staff.headers["x-ubnb-ppg-session"], /UAT-operational/);
  assert.equal(staff.headers["x-ubnb-ppg-pin"], "");
  const detailButton = [...w.document.querySelectorAll("button")].find(b => b.textContent === "Lihat detail kelas");
  await detailButton.onclick();
  assert.match($("staffDetailBody").textContent, /Catatan umum: Catatan guru/);
  assert.doesNotMatch($("staffDetailBody").textContent, /className|updatedAt|generalMaterials|internal timestamp/);
  $("chatMode").click();
  assert.equal($("chatLogin").hidden, false);
  assert.equal($("chatApp").hidden, true);
  assert.equal($("chatConfirm").required, true);
  $("chatSecret").value = "123456";
  $("chatConfirm").value = "123456";
  await $("chatLoginForm").onsubmit(event("chatLoginForm"));
  assert.equal($("chatApp").hidden, false);
  assert.equal($("chatConfirm").required, false);
  assert.equal($("chatSecret").value, "");
  await w.readThread({ id: "UAT-thread", topic: "UAT topic" });
  assert.match($("chatMessages").textContent, /<img/);
  assert.equal(
    $("chatMessages").querySelector("img"),
    null,
    "Message uses textContent",
  );
  // Dedicated push scope and bound identity survive async logout cleanup.
  const sub = {
    toJSON: () => ({
      endpoint: "https://fcm.googleapis.com/synthetic",
      keys: { p256dh: "synthetic", auth: "synthetic" },
    }),
  };
  const registration = {
    active: true,
    pushManager: { getSubscription: async () => sub },
  };
  let registrations = [];
  Object.defineProperty(w.navigator, "serviceWorker", {
    configurable: true,
    value: {
      register: async (url, options) => {
        registrations.push({ url, options });
        return registration;
      },
      getRegistration: async () => registration,
    },
  });
  w.PushManager = function () {};
  w.Notification = { requestPermission: async () => "granted" };
  await $("pushEnable").onclick();
  assert.equal(registrations[0].url, "/ppg-review-sw.js");
  assert.equal(registrations[0].options.scope, "/ppg-review-push/");
  assert.equal($("pushDisable").hidden, false);
  assert.equal(
    calls.filter((c) => c.name === "ppg_review_push").at(-1).headers[
      "x-ubnb-ppg-pin"
    ],
    "UAT-PIN",
  );
  $("chatExit").click();
  assert.equal($("chatApp").hidden, true);
  assert.equal($("chatMessages").textContent, "");
  assert.equal(
    $("identityPanel").hidden,
    true,
    "Lock chat keeps operational session",
  );
  $("parentMode").click();
  assert.equal($("parent").hidden, false);
  // A delayed family response must not restore the previous account's data after logout.
  let resolve;
  pendingFamily = new Promise((r) => (resolve = r));
  const load = w.load();
  await w.logoutAccount();
  const removal = calls
    .filter((c) => c.name === "ppg_review_push" && c.args.p_action === "remove")
    .at(-1);
  assert.equal(
    removal.headers["x-ubnb-ppg-session"],
    "UAT-operational-dual",
    "Logout retains the old binding identity through async cleanup",
  );
  resolve({ ok: true, json: async () => family });
  await load;
  pendingFamily = null;
  assert.equal($("identityPanel").hidden, false);
  assert.equal($("family").textContent, "");
  assert.equal($("calendar").textContent, "");
  profile = "teacher";
  await login();
  assert.equal($("parentMode").hidden, true);
  assert.equal($("teacher").hidden, false);
  assert.equal($("teacherMode").hidden, false);
  await w.logoutAccount();
  profile = "parent";
  await login();
  assert.equal($("teacherMode").hidden, true);
  assert.equal($("parent").hidden, false);
  // A stale name lookup must not replace a more recent query's result.
  let oldResolve;
  pendingNames = new Promise((r) => (oldResolve = r));
  const oldSearch = w.searchIdentity();
  pendingNames = null;
  $("identitySearch").value = "Different";
  await w.searchIdentity();
  oldResolve({
    ok: true,
    json: async () => ({
      ok: true,
      people: [{ did: "stale", nama: "STALE", group: "PW4" }],
    }),
  });
  await oldSearch;
  assert.equal($("identityName").textContent.includes("STALE"), false);
  await w.logoutAccount();
  assert.equal(w.localStorage.length, 0);
  assert.equal(w.sessionStorage.length, 0);
  console.log(
    "PASS: role modes, family calendar, PIN-only communication, text escaping, lock/logout cleanup, stale responses, and no persisted tokens",
  );
  dom.window.close();
})().catch((e) => {
  console.error(e);
  dom.window.close();
  process.exitCode = 1;
});
