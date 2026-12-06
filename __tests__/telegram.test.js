jest.mock("axios");
const axios = require("axios");

process.env.TELEGRAM_ENABLED = "true";
process.env.TELEGRAM_CHAT_ID = "12345";
process.env.TELEGRAM_BOT = "botFAKE:FAKE";

const telegram = require("../telegram");

describe("Telegram Module", () => {
  test("sendTelegramMessage should be defined", () => {
    expect(telegram.sendTelegramMessage).toBeDefined();
  });

  test("sendTelegramMessage should call axios.post when enabled", async () => {
    axios.post.mockResolvedValue({ status: 200 });
    telegram.sendTelegramMessage("Test message");
    await new Promise((resolve) => setImmediate(resolve));
    expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining(process.env.TELEGRAM_BOT),
      {
        chat_id: process.env.TELEGRAM_CHAT_ID,
        text: "Test message",
        disable_notification: true,
      }
    );
  });
});

describe("Telegram Module error handling and disabled state", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("logs the error when the request fails", async () => {
    jest.spyOn(console, "log").mockImplementation(() => {});
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const failure = new Error("network down");
    axios.post.mockRejectedValue(failure);
    telegram.sendTelegramMessage("will fail");
    await new Promise((resolve) => setImmediate(resolve));
    expect(errSpy).toHaveBeenCalledWith(failure);
  });

  test("does not call axios when disabled", () => {
    jest.resetModules();
    process.env.TELEGRAM_ENABLED = "false";
    const axiosFresh = require("axios");
    axiosFresh.post.mockClear();
    const disabled = require("../telegram");
    disabled.sendTelegramMessage("ignored");
    expect(axiosFresh.post).not.toHaveBeenCalled();
    process.env.TELEGRAM_ENABLED = "true";
  });
});
