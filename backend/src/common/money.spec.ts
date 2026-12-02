import { Types } from 'mongoose';
import { MAX_AMOUNT, toBigInt, toDecimal, toNumber } from './money.js';

describe('money', () => {
  it('convertit un entier en Decimal128 et inversement sans perte', () => {
    for (const amount of [0, 1, 30_000, 100_000, MAX_AMOUNT]) {
      expect(toNumber(toDecimal(amount))).toBe(amount);
    }
  });

  it('accepte les BigInt et les montants négatifs (débit)', () => {
    expect(toDecimal(-30_000n).toString()).toBe('-30000');
    expect(toBigInt(toDecimal(-30_000))).toBe(-30_000n);
  });

  it('refuse les montants non entiers ou non sûrs', () => {
    expect(() => toDecimal(10.5)).toThrow();
    expect(() => toDecimal(Number.MAX_SAFE_INTEGER + 1)).toThrow();
    expect(() => toBigInt(Types.Decimal128.fromString('10.5'))).toThrow();
  });

  it('gère la notation exponentielle de Decimal128', () => {
    expect(toBigInt(Types.Decimal128.fromString('1E+5'))).toBe(100_000n);
  });

  it('ne souffre pas des erreurs de virgule flottante', () => {
    // 0.1 + 0.2 !== 0.3 en flottant ; en entiers exacts, aucune dérive possible.
    let balance = toBigInt(toDecimal(100_000));
    for (let i = 0; i < 1000; i++) balance -= 100n;
    expect(balance).toBe(0n);
  });

  it('renvoie null pour une valeur absente', () => {
    expect(toNumber(null)).toBeNull();
  });
});
