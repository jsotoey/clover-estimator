/** Runs once when the web server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { autoMigrate } = await import("./lib/autoMigrate");
  await autoMigrate();
  const { startBotWatch } = await import("./lib/botWatch");
  startBotWatch();
  const { startCalendarWatch } = await import("./lib/calWatch");
  startCalendarWatch();
}
