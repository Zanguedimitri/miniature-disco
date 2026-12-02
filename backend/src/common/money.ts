import { Types } from 'mongoose';

/**
 * Montants financiers.
 *
 * Le franc CFA (XOF) n'a pas de subdivision (exposant ISO 4217 = 0) : un montant est donc
 * toujours un ENTIER. Côté API il est manipulé comme un entier « sûr » (Number.isSafeInteger),
 * côté base il est stocké en Decimal128 (type décimal exact de MongoDB), et les calculs
 * applicatifs éventuels passent par BigInt. Aucune arithmétique en virgule flottante.
 */
export const CURRENCY = 'XOF';

/** Montant maximal accepté (10^12 FCFA) : très en dessous de Number.MAX_SAFE_INTEGER. */
export const MAX_AMOUNT = 1_000_000_000_000;

export type Decimal = Types.Decimal128;

export function toDecimal(amount: number | bigint): Decimal {
  if (typeof amount === 'number' && !Number.isSafeInteger(amount)) {
    throw new Error(`Montant invalide : ${amount}`);
  }
  return Types.Decimal128.fromString(amount.toString());
}

export function toBigInt(value: Decimal): bigint {
  const str = value.toString();
  if (!/^-?\d+(\.0*)?$/.test(str) && !/^-?\d+E\+?\d+$/i.test(str)) {
    throw new Error(`Montant non entier en base : ${str}`);
  }
  // Decimal128 peut s'afficher en notation exponentielle (ex. "1E+5") : on normalise.
  if (/E/i.test(str)) {
    const [mantissa, exp] = str.toUpperCase().split('E');
    return BigInt(mantissa) * 10n ** BigInt(exp.replace('+', ''));
  }
  return BigInt(str.split('.')[0]);
}

/** Conversion pour la sérialisation JSON (les montants restent bornés par MAX_AMOUNT). */
export function toNumber(value: Decimal | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const big = toBigInt(value);
  const num = Number(big);
  if (!Number.isSafeInteger(num)) {
    throw new Error(`Montant hors bornes : ${big}`);
  }
  return num;
}
