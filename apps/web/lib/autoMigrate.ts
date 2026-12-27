import fs from "node:fs";
import path from "node:path";
import { MERCHANTS_SQL, BACKFILL_SQL, ALERTS_SQL } from "@ce/core";
import { db } from "./db";

/**
 * Creates or updates the database tables. Only runs when AUTO_MIGRATE=1 (used by the staging
 * environment, which has no worker to do it). Every statement is idempotent, so running it twice is safe.
 * Production leaves AUTO_MIGRATE unset and keeps using the worker's migrate step.
 */
export async function autoMigrate(): Promise<void> {
  if (process.env.AUTO_MIGRATE !== "1") return;
  const candidates = [path.resolve(process.cwd(), "../../db/schema.sql"), path.resolve(process.cwd(), "db/schema.sql")];
  const file = candidates.find((p) => fs.existsSync(p));
  if (!file) {
    console.error("autoMigrate: db/schema.sql not found");
    return;
  }
  try {
    const pool = db();
    await pool.query("CREATE EXTENSION IF NOT EXISTS pgcrypto");
    await pool.query(fs.readFileSync(file, "utf8"));
    await pool.query(MERCHANTS_SQL);
    await pool.query(ALERTS_SQL);
    await pool.query(BACKFILL_SQL);
    console.log("autoMigrate: schema applied");
  } catch (e) {
    console.error("autoMigrate failed", e);
  }
}
