const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
// Worker tests: no OS notification is displayed.
const events = {},
  notifications = [],
  opened = [];
const worker = {
  location: { origin: "https://ubnb.pw" },
  registration: {
    showNotification: async (...args) => notifications.push(args),
  },
  clients: {
    matchAll: async () => [],
    openWindow: async (url) => opened.push(url),
  },
  skipWaiting() {},
  addEventListener: (name, fn) => (events[name] = fn),
};
vm.runInNewContext(fs.readFileSync("ppg-review-sw.js", "utf8"), {
  self: worker,
  URL,
});
const emit = async (type, data) => {
  let task;
  events[type]({ ...data, waitUntil: (p) => (task = p) });
  await task;
};
(async () => {
  await emit("push", {
    data: {
      json: () => ({
        url: "https://evil.invalid/",
        body: "PRIVATE MESSAGE",
        title: "SECRET",
      }),
    },
  });
  assert.equal(notifications.length, 1);
  assert(!JSON.stringify(notifications[0]).includes("PRIVATE MESSAGE"));
  assert.equal(notifications[0][1].data.url, "https://ubnb.pw/ppg-review.html");
  await emit("push", {
    data: {
      json: () => {
        throw Error("malformed");
      },
    },
  });
  assert.equal(notifications.length, 2);
  await emit("notificationclick", {
    notification: { close() {}, data: { url: "https://evil.invalid/" } },
  });
  assert.equal(opened.length, 0);
  await emit("notificationclick", {
    notification: {
      close() {},
      data: { url: "/ppg-review.html?thread=synthetic" },
    },
  });
  assert.equal(opened[0], "https://ubnb.pw/ppg-review.html?thread=synthetic");
  // Compile the TypeScript edge with esbuild before running this test; inject stub database and sender.
  const path = process.argv[2];
  assert(path, "Pass compiled edge path (see docs/PPG_REVIEW_V12_UAT.md)");
  let handler,
    claimed = { ok: false },
    rpcCalls = [],
    sent = [],
    sendError = null,
    ack = true;
  const db = {
    rpc: async (name, args) => {
      rpcCalls.push({ name, args });
      return {
        data: name === "ppg_review_push_claim" ? claimed : { ok: ack },
        error: null,
      };
    },
  };
  const push = {
    setVapidDetails() {},
    sendNotification: async (sub, payload) => {
      sent.push({ sub, payload });
      if (sendError) throw sendError;
    },
  };
  vm.runInNewContext(fs.readFileSync(path, "utf8"), {
    Request,
    Response,
    console,
    Error,
    Deno: { env: { get: () => "" }, serve: (fn) => (handler = fn) },
    require: (name) =>
      name.startsWith("npm:@supabase") ? { createClient: () => db } : push,
    module: { exports: {} },
    exports: {},
  });
  const request = async (body) =>
    handler(
      new Request("https://test.invalid", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );
  assert.equal((await request({})).status, 400);
  const job = {
    id: "00000000-0000-0000-0000-000000000001",
    token: "a".repeat(64),
  };
  assert.equal((await request(job)).status, 403);
  assert.equal(sent.length, 0);
  claimed = {
    ok: true,
    targets: [
      {
        endpoint: "https://fcm.googleapis.com/fake",
        subscription: { endpoint: "fake" },
      },
    ],
    url: "/ppg-review.html?thread=synthetic",
  };
  let r = await request(job);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).sent, 1);
  assert.equal(rpcCalls.at(-1).args.p_results[0].status, "sent");
  assert(!sent[0].payload.includes("UAT Teacher"));
  claimed.targets[0].subscription = { endpoint: "fake", app: "ppg-online" };
  await request(job);
  assert.equal(
    JSON.parse(sent.at(-1).payload).url,
    "/ppg-online/?thread=synthetic",
    "Online notifications return to the Online module",
  );
  sendError = { statusCode: 410 };
  await request(job);
  assert.equal(rpcCalls.at(-1).args.p_results[0].status, "410");
  sendError = { statusCode: 503 };
  r = await request(job);
  assert.equal((await r.json()).retry, 1);
  assert.equal(rpcCalls.at(-1).args.p_results[0].status, "retry");
  sendError = null;
  ack = false;
  assert.equal(
    (await request(job)).status,
    500,
    "Failed acknowledgement is not reported as success",
  );
  console.log(
    "PASS: notification privacy, malformed payloads, URL isolation, job capability, send/expiry/retry and acknowledgement failures",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
