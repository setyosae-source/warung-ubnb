const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const tick = () => new Promise((r) => setImmediate(r));
function environment(html) {
  const dom = new JSDOM(html, {
      url: "https://ubnb.pw/dashboard-kelompok.html",
      runScripts: "outside-only",
    }),
    w = dom.window,
    calls = [],
    errors = [];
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
    if (ms < 10 && scheduled++ < 200)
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
    rpc: async (name, args) => {
      calls.push({ rpc: name, args });
      return {
        data: {
          ok: true,
          data: [],
          items: [],
          rows: [],
          payload: [],
          token: "UAT-att",
        },
        error: null,
      };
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
              },
              profile,
              expires_at: new Date(Date.now() + 3600000).toISOString(),
            }
          : { ok: true, enabled: false };
    if (n === "ppg_online_family_extra")
      d = {
        ok: true,
        family: { name: "UAT Family", children: [] },
        sessions: [],
        snapshot: null,
      };
    if (n === "ppg_online_workspace") d = { ok: true, profile };
    return { ok: true, json: async () => d };
  };
  return {
    dom,
    w,
    calls,
    errors,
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
    const env = environment(fs.readFileSync(path, "utf8"));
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
  }
  const online = environment(fs.readFileSync("ppg-online.html", "utf8"));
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
  const workspace = environment(
    fs.readFileSync("ppg-online-workspace.html", "utf8"),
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
  workspace.close();
  console.log(
    "PASS: both actual Dashboard HTML entries defer PIN/data to module selection, retain Database initialization, and remove embedded PPG",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
