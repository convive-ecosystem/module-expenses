import { describe, it, expect } from 'vitest';
import { makeComputeSplits } from './splits.js';

const errors = { badRequest: (m) => Object.assign(new Error(m), { isBadRequest: true }) };
const computeSplits = makeComputeSplits(errors);

describe('computeSplits', () => {
  it('50/50 con dos miembros', () => {
    const r = computeSplits({
      amount: 10,
      splitType: '50_50',
      paidBy: 1,
      memberIds: [1, 2],
    });
    expect(r).toHaveLength(2);
    expect(r.reduce((s, x) => s + x.amount, 0)).toBeCloseTo(10);
  });

  it('equal con 3 miembros y centavo extra', () => {
    const r = computeSplits({
      amount: 10,
      splitType: 'equal',
      paidBy: 1,
      memberIds: [1, 2, 3],
    });
    const sum = r.reduce((s, x) => s + x.amount, 0);
    expect(sum).toBeCloseTo(10);
  });

  it('percentage suma 100', () => {
    const r = computeSplits({
      amount: 100,
      splitType: 'percentage',
      splitValue: { 1: 70, 2: 30 },
      paidBy: 1,
      memberIds: [1, 2],
    });
    expect(r.find((x) => x.userId === 1).amount).toBeCloseTo(70);
    expect(r.find((x) => x.userId === 2).amount).toBeCloseTo(30);
  });

  it('custom valida total', () => {
    expect(() =>
      computeSplits({
        amount: 100,
        splitType: 'custom',
        splitValue: { 1: 60, 2: 30 },
        paidBy: 1,
        memberIds: [1, 2],
      }),
    ).toThrow();
  });
});
