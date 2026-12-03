import { afterEach, describe, expect, it } from "vitest";
import { agentAllowed, agentArgs } from "../lib/agentAuth";

const req = (key?: string, body?: unknown) => new Request("http://x/api/agent/leal-glass/book", {
  method: "POST", headers: key ? { "x-agent-key": key } : {}, body: body ? JSON.stringify(body) : undefined,
});
describe("phone receptionist access", () => {
  afterEach(() => { delete process.env.AGENT_API_KEY; });
  it("needs the exact key, and a long one", () => {
    process.env.AGENT_API_KEY = "k".repeat(48);
    expect(agentAllowed(req("k".repeat(48)))).toBe(true);
    expect(agentAllowed(req("k".repeat(47) + "x"))).toBe(false);
    expect(agentAllowed(req())).toBe(false);
    process.env.AGENT_API_KEY = "short";
    expect(agentAllowed(req("short"))).toBe(false);
  });
  it("reads Retell's {args, call} or plain args", async () => {
    expect((await agentArgs(req(undefined, { name: "book", args: { first_name: "Ana" }, call: { from_number: "+12015550100" } }))).args.first_name).toBe("Ana");
    expect((await agentArgs(req(undefined, { first_name: "Ana" }))).args.first_name).toBe("Ana");
  });
});
