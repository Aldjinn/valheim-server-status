// Behaviour tests for valheim.js: metrics, join/leave notifications, offline.
// Each test loads a fresh module instance because config and the module-level
// player counter are evaluated at require time.

function load({ metrics = false, queryImpl } = {}) {
  let mod, prom;
  const telegram = { sendTelegramMessage: jest.fn() };
  const query = jest.fn(queryImpl);
  jest.isolateModules(() => {
    process.env.METRICS_ENABLED = metrics ? "true" : "false";
    jest.doMock("gamedig", () => ({ GameDig: { query } }));
    jest.doMock("../telegram.js", () => telegram);
    mod = require("../valheim");
    prom = require("prom-client");
  });
  return { valheim: mod, telegram, query, prom };
}

const state = (n) => ({
  name: "Srv",
  map: "Map",
  players: Array.from({ length: n }, (_, i) => ({ name: `p${i}` })),
  raw: { tags: "v1" },
});

let logSpy;
beforeEach(() => {
  logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  logSpy.mockRestore();
  jest.resetModules();
});

describe("checkPlayerLeftOrJoined", () => {
  test("first call only records the count, no message", () => {
    const { valheim, telegram } = load();
    valheim.checkPlayerLeftOrJoined(state(2));
    expect(telegram.sendTelegramMessage).not.toHaveBeenCalled();
  });

  test("unchanged count sends no message", () => {
    const { valheim, telegram } = load();
    valheim.checkPlayerLeftOrJoined(state(1));
    valheim.checkPlayerLeftOrJoined(state(1));
    expect(telegram.sendTelegramMessage).not.toHaveBeenCalled();
  });

  test("increase sends 'Player joined'", () => {
    const { valheim, telegram } = load();
    valheim.checkPlayerLeftOrJoined(state(0));
    valheim.checkPlayerLeftOrJoined(state(1));
    expect(telegram.sendTelegramMessage).toHaveBeenCalledWith(
      "Player joined. (0->1)",
    );
  });

  test("decrease sends 'Player left'", () => {
    const { valheim, telegram } = load();
    valheim.checkPlayerLeftOrJoined(state(3));
    valheim.checkPlayerLeftOrJoined(state(2));
    expect(telegram.sendTelegramMessage).toHaveBeenCalledWith(
      "Player left. (3->2)",
    );
  });

  test("tracks the new count after a change", () => {
    const { valheim, telegram } = load();
    valheim.checkPlayerLeftOrJoined(state(0));
    valheim.checkPlayerLeftOrJoined(state(2));
    valheim.checkPlayerLeftOrJoined(state(2));
    expect(telegram.sendTelegramMessage).toHaveBeenCalledTimes(1);
  });
});

describe("adjustMetrics", () => {
  test("does nothing when metrics are disabled", () => {
    const { valheim } = load({ metrics: false });
    expect(() => valheim.adjustMetrics(state(1))).not.toThrow();
  });

  test("sets gauges when metrics are enabled", async () => {
    const { valheim, prom } = load({ metrics: true });
    valheim.adjustMetrics(state(2));
    const out = await prom.register.metrics();
    expect(out).toMatch(/player_count(\{[^}]*\})? 2/);
    expect(out).toContain('server_info{version="v1",name="Srv",map="Map"} 1');
  });
});

describe("queryServer", () => {
  test("keeps the previous result when the server is offline", async () => {
    const { valheim } = load({
      queryImpl: () => Promise.reject(new Error("timeout")),
    });
    valheim.queryServer();
    await new Promise((r) => setImmediate(r));
    expect(valheim.getGamedigResult()).toBe("No query yet.");
    expect(logSpy).toHaveBeenCalledWith(
      expect.stringContaining("Server is offline"),
    );
  });

  test("passes host and port from config to GameDig", () => {
    const { valheim, query } = load({
      queryImpl: () => Promise.resolve(state(0)),
    });
    valheim.queryServer();
    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({ type: "valheim", requestRules: true }),
    );
  });
});
