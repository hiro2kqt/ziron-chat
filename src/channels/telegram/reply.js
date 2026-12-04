/**
 * Routing-aware reply helpers for the Telegram channel.
 * Call setReplyConfig(config) once at startup before bot polling begins.
 */

import { getForcedChatId } from '../../config/index.js';

let _config = null;

/** @param {Object} config - full ziron config from loadConfig() */
export function setReplyConfig(config) {
  _config = config;
}

/**
 * Reply to the user, honoring telegram.chatId when set.
 * @param {import('grammy').Context} ctx
 * @param {string} text
 * @param {Object} [options]
 */
export async function replyTo(ctx, text, options = {}) {
  const forced = getForcedChatId(_config);
  if (forced) {
    return ctx.api.sendMessage(forced, text, options);
  }
  return ctx.reply(text, options);
}

/**
 * Show typing indicator in the correct chat (originating or forced).
 * @param {import('grammy').Context} ctx
 */
export async function typingTo(ctx) {
  const forced = getForcedChatId(_config);
  if (forced) {
    return ctx.api.sendChatAction(forced, 'typing');
  }
  return ctx.replyWithChatAction('typing');
}

// Telegram rejects messages over 4096 chars ("message is too long");
// leave headroom for Markdown entities
const TELEGRAM_MAX = 4000;

/**
 * Split text into Telegram-sized parts, cutting at a paragraph break, then a
 * line break, then a space, and only mid-word as a last resort.
 * @param {string} text
 * @param {number} [max]
 * @returns {string[]}
 */
export function splitMessage(text, max = TELEGRAM_MAX) {
  const parts = [];
  let rest = text;
  while (rest.length > max) {
    const window = rest.slice(0, max);
    let cut = window.lastIndexOf('\n\n');
    if (cut < max * 0.5) cut = window.lastIndexOf('\n');
    if (cut < max * 0.5) cut = window.lastIndexOf(' ');
    if (cut <= 0) cut = max;
    parts.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).replace(/^\s+/, '');
  }
  if (rest) parts.push(rest);
  return parts;
}

// Answers too long to send, kept so "send in full" can still deliver them
const LONG_TTL_MS = 6 * 3600 * 1000;
const longAnswers = new Map(); // id -> { text, at }

/**
 * Store an over-long answer and build the "too long" notice with buttons:
 * shorten it (new LLM turn) or send it split into several messages.
 * @param {string} body
 * @returns {{text: string, reply_markup: Object}}
 */
export function tooLongNotice(body) {
  const now = Date.now();
  for (const [k, v] of longAnswers) if (now - v.at > LONG_TTL_MS) longAnswers.delete(k);
  const id = now.toString(36);
  longAnswers.set(id, { text: body, at: now });
  const parts = splitMessage(body).length;
  return {
    text: `⚠️ Câu trả lời quá dài (${body.length} ký tự, Telegram giới hạn 4096 ký tự/tin).\n`
      + 'Bạn có muốn mình gửi bản ngắn gọn lại không?',
    reply_markup: {
      inline_keyboard: [[
        { text: '✂️ Gửi ngắn lại', callback_data: `!long:short:${id}` },
        { text: `📄 Gửi đầy đủ (${parts} tin)`, callback_data: `!long:full:${id}` },
      ]],
    },
  };
}

/**
 * The stored over-long answer for a notice button (null once expired)
 * @param {string} id
 * @returns {string|null}
 */
export function takeLongAnswer(id) {
  return longAnswers.get(id)?.text ?? null;
}

/** Prompt for the shorten button (the long answer is in the session history) */
export const SHORTEN_PROMPT = 'Câu trả lời vừa rồi của bạn quá dài, Telegram không gửi được (giới hạn 4096 ký tự). '
  + 'Hãy gửi lại bản ngắn gọn hơn, giữ ý chính, tổng cộng dưới 3500 ký tự.';

/**
 * Run `work()` (returns the answer text) while keeping the chat alive:
 * typing indicator refreshed every 4.5s, and if the answer takes longer than
 * `delayMs` a visible placeholder message that is then edited into the answer
 * (falls back to a new message if the edit fails). Answers over Telegram's
 * limit are replaced by a notice asking whether to shorten them.
 * Empty answers just remove the placeholder.
 * @param {import('grammy').Context} ctx
 * @param {() => Promise<string>} work
 * @param {{delayMs?: number, text?: string, onError?: string}} [opts]
 */
export async function replyWithPlaceholder(ctx, work, opts = {}) {
  const { delayMs = 1500, text = '💭 thinking...', onError = '❌ Sorry, I encountered an error generating a response.' } = opts;

  await typingTo(ctx).catch(() => {});
  const typingTimer = setInterval(() => typingTo(ctx).catch(() => {}), 4500);
  let placeholderPromise = null;
  const placeholderTimer = setTimeout(() => {
    placeholderPromise = replyTo(ctx, text).catch(() => null);
  }, delayMs);

  const stop = () => {
    clearTimeout(placeholderTimer);
    clearInterval(typingTimer);
  };

  const send = async (part, extra = {}) => {
    try {
      await replyTo(ctx, part, { parse_mode: 'Markdown', ...extra });
    } catch {
      await replyTo(ctx, part, extra);
    }
  };

  const deliver = async (body) => {
    stop();
    // Over Telegram's limit: don't fail with "message is too long" and don't
    // flood the chat either; ask whether to shorten it (or send it in parts)
    if (body && body.length > TELEGRAM_MAX) {
      const { text: notice, reply_markup } = tooLongNotice(body);
      const placeholder = placeholderPromise ? await placeholderPromise : null;
      if (placeholder) {
        const { chat, message_id: id } = placeholder;
        try { await ctx.api.editMessageText(chat.id, id, notice, { reply_markup }); return; } catch { /* placeholder gone */ }
        await ctx.api.deleteMessage(chat.id, id).catch(() => {});
      }
      await send(notice, { reply_markup });
      return;
    }
    const placeholder = placeholderPromise ? await placeholderPromise : null;
    if (placeholder) {
      const { chat, message_id: id } = placeholder;
      if (!body) {
        await ctx.api.deleteMessage(chat.id, id).catch(() => {});
        return;
      }
      try { await ctx.api.editMessageText(chat.id, id, body, { parse_mode: 'Markdown' }); return; } catch { /* bad Markdown */ }
      try { await ctx.api.editMessageText(chat.id, id, body); return; } catch { /* placeholder gone */ }
      await ctx.api.deleteMessage(chat.id, id).catch(() => {});
    }
    if (body) await send(body);
  };

  try {
    const answer = await work();
    await deliver(answer && answer.trim() ? answer : '');
  } catch (err) {
    await deliver(onError).catch(() => {});
    throw err;
  } finally {
    stop();
  }
}
