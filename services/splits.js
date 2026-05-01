// Splits con corrección de centavos.
// Recibe `errors` por inyección desde el contexto del Plugin API.

export function makeComputeSplits(errors) {
  return function computeSplits({ amount, splitType, splitValue, paidBy, memberIds }) {
    const total = round2(amount);
    if (total <= 0) throw errors.badRequest('amount_must_be_positive');

    const others = memberIds.filter((id) => id !== paidBy);
    const all = memberIds;

    switch (splitType) {
      case '50_50': {
        if (memberIds.length !== 2) throw errors.badRequest('50_50_requires_two_members');
        const half = round2(total / 2);
        return [
          { userId: paidBy, amount: half },
          { userId: others[0], amount: round2(total - half) },
        ];
      }
      case 'equal': {
        const n = all.length;
        const base = Math.floor((total * 100) / n) / 100;
        const splits = all.map((id) => ({ userId: id, amount: base }));
        const used = round2(base * n);
        const diff = round2(total - used);
        splits[0].amount = round2(splits[0].amount + diff);
        return splits;
      }
      case 'percentage': {
        const obj = parseValue(splitValue);
        const sum = Object.values(obj).reduce((s, v) => s + Number(v), 0);
        if (Math.abs(sum - 100) > 0.01) throw errors.badRequest('percentages_must_sum_100');
        const splits = Object.entries(obj).map(([uid, pct]) => ({
          userId: Number(uid),
          amount: round2((total * Number(pct)) / 100),
        }));
        const used = splits.reduce((s, x) => s + x.amount, 0);
        const diff = round2(total - used);
        if (splits.length) splits[0].amount = round2(splits[0].amount + diff);
        return splits;
      }
      case 'custom': {
        const obj = parseValue(splitValue);
        const splits = Object.entries(obj).map(([uid, v]) => ({
          userId: Number(uid),
          amount: round2(Number(v)),
        }));
        const sum = splits.reduce((s, x) => s + x.amount, 0);
        if (Math.abs(sum - total) > 0.01) throw errors.badRequest('custom_amounts_mismatch');
        return splits;
      }
      default:
        throw errors.badRequest('unknown_split_type');
    }
  };
}

function parseValue(v) {
  if (!v) return {};
  if (typeof v === 'string') return JSON.parse(v);
  return v;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}
