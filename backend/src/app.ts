// HTTP routes (interface §4 and §5). JSON in and out, CORS open for the demo.
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import type { Abi } from "viem";
import { makeChain } from "./chain.js";
import type { Config } from "./config.js";
import { isRpcUnavailable } from "./errors.js";
import { Gateway, GatewayError } from "./gateway.js";
import { Relayer } from "./relay.js";
import type { Hex } from "./types.js";

export interface BackendOptions {
  config: Config;
  abi: Abi;
  relayerKey: Hex;
  gatewayKey: Hex;
  dataDir: string;
}

export interface Backend {
  app: Hono;
  relayer: Relayer;
  gateway: Gateway;
}

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return undefined;
  }
}

export function createBackend(opts: BackendOptions): Backend {
  if (opts.relayerKey.toLowerCase() === opts.gatewayKey.toLowerCase()) {
    throw new Error("The relayer key and the gateway key must be different keys.");
  }
  const chain = makeChain(opts.config, opts.abi);
  const relayer = new Relayer(chain, opts.relayerKey);
  const gateway = new Gateway(chain, opts.gatewayKey, relayer, opts.dataDir);
  const app = new Hono();

  app.use("*", cors());

  app.onError((err, c) => {
    if (err instanceof GatewayError) {
      return c.json({ ok: false, code: err.code, message: err.message }, err.httpStatus as 400);
    }
    if (isRpcUnavailable(err)) {
      return c.json({ ok: false, code: "RELAYER_UNAVAILABLE", message: "The network cannot be reached right now. Try again later." }, 503);
    }
    console.error("unexpected error:", err instanceof Error ? err.message : err);
    return c.json({ ok: false, code: "CHAIN_ERROR", message: "Something went wrong. Try again." }, 502);
  });

  app.get("/health", async (c) =>
    c.json({
      ok: true,
      chainId: opts.config.chainId,
      contractAddress: opts.config.contractAddress,
      relayerFunded: await relayer.isFunded(),
    }),
  );

  app.post("/relay", async (c) => {
    const body = await readJson(c);
    if (body === undefined) {
      return c.json({ ok: false, code: "INVALID_REQUEST", message: "Body must be JSON." }, 400);
    }
    const result = await relayer.relay(body);
    return c.json(result.body, result.httpStatus as 200);
  });

  const gatewayBody = async (c: Context): Promise<unknown> => {
    const body = await readJson(c);
    if (body === undefined) throw new GatewayError(400, "INVALID_REQUEST", "Body must be JSON.");
    return body;
  };

  app.get("/gateway/phones", (c) => c.json(gateway.phones()));
  app.post("/gateway/customers", async (c) => c.json(await gateway.addCustomer(await gatewayBody(c))));
  app.post("/gateway/iou-requests", async (c) => c.json(await gateway.iouRequest(await gatewayBody(c))));
  app.post("/gateway/repayment-requests", async (c) => c.json(await gateway.repaymentRequest(await gatewayBody(c))));
  app.get("/gateway/requests", (c) => c.json(gateway.request(c.req.query("id") ?? "")));
  app.get("/gateway/inbox/:phoneId", (c) => c.json(gateway.inbox(c.req.param("phoneId"))));
  app.post("/gateway/sms/inbound", async (c) => c.json(await gateway.inbound(await gatewayBody(c))));

  app.notFound((c) => c.json({ ok: false, code: "NOT_FOUND", message: "No such route." }, 404));

  return { app, relayer, gateway };
}
