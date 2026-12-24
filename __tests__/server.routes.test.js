// Route tests that need non-default config or a mocked git lookup.

const request = require("supertest");
const express = require("express");

function loadApp({ env = {}, git, telegram } = {}) {
  let router;
  const sent = telegram || { sendTelegramMessage: jest.fn() };
  jest.isolateModules(() => {
    Object.assign(process.env, env);
    jest.doMock("git-last-commit", () => ({
      getLastCommit: git || ((cb) => cb(new Error("no git"))),
    }));
    jest.doMock("../telegram.js", () => sent);
    router = require("../server");
  });
  const app = express();
  app.use(express.json());
  app.use("/", router);
  return { app, telegram: sent };
}

const KEYS = [
  "CORS_ENABLED",
  "CORS_ALLOW_ORIGIN",
  "WEBHOOK_ENABLED",
  "GIT_COMMIT",
  "GIT_COMMIT_SUBJECT",
];
let saved;
beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  KEYS.forEach((k) => delete process.env[k]);
});
afterEach(() => {
  KEYS.forEach((k) =>
    saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]),
  );
  jest.resetModules();
});

describe("CORS on /status", () => {
  test("sets CORS headers when enabled", async () => {
    const { app } = loadApp({
      env: { CORS_ENABLED: "true", CORS_ALLOW_ORIGIN: "https://example.org" },
    });
    const res = await request(app).get("/status");
    expect(res.headers["access-control-allow-origin"]).toBe(
      "https://example.org",
    );
    expect(res.headers["access-control-allow-methods"]).toBe("GET,HEAD,OPTIONS");
    expect(res.headers["access-control-allow-headers"]).toContain("Accept");
  });

  test("sets no CORS headers when disabled", async () => {
    const { app } = loadApp();
    const res = await request(app).get("/status");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("POST /webhook", () => {
  test("is not registered when disabled", async () => {
    const { app } = loadApp();
    const res = await request(app).post("/webhook").send({ a: 1 });
    expect(res.statusCode).toBe(404);
  });

  test("forwards the body to Telegram and returns 204 when enabled", async () => {
    const logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
    const { app, telegram } = loadApp({ env: { WEBHOOK_ENABLED: "true" } });
    const res = await request(app).post("/webhook").send({ event: "x" });
    logSpy.mockRestore();
    expect(res.statusCode).toBe(204);
    expect(telegram.sendTelegramMessage).toHaveBeenCalledWith(
      expect.stringContaining('"event": "x"'),
    );
  });
});

describe("GET /version without injected build info", () => {
  test("returns commit info from git with ISO timestamps", async () => {
    const { app } = loadApp({
      git: (cb) =>
        cb(null, {
          hash: "deadbeef",
          subject: "s",
          authoredOn: "1700000000",
          committedOn: "1700000100",
        }),
    });
    const res = await request(app).get("/version");
    expect(res.statusCode).toBe(200);
    expect(res.body.hash).toBe("deadbeef");
    expect(res.body.authoredOn).toBe("2023-11-14T22:13:20.000Z");
    expect(res.body.committedOn).toBe("2023-11-14T22:15:00.000Z");
  });

  test("returns 500 when git info is unavailable", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const { app } = loadApp();
    const res = await request(app).get("/version");
    errSpy.mockRestore();
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: "commit info unavailable" });
  });
});

describe("GET /version with partial build info", () => {
  test("defaults missing fields to empty strings", async () => {
    const { app } = loadApp({ env: { GIT_COMMIT: "abc" } });
    const res = await request(app).get("/version");
    expect(res.body).toEqual({
      hash: "abc",
      subject: "",
      authoredOn: "",
      committedOn: "",
    });
  });
});
