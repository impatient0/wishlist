import { ValidationError } from './errors.js';

// ADR 0003: ISO 4217 uppercase 3-letter currency codes and uniform x100 integer minor units.
export const ISO_CURRENCY_PATTERN = /^[A-Z]{3}$/;
export const MINOR_UNIT_FACTOR = 100;

export function toMinorUnits(amount: number, fieldName: string): number {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
    throw new ValidationError(`${fieldName} must be a finite non-negative number`);
  }
  const minor = Math.round(amount * MINOR_UNIT_FACTOR);
  if (!Number.isSafeInteger(minor) || minor < 0) {
    throw new ValidationError(`${fieldName} is out of supported range`);
  }
  return minor;
}

export function fromMinorUnits(amountMinor: number): number {
  return amountMinor / MINOR_UNIT_FACTOR;
}
