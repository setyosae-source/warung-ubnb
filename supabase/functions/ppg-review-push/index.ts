import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import webpush from "npm:web-push@3.6.7";

const env = (key: string) => Deno.env.get(key) || "";
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});
// The anonymous gateway JWT alone cannot authorize delivery. A short-lived,
// random database job capability is checked by a service-role-only RPC.
Deno.serve(async (req: Request) => {
  if (req.method !== "POST")
    return Response.json({ error: "POST required" }, { status: 405 });
  try {
    const { id, token, action } = await req.json();
    if (action === "health") {
      webpush.setVapidDetails(
        env("VAPID_SUBJECT"),
        env("VAPID_PUBLIC_KEY"),
        env("VAPID_PRIVATE_KEY"),
      );
      return Response.json({
        ok: true,
        configured:
          env("VAPID_PUBLIC_KEY") ===
          "BFsnhsU9_8_bhgexhV4h8bzVkskJPYDyzQmHkjN4EpNpsGhzCLqPWgFn_NduzOPQMMlks4ud04zKvUbf-DzYCIY",
      });
    }
    if (
      !/^[0-9a-f-]{36}$/.test(id || "") ||
      !/^[0-9a-f]{64}$/.test(token || "")
    ) {
      return Response.json({ error: "Invalid job" }, { status: 400 });
    }
    const { data: job, error } = await db.rpc("ppg_review_push_claim", {
      p_id: id,
      p_token: token,
    });
    if (error) throw error;
    if (!job?.ok)
      return Response.json({ error: "Job unavailable" }, { status: 403 });
    webpush.setVapidDetails(
      env("VAPID_SUBJECT"),
      env("VAPID_PUBLIC_KEY"),
      env("VAPID_PRIVATE_KEY"),
    );
    const payload = JSON.stringify({
      title: "PPG Digital UBNB",
      body: "Ada komunikasi privat baru. Buka dengan PIN Anda.",
      url: job.url,
      tag: "ppg-private",
    });
    const results = await Promise.all(
      job.targets.map(
        async (target: {
          endpoint: string;
          subscription: { app?: string };
        }) => {
          try {
            const targetPayload =
              target.subscription?.app === "ppg-online"
                ? JSON.stringify({
                    title: "PPG Online UBNB",
                    body: "Ada komunikasi privat baru. Buka dengan PIN Anda.",
                    tag: "ppg-private",
                    url: job.url.replace("/ppg-review.html", "/ppg-online/"),
                  })
                : payload;
            await webpush.sendNotification(target.subscription, targetPayload, {
              TTL: 3600,
              timeout: 10000,
            });
            return { endpoint: target.endpoint, status: "sent" };
          } catch (err) {
            const code = Number((err as { statusCode?: number }).statusCode);
            return {
              endpoint: target.endpoint,
              status: code === 404 || code === 410 ? String(code) : "retry",
            };
          }
        },
      ),
    );
    const completed = await db.rpc("ppg_review_push_complete", {
      p_id: id,
      p_token: token,
      p_results: results,
    });
    if (completed.error || !completed.data?.ok)
      throw Error("Acknowledgement failed");
    return Response.json({
      ok: true,
      sent: results.filter((r) => r.status === "sent").length,
      retry: results.filter((r) => r.status === "retry").length,
    });
  } catch {
    // Never log a capability, subscription key, or a private message.
    return Response.json({ error: "Push delivery failed" }, { status: 500 });
  }
});
