import { test } from 'node:test';
import assert from 'node:assert/strict';
const { calculateSpecificDates } = await import('../src/tools/scheduler.js');

const iso = (n) => { const t = new Date(Date.now() + 3600000); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const calc = (dates) => calculateSpecificDates({ dates, timezone: 'GMT+1' }).dates;

test('relative forms the model actually used (each failed before)', () => {
  for (const e of [['today', 'in 0 days'], ['in 3 days', '3 days from now', '3 ngày nữa', 'sau 3 ngày']]) {
    assert.equal(new Set(e.map(x => calc([x])[0])).size, 1, e.join(' / '));
  }
  assert.deepEqual(calc(['today', 'in 3 days', 'in 6 days', 'in 9 days']), [iso(0), iso(3), iso(6), iso(9)]);
  assert.deepEqual(calc(['tomorrow']), [iso(1)]);
  assert.deepEqual(calc(['in 2 weeks']), [iso(14)]);
});

test('absolute forms', () => {
  assert.deepEqual(calc(['2027-01-05']), ['2027-01-05']);
  assert.deepEqual(calc(['5/1/2027']), ['2027-01-05']);
  assert.deepEqual(calc(['January 5, 2027', '5 Jan 2027', 'ngày 5 tháng 1 năm 2027']), ['2027-01-05']);
  const md = calc(['December 31'])[0];
  assert.match(md, /-12-31$/);
  assert.equal(calc(['31/12'])[0], md);
});

test('unsupported expression gives one error listing accepted forms', () => {
  assert.throws(() => calc(['next fortnight']), /Unsupported date expression\(s\): "next fortnight".*Accepted:.*Today is/);
});
