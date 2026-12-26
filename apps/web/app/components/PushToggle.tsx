"use client";
import { useEffect, useState } from "react";
import { card, btnPill, btnPillBrand } from "./ui";

type State = "checking" | "unsupported" | "needs-install" | "off" | "on" | "blocked";

const b64 = (s: string) => {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

/** Alerts: one small pill. Urgent calls and messages arrive as a phone notification that opens this app on the Calls screen. */
export default function PushToggle() {
  const [state, setState] = useState<State>("checking");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);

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
      setState("off"); setMsg(""); setMore(false);
    } finally { setBusy(false); }
  }
  async function test() {
    setBusy(true); setMsg("");
    const r = await fetch("/api/push/test", { method: "POST" }).then((x) => x.json()).catch(() => null);
    setMsg(r && r.sent > 0 ? "Sent. It should show up in a few seconds." : "Nothing was sent. Turn alerts off and on again.");
    setBusy(false);
  }

  if (state === "checking" || state === "unsupported") return null;
  const bell = <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0" /></svg>;

  return (
    <section aria-label="Phone alerts" className="flex flex-col gap-2">
      {state === "off" && <button className={btnPillBrand} onClick={turnOn} disabled={busy}>{bell}{busy ? "Turning on…" : "Turn on phone alerts"}</button>}
      {state === "on" && (
        <button className={`${btnPill} self-start text-brand`} onClick={() => setMore(!more)} aria-expanded={more}>{bell}Alerts on<span className="h-2 w-2 rounded-full bg-brand" aria-hidden="true" /></button>
      )}
      {state === "needs-install" && <button className={`${btnPill} self-start`} onClick={() => setMore(!more)} aria-expanded={more}>{bell}Set up phone alerts</button>}
      {state === "blocked" && <button className={`${btnPill} self-start`} onClick={() => setMore(!more)} aria-expanded={more}>{bell}Alerts are blocked</button>}
      {more && (
        <div className={`${card} flex flex-col gap-3 p-4`}>
          {state === "needs-install" && <p className="text-[14px] leading-snug">Add this app to your Home Screen: tap <b>Share</b> in Safari, then <b>Add to Home Screen</b>. Open it from there and tap the alerts button.</p>}
          {state === "blocked" && <p className="text-[14px] leading-snug">Notifications are blocked. Turn them on in iPhone Settings, then Notifications, then this app.</p>}
          {state === "on" && (
            <div className="flex flex-wrap gap-2">
              <button className={btnPill} onClick={test} disabled={busy}>Send a test</button>
              <button className={btnPill} onClick={turnOff} disabled={busy}>Turn off</button>
            </div>
          )}
        </div>
      )}
      {msg && <p className="text-[13px] text-muted" role="status">{msg}</p>}
    </section>
  );
}
