import { setPushSender } from "@/server/push/web-push";
import { setTelegramTransport } from "@/server/telegram/client";

export type TelegramCall = { method: string; body: Record<string, unknown> };

// Records Telegram API calls and answers them; `fail` makes the next calls
// for a method fail with the given error code.
export function fakeTelegram() {
  const calls: TelegramCall[] = [];
  const failures = new Map<string, { code: number; description: string }>();
  let messageId = 100;
  setTelegramTransport(async (input, init) => {
    const method = String(input).split("/").at(-1) ?? "";
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    calls.push({ method, body });
    const failure = failures.get(method);
    if (failure) {
      return Response.json({
        ok: false,
        error_code: failure.code,
        description: failure.description,
      });
    }
    const result = method === "sendMessage" ? { message_id: (messageId += 1) } : true;
    return Response.json({ ok: true, result });
  });
  return {
    calls,
    sent: () => calls.filter((call) => call.method === "sendMessage"),
    texts: () => calls.filter((c) => c.method === "sendMessage").map((c) => String(c.body.text)),
    answers: () =>
      calls.filter((c) => c.method === "answerCallbackQuery").map((c) => String(c.body.text ?? "")),
    fail: (method: string, code: number, description = "error") =>
      failures.set(method, { code, description }),
    heal: (method: string) => failures.delete(method),
    reset: () => {
      calls.length = 0;
      failures.clear();
    },
  };
}

export function fakePush() {
  const sent: string[] = [];
  let status: number | null = null;
  setPushSender(async (subscription) => {
    if (status) throw Object.assign(new Error("push failed"), { statusCode: status });
    sent.push(subscription.endpoint);
    return { statusCode: 201, body: "", headers: {} };
  });
  return {
    sent,
    failWith: (code: number | null) => {
      status = code;
    },
  };
}

// Default for every test file: no real network.
export function blockChannels() {
  setTelegramTransport(async () => {
    throw new Error("Telegram network is disabled in tests");
  });
  setPushSender(async () => {
    throw new Error("Push network is disabled in tests");
  });
}
