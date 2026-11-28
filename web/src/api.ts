import { config } from "./config";
export class ServiceError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export async function request<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${config.backendUrl}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers:
        body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new ServiceError(
      "NETWORK",
      "The service is unavailable. Your saved records are safe.",
    );
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new ServiceError(
      "NETWORK",
      "The service returned an unreadable reply.",
    );
  }
  if (!response.ok || data.ok === false)
    throw new ServiceError(data.code || "NETWORK", friendlyReason(data.code));
  return data as T;
}
export function friendlyReason(code: string) {
  const reasons: Record<string, string> = {
    OVERPAYMENT: "More than what is still owed.",
    FUTURE_TIME: "Check the date and time on this phone.",
    BAD_SIGNATURE: "This saved record could not be accepted.",
    WRONG_STATE: "This record cannot be changed in its current state.",
    NOT_FOUND: "Waiting for an earlier record.",
    DUPLICATE_ID: "This reference is already in use.",
    RELAYER_UNAVAILABLE: "The service is temporarily unavailable.",
    CHAIN_ERROR: "The service could not finish this request.",
    INVALID_REQUEST: "This request could not be accepted.",
    ZERO_VALUE: "The amount must be greater than zero.",
    AMOUNT_MISMATCH: "The amount does not match the saved record.",
    ACK_TYPE_NOT_ALLOWED: "Customer confirmation could not be accepted.",
  };
  return reasons[code] || "The service could not accept this request.";
}
export async function backendAvailable() {
  try {
    if (!navigator.onLine) return false;
    const data = await request<{
      ok: boolean;
      chainId: number;
      contractAddress: string;
      relayerFunded: boolean;
    }>("/health");
    return (
      data.ok &&
      data.chainId === 43113 &&
      data.contractAddress.toLowerCase() ===
        config.contractAddress?.toLowerCase() &&
      data.relayerFunded
    );
  } catch {
    return false;
  }
}
