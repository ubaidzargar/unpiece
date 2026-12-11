/*
 * Site adapters: plain data, one entry per AI chat site.
 * Unpiece works generically (any textarea or contenteditable box, Enter key,
 * any button labelled "Send"), so these are only hints that make it more
 * reliable. If a site changes its layout, update its entry here.
 *
 *   match   — hostname (or suffix) the entry applies to
 *   input   — CSS selector for the message box
 *   send    — CSS selector for the send button
 *   replies — CSS selector for the area where AI replies appear
 *   userMsg — optional: the user's own sent messages (labels stay visible there)
 *
 * Selectors marked "unverified" are best guesses and need checking on the live
 * site. Pull requests welcome.
 * SPDX-License-Identifier: Apache-2.0
 */
globalThis.UNPIECE_ADAPTERS = [
  { name: 'ChatGPT', match: 'chatgpt.com',
    input: '#prompt-textarea, div[contenteditable="true"]',
    send: 'button[data-testid="send-button"], button[aria-label*="Send" i]',
    replies: 'main', userMsg: '[data-message-author-role="user"]',
    status: 'verified 2026-12-06: catch, protect, restore' },
  { name: 'ChatGPT (old domain)', match: 'chat.openai.com',
    input: '#prompt-textarea, div[contenteditable="true"]',
    send: 'button[data-testid="send-button"], button[aria-label*="Send" i]',
    replies: 'main', userMsg: '[data-message-author-role="user"]', status: 'unverified' },
  { name: 'Claude', match: 'claude.ai',
    input: 'div[contenteditable="true"]',
    send: 'button[aria-label*="Send" i]',
    replies: 'main, body', status: 'unverified' },
  { name: 'Gemini', match: 'gemini.google.com',
    input: 'rich-textarea div[contenteditable="true"], div[contenteditable="true"]',
    send: 'button[aria-label*="Send" i]',
    replies: 'main, body', status: 'unverified' },
  { name: 'DeepSeek', match: 'chat.deepseek.com',
    input: 'textarea',
    send: 'div[role="button"][aria-disabled], button[aria-label*="Send" i]',
    replies: 'body', status: 'unverified' },
  { name: 'Copilot', match: 'copilot.microsoft.com',
    input: 'textarea',
    send: 'button[aria-label*="Submit" i], button[aria-label*="Send" i]',
    replies: 'body', status: 'unverified' },
  { name: 'Perplexity', match: 'perplexity.ai',
    input: 'textarea, div[contenteditable="true"]',
    send: 'button[aria-label*="Submit" i], button[aria-label*="Send" i]',
    replies: 'main, body', status: 'unverified' },
  { name: 'Mistral Le Chat', match: 'chat.mistral.ai',
    input: 'textarea, div[contenteditable="true"]',
    send: 'button[type="submit"], button[aria-label*="Send" i]',
    replies: 'body', status: 'unverified' },
  { name: 'Grok', match: 'grok.com',
    input: 'textarea, div[contenteditable="true"]',
    send: 'button[type="submit"], button[aria-label*="Send" i], button[aria-label*="Submit" i]',
    replies: 'body', status: 'unverified' }
];
