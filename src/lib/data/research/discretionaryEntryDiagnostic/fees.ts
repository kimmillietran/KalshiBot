import { computeDistressedTakerFeeCents } from "../distressedContractRecovery/fees";

/** Taker entry fee in cents (ceil-to-cent STANDARD). Settlement exit fee = 0. */
export function entryTakerFeeCents(input: {
  quantity: number;
  priceCents: number;
}): number {
  return computeDistressedTakerFeeCents(input);
}

/** Round-trip modeled fee dollars for 1-contract P3 when observed fees unavailable. */
export function modeledRoundTripFeeDollars(input: {
  entryCents: number;
  exitCents: number;
  quantity?: number;
}): number {
  const qty = input.quantity ?? 1;
  const entry = entryTakerFeeCents({
    quantity: qty,
    priceCents: input.entryCents,
  });
  const exit = entryTakerFeeCents({
    quantity: qty,
    priceCents: input.exitCents,
  });
  return (entry + exit) / 100;
}
