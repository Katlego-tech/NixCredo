const maxUint64 = (1n << 64n) - 1n;
export function parseRand(input: string): bigint {
  const value = input.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(value))
    throw new Error("Enter a rand amount with up to two decimal places.");
  const [whole, fraction = ""] = value.split(".");
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (cents <= 0n) throw new Error("Enter an amount greater than R0.00.");
  if (cents > maxUint64) throw new Error("This amount is too large.");
  return cents;
}
export function formatRand(cents: bigint | string): string {
  const n = BigInt(cents);
  const a = n < 0n ? -n : n;
  return `${n < 0n ? "-" : ""}R${a / 100n}.${String(a % 100n).padStart(2, "0")}`;
}
export function randomId(): `0x${string}` {
  return `0x${Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) => n.toString(16).padStart(2, "0")).join("")}`;
}
