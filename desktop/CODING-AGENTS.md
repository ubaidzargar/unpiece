# Unpiece for coding agents (OpenCode, Claude Code, Aider…)

Coding agents run in the terminal and send your messages **and the files they read** (like `.env` secrets) to an AI company. Unpiece Proxy sits in between, on your own computer:

```
OpenCode  →  Unpiece Proxy (127.0.0.1:8787)  →  AI company
             hides Aadhaar, PAN, API keys,       gets labels only
             passwords, card numbers…
             puts real values back in replies
             and in file edits the agent makes
```

Nothing goes to Unpiece. Values stay in memory and are forgotten when the proxy stops.

## 1. Start the proxy

Double-click `Start Unpiece Proxy.command` (or run `python3 unpiece_proxy.py`). Keep the window open. It prints a line each time it hides something, never the values.

## 2. Point OpenCode at it

Check your version with `opencode --version`, then put **one** of these in `~/.config/opencode/opencode.json` (or `opencode.json` in your project). Keep only the provider you use.

**Newer OpenCode (config uses `providers` and `settings`):**

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "providers": {
    "anthropic": { "settings": { "baseURL": "http://127.0.0.1:8787/anthropic/v1" } },
    "openai":    { "settings": { "baseURL": "http://127.0.0.1:8787/openai/v1" } }
  }
}
```

**Older OpenCode (config uses `provider` and `options`):**

```json
{
  "$schema": "https://opencode.ai/config.json",
  "provider": {
    "anthropic": { "options": { "baseURL": "http://127.0.0.1:8787/anthropic/v1" } },
    "openai":    { "options": { "baseURL": "http://127.0.0.1:8787/openai/v1" } }
  }
}
```

Other routes: `/openrouter/v1`, `/deepseek/v1`, `/zen/v1` (OpenCode Zen; not yet verified).

Restart OpenCode after editing.

**Note:** use an **API key** login. Signing in with a ChatGPT subscription may talk to a different address that the proxy doesn't cover yet.

## 3. Test

In OpenCode type: `My Aadhaar is 7341 8259 0643, what is it for?`

- The proxy window prints: `Unpiece: hid 1 × Aadhaar number before sending to anthropic`
- Ask: `Repeat the number exactly`. OpenCode shows the real number (put back locally), but the AI only ever saw `[AADHAAR_1]`.

## Other tools

- **Claude Code:** `export ANTHROPIC_BASE_URL=http://127.0.0.1:8787/anthropic`
- **Aider:** `aider --openai-api-base http://127.0.0.1:8787/openai/v1`
- **Anything OpenAI-compatible:** base URL `http://127.0.0.1:8787/openai/v1`

## Limits (v0.2)

- If the proxy is not running, your tool will fail to connect rather than silently skip protection. That is on purpose.
- Pictures and PDFs sent to the AI are not checked yet.
- Streaming replies from Gemini's own API are passed through without restoring labels.
