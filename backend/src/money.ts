/** Rand with two decimals from integer cents, integer maths only: 50000n → "R500.00". */
export function formatRand(cents: bigint): string {
  if (cents < 0n) throw new Error("formatRand: negative amount");
  return `R${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")}`;
}
