"use client";
import { useEffect, useState } from "react";
import { card, btnSecondary } from "./ui";

type State = "checking" | "unsupported" | "needs-install" | "off" | "on" | "blocked";

const b64 = (s: string) => {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

/** "Turn on alerts": urgent calls and messages arrive as a phone notification that opens this app on the Calls screen. */
export default function PushToggle() {
  const [state, setState] = useState<State>("checking");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setState(isIos() && !standalone() ? "needs-install" : "unsupported"); return;
      }
      if (Notification.permission === "denied") { setState("blocked"); return; }
      try {
        const reg = await navigator.serviceWorker.register("/sw.js");
        const sub = await reg.pushManager.getSubscription();
        setState(sub && Notification.permission === "granted" ? "on" : "off");
      } catch { setState("unsupported"); }
    })();
  }, []);

  async function turnOn() {
    setBusy(true); setMsg("");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setState(perm === "denied" ? "blocked" : "off"); return; }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const k = await (await fetch("/api/push/key", { cache: "no-store" })).json();
      if (!k.key) throw new Error("no key");
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(k.key) }));
      const r = await fetch("/api/push/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
      if (!r.ok) throw new Error("save failed");
      setState("on"); setMsg("Alerts are on for this phone.");
    } catch { setMsg("Couldn't turn alerts on. Try again in a moment."); }
    finally { setBusy(false); }
  }
  async function turnOff() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await fetch("/api/push/subscribe", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) }); await sub.unsubscribe(); }
      setState("off"); setMsg("");
    } finally { setBusy(false); }
  }
  async function test() {
    setBusy(true); setMsg("");
    const r = await fetch("/api/push/test", { method: "POST" }).then((x) => x.json()).catch(() => null);
    setMsg(r && r.sent > 0 ? "Sent. It should show up in a few seconds." : "Nothing was sent. Turn alerts off and on again.");
    setBusy(false);
  }

  if (state === "checking" || state === "unsupported") return null;
  return (
    <section className={`${card} flex flex-col gap-2 p-4`} aria-label="Phone alerts">
      <div className="text-[15px] font-bold">{state === "on" ? "🔔 Alerts are on" : "🔔 Get urgent calls as a phone alert"}</div>
      {state === "needs-install" && (
        <p className="text-[13px] leading-snug text-muted">To get alerts on iPhone, add this app to your Home Screen first: tap the Share button in Safari, then <b>Add to Home Screen</b>. Open it from the Home Screen and come back here.</p>
      )}
      {state === "blocked" && <p className="text-[13px] leading-snug text-muted">Notifications are blocked for this app. Turn them on in iPhone Settings, then Notifications, then this app.</p>}
      {state === "off" && <p className="text-[13px] leading-snug text-muted">An urgent call or message pops up on your phone. Tap it and this app opens on the call.</p>}
      {state === "off" && <button className={btnSecondary} onClick={turnOn} disabled={busy}>{busy ? "Turning on…" : "Turn on alerts"}</button>}
      {state === "on" && (
        <div className="flex gap-2">
          <button className={btnSecondary} onClick={test} disabled={busy}>Send a test alert</button>
          <button className={btnSecondary} onClick={turnOff} disabled={busy}>Turn off</button>
        </div>
      )}
      {msg && <p className="text-[13px] text-muted" role="status">{msg}</p>}
    </section>
  );
}
