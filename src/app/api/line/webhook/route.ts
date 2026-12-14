import { verifyLineSignature } from "@/server/domain/line";
import { lineEnabled } from "@/server/line";
import { handleLineEvents } from "@/server/services/line";

// LINE calls this for messages, follows and blocks (docs/deploy.md, "LINE"). Public address: the
// signature over the raw body is the only proof a request comes from LINE, so it is checked first.
const MAX_BYTES = 1_000_000;

/** The body as text, or null once it passes the limit. Counted while reading: Content-Length can be missing or false. */
async function readLimited(req: Request): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString("utf8");
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
}

export async function POST(req: Request) {
  if (!lineEnabled()) return new Response("Not found", { status: 404 });
  const signature = req.headers.get("x-line-signature");
  if (!signature) return new Response("Bad signature", { status: 401 }); // without reading the body
  const raw = await readLimited(req);
  if (raw === null) return new Response("Too large", { status: 413 });
  if (!verifyLineSignature(raw, signature, process.env.LINE_CHANNEL_SECRET ?? "")) {
    return new Response("Bad signature", { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  // 500 only when our side failed (e.g. the database is restarting): LINE then delivers the events again
  if (!(await handleLineEvents(payload))) return new Response("Try again", { status: 500 });
  return new Response("OK"); // LINE expects 200, also for its "Verify" call without events
}
