import { closeAlert, openAlert, type Alert } from "@ce/core";
import { db } from "./db";

/** Phone alerts from the bot computer (see packages/core/src/alerts.ts). Never throws. */
const topic = () => process.env.ALERT_NTFY_TOPIC;
const appUrl = () => (process.env.APP_URL ?? "https://web-production-9c73aa3b.up.railway.app").replace(/\/$/, "");
const q = (sql: string, params?: unknown[]) => db().query(sql, params);

export async function problem(key: string, a: Omit<Alert, "click">, repeatHours = 6): Promise<void> {
  await openAlert(q, topic(), key, { ...a, click: `${appUrl()}/clover` }, repeatHours).catch(() => false);
}

export async function fixed(key: string, a: Omit<Alert, "click">): Promise<void> {
  await closeAlert(q, topic(), key, { ...a, click: `${appUrl()}/clover` }).catch(() => false);
}
