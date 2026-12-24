// Tests for server startup (main), scheduling and graceful shutdown.

function load({ nodeEnv = "test", startupMessage = false, metrics = false } = {}) {
  const calls = {};
  const server = { close: jest.fn((cb) => cb && cb()) };
  const realExpress = jest.requireActual("express");
  const listen = jest.fn(() => server);
  const use = jest.fn();
  const scheduleJob = jest.fn((cron, fn) => {
    calls.cron = cron;
    calls.cronFn = fn;
    return {};
  });
  const telegram = { sendTelegramMessage: jest.fn() };
  const valheim = { queryServer: jest.fn(), getGamedigResult: jest.fn() };
  const metricsMw = (req, res, next) => next();
  const apiMetrics = jest.fn(() => metricsMw);

  const savedEnv = {
    NODE_ENV: process.env.NODE_ENV,
    TELEGRAM_STARTUP_MESSAGE: process.env.TELEGRAM_STARTUP_MESSAGE,
    METRICS_ENABLED: process.env.METRICS_ENABLED,
    VALHEIM_QUERY_CRON: process.env.VALHEIM_QUERY_CRON,
  };
  process.env.NODE_ENV = nodeEnv;
  process.env.TELEGRAM_STARTUP_MESSAGE = String(startupMessage);
  process.env.METRICS_ENABLED = String(metrics);
  process.env.VALHEIM_QUERY_CRON = "*/5 * * * *";

  let mod;
  jest.isolateModules(() => {
    const expressMock = () => {
      const app = realExpress();
      app.listen = listen;
      const origUse = app.use.bind(app);
      app.use = (...a) => {
        use(...a);
        return origUse(...a);
      };
      return app;
    };
    Object.assign(expressMock, realExpress);
    jest.doMock("express", () => expressMock);
    jest.doMock("node-cron", () => ({ schedule: scheduleJob }));
    jest.doMock("prometheus-api-metrics", () => apiMetrics);
    jest.doMock("../telegram.js", () => telegram);
    jest.doMock("../valheim.js", () => valheim);
    jest.doMock("git-last-commit", () => ({ getLastCommit: jest.fn() }));
    mod = require("../server");
  });

  const restore = () =>
    Object.entries(savedEnv).forEach(([k, v]) =>
      v === undefined ? delete process.env[k] : (process.env[k] = v),
    );
  return { mod, server, listen, use, scheduleJob, telegram, valheim, apiMetrics, calls, restore };
}

let logSpy;
let onSpy;
beforeEach(() => {
  logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
  onSpy = jest.spyOn(process, "on").mockImplementation(() => process);
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.resetModules();
});

describe("scheduling", () => {
  test("does not schedule a job in test mode", () => {
    const t = load({ nodeEnv: "test" });
    t.restore();
    expect(t.scheduleJob).not.toHaveBeenCalled();
  });

  test("schedules the query job outside test mode", () => {
    const t = load({ nodeEnv: "production" });
    t.restore();
    expect(t.scheduleJob).toHaveBeenCalledWith("*/5 * * * *", expect.any(Function));
    t.calls.cronFn();
    expect(t.valheim.queryServer).toHaveBeenCalledTimes(1);
  });
});

describe("main()", () => {
  test("starts listening, queries once and skips optional features by default", () => {
    const t = load();
    t.restore();
    t.mod.main();
    expect(t.listen).toHaveBeenCalledWith(13080, "0.0.0.0");
    expect(t.valheim.queryServer).toHaveBeenCalledTimes(1);
    expect(t.telegram.sendTelegramMessage).not.toHaveBeenCalled();
    expect(t.apiMetrics).not.toHaveBeenCalled();
  });

  test("sends a startup message when enabled", () => {
    const t = load({ startupMessage: true });
    t.restore();
    t.mod.main();
    expect(t.telegram.sendTelegramMessage).toHaveBeenCalledWith(
      expect.stringContaining("http://0.0.0.0:13080"),
    );
  });

  test("registers the metrics middleware when enabled", () => {
    const t = load({ metrics: true });
    t.restore();
    t.mod.main();
    expect(t.apiMetrics).toHaveBeenCalled();
    expect(t.use).toHaveBeenCalledWith(expect.any(Function));
  });
});

describe("graceful shutdown", () => {
  function handlers(t) {
    t.mod.main();
    return Object.fromEntries(onSpy.mock.calls.map(([sig, fn]) => [sig, fn]));
  }

  test("closes the server and exits 0 on SIGTERM", () => {
    const t = load();
    t.restore();
    const exitSpy = jest.spyOn(process, "exit").mockImplementation(() => {});
    jest.useFakeTimers();
    handlers(t).SIGTERM();
    expect(t.server.close).toHaveBeenCalled();
    expect(exitSpy).toHaveBeenCalledWith(0);
    jest.useRealTimers();
  });

  test("handles SIGINT the same way", () => {
    const t = load();
    t.restore();
    const exitSpy = jest.spyOn(process, "exit").mockImplementation(() => {});
    jest.useFakeTimers();
    handlers(t).SIGINT();
    expect(exitSpy).toHaveBeenCalledWith(0);
    jest.useRealTimers();
  });

  test("forces exit 1 when connections do not drain", () => {
    const t = load();
    t.restore();
    t.server.close.mockImplementation(() => {});
    const exitSpy = jest.spyOn(process, "exit").mockImplementation(() => {});
    jest.useFakeTimers();
    handlers(t).SIGTERM();
    expect(exitSpy).not.toHaveBeenCalled();
    jest.advanceTimersByTime(10000);
    expect(exitSpy).toHaveBeenCalledWith(1);
    jest.useRealTimers();
  });
});
