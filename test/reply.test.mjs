import { test } from 'node:test';
import assert from 'node:assert/strict';
const { splitMessage } = await import('../src/channels/telegram/reply.js');

test('long replies are split under the Telegram limit at paragraph breaks', () => {
  const para = 'x'.repeat(1500);
  const text = Array.from({ length: 7 }, (_, i) => `Day ${i + 1}\n${para}`).join('\n\n');
  const parts = splitMessage(text);
  assert.ok(parts.length > 1);
  for (const p of parts) assert.ok(p.length <= 4000);
  assert.ok(parts.every(p => p.startsWith('Day ')));
  assert.equal(parts.join('').replace(/\s/g, ''), text.replace(/\s/g, ''));
});

test('short replies and unbroken text', () => {
  assert.deepEqual(splitMessage('hi'), ['hi']);
  const parts = splitMessage('a'.repeat(9000));
  assert.deepEqual(parts.map(p => p.length), [4000, 4000, 1000]);
});

test('too-long notice offers shorten / full buttons and keeps the full text', async () => {
  const { tooLongNotice, takeLongAnswer } = await import('../src/channels/telegram/reply.js');
  const body = 'y'.repeat(9000);
  const { text, reply_markup } = tooLongNotice(body);
  assert.match(text, /9000 ký tự/);
  const [short, full] = reply_markup.inline_keyboard[0];
  assert.match(short.callback_data, /^!long:short:/);
  assert.match(full.text, /3 tin/);
  assert.equal(takeLongAnswer(full.callback_data.split(':')[2]), body);
  assert.ok(Buffer.byteLength(full.callback_data) <= 64);
});
