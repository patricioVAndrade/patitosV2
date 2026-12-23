// El código de las gift cards lo inventa la base: «GC» + 8 letras o números, sin 0, 1, I ni O.

/** «gc-7k3m-9qxt» o lo que manda el lector → «GC7K3M9QXT»; null si no tiene forma de gift card. */
export function codigoGift(crudo: string): string | null {
  const c = crudo.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^GC[2-9A-HJ-NP-Z]{8}$/.test(c) ? c : null;
}

/** «GC7K3M9QXT» → «GC-7K3M-9QXT», como va impreso. */
export const giftLinda = (c: string) => `${c.slice(0, 2)}-${c.slice(2, 6)}-${c.slice(6)}`;

/** "2027-02-20" → "20/02/2027" */
export const fechaVence = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
