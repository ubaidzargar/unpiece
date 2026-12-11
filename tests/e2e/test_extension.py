"""
End-to-end test: loads the real extension into Chrome and drives a mock chat
page served at https://chatgpt.com/ (intercepted locally, no network).
Run:  python3 tests/e2e/test_extension.py   (needs playwright + Chrome)
"""
import os, sys, tempfile, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
EXT = os.path.join(ROOT, 'dist', 'chrome')
MOCK = open(os.path.join(ROOT, 'tests', 'e2e', 'mock-chat.html'), encoding='utf-8').read()
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
SHOTS = os.environ.get('SHOTS')
results = []

def check(name, cond, detail=''):
    results.append((name, bool(cond)))
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{detail}]' if detail and not cond else ''))

def panel_text(page):
    return page.evaluate("() => { const h = document.getElementById('unpiece-root'); return h && h.shadowRoot ? h.shadowRoot.getElementById('slot').innerText : ''; }")

def click_panel(page, action):
    page.evaluate("a => document.getElementById('unpiece-root').shadowRoot.querySelector('[data-a=\"'+a+'\"]').click()", action)

def type_and_enter(page, text):
    page.click('#prompt-textarea')
    page.keyboard.type(text)
    page.keyboard.press('Enter')
    time.sleep(0.4)

with sync_playwright() as p:
    user_dir = tempfile.mkdtemp()
    ctx = p.chromium.launch_persistent_context(user_dir, executable_path=CHROME, headless=False,
        args=['--headless=new', f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', '--no-sandbox'],
        viewport={'width': 1100, 'height': 800})
    ctx.route('https://chatgpt.com/**', lambda route: route.fulfill(status=200, content_type='text/html', body=MOCK))
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=10000)
    ext_id = sw.url.split('/')[2]
    page = ctx.new_page()
    page.goto('https://chatgpt.com/')
    page.wait_for_selector('#prompt-textarea')
    time.sleep(0.5)

    # 1. Aadhaar is held, not sent
    type_and_enter(page, 'My Aadhaar is 7341 8259 0643, help me fill the PM Kisan form')
    sent = page.evaluate('window.sent')
    txt = panel_text(page)
    check('Aadhaar message held before sending', sent == [], sent)
    check('Panel names the Aadhaar number', 'Aadhaar number' in txt, txt[:200])
    check('Panel masks the value', '0643' in txt and '7341 8259 0643' not in txt, txt[:300])
    if SHOTS: page.screenshot(path=os.path.join(SHOTS, '1-panel.png'))

    # 2. Protect & send: AI receives a label; reply shows the real value on screen
    click_panel(page, 'protect')
    time.sleep(1.5)
    sent = page.evaluate('window.sent')
    check('Protected text was sent', len(sent) == 1 and '[AADHAAR_1]' in sent[0] and '7341' not in sent[0], sent)
    ai = page.inner_text('.ai')
    check('Reply shows the real number on screen', '7341 8259 0643' in ai, ai)
    mine = page.inner_text('.user')
    check("User's own sent message keeps the label", '[AADHAAR_1]' in mine and '7341' not in mine, mine)
    if SHOTS: page.screenshot(path=os.path.join(SHOTS, '2-restored.png'))

    # 3. A number that fails the checksum is not flagged
    type_and_enter(page, 'Order no. 7341 8259 0642 has shipped')
    sent = page.evaluate('window.sent')
    check('Checksum-failing number sends without a warning', len(sent) == 2 and sent[1].startswith('Order no.'), sent)

    # 4. Mosaic Guard: harmless details accumulate, the completing one is held
    for t in ['I work at City Bank, please improve my CV summary', 'I live in Pune, suggest weekend plans', 'I was born in March, what is my zodiac sign']:
        type_and_enter(page, t); time.sleep(0.6)
    sent = page.evaluate('window.sent')
    check('Harmless details are sent normally', len(sent) == 5, sent)
    type_and_enter(page, "My daughter studies at St. Mary's School, help with her homework")
    txt = panel_text(page)
    check('Completing detail is held by Mosaic Guard', 'Mosaic Guard' in txt and len(page.evaluate('window.sent')) == 5, txt[:300])
    if SHOTS: page.screenshot(path=os.path.join(SHOTS, '3-mosaic.png'))
    click_panel(page, 'protect')
    time.sleep(1.2)
    sent = page.evaluate('window.sent')
    check('Vaguer wording was sent', len(sent) == 6 and 'a local school' in sent[5] and "Mary" not in sent[5], sent[-1:])

    # 5. Send button click is also intercepted; Don't send keeps the text
    page.click('#prompt-textarea'); page.keyboard.type('my card is 4111 1111 1111 1111')
    page.click('#send'); time.sleep(0.4)
    check('Send button click is held', len(page.evaluate('window.sent')) == 6 and 'Payment card' in panel_text(page))
    click_panel(page, 'block'); time.sleep(0.3)
    check("Don't send keeps text in the box", '4111' in page.inner_text('#prompt-textarea'))

    # 6. Send anyway needs a second click for critical data
    page.click('#prompt-textarea'); page.keyboard.press('Enter'); time.sleep(0.4)
    click_panel(page, 'anyway'); time.sleep(0.3)
    check('First "Send anyway" click only asks to confirm', len(page.evaluate('window.sent')) == 6)
    click_panel(page, 'anyway'); time.sleep(0.8)
    sent = page.evaluate('window.sent')
    check('Second click sends the real value', len(sent) == 7 and '4111 1111 1111 1111' in sent[6], sent[-1:])

    # 7. Vault: values survive a reload, never-keep values are refused, passphrase lock works
    ext = ctx.new_page(); ext.goto(f'chrome-extension://{ext_id}/popup.html'); time.sleep(0.5)
    msg = lambda m: ext.evaluate("m => new Promise(r => chrome.runtime.sendMessage(m, r))", m)
    page.click('#prompt-textarea'); page.keyboard.type('my cvv is 245'); page.keyboard.press('Enter'); time.sleep(0.4)
    click_panel(page, 'protect'); time.sleep(1.0)
    stored = msg({'type': 'getValues', 'site': 'chatgpt.com'})
    keys = sorted((stored or {}).get('map', {}).keys())
    check('Vault keeps the Aadhaar label', '[AADHAAR_1]' in keys, keys)
    check('Vault refuses CVV (never kept)', not any('CVV' in k for k in keys), keys)
    def reload_and_inject():
        page.goto('https://chatgpt.com/'); page.wait_for_selector('#prompt-textarea'); time.sleep(0.8)
        page.evaluate("""() => { const d = document.createElement('div'); d.className = 'injected'; d.textContent = 'Saved: [AADHAAR_1] for the form'; document.querySelector('main').appendChild(d); }""")
        time.sleep(0.9)
        return page.inner_text('.injected')
    txt = reload_and_inject()
    check('After reload, an old reply still shows the real value', '7341 8259 0643' in txt, txt)
    r = msg({'type': 'setPass', 'pass': 'correct horse 123'}); check('Passphrase can be added', r and r.get('ok'), r)
    msg({'type': 'lock'})
    s_ = msg({'type': 'valuesSummary'}); check('Lock now locks the vault', s_ and s_.get('locked') is True, s_)
    txt = reload_and_inject()
    check('While locked, labels stay labels', '[AADHAAR_1]' in txt and '7341' not in txt, txt)
    r = msg({'type': 'unlock', 'pass': 'wrong one'}); check('Wrong passphrase is refused', r and not r.get('ok'), r)
    r = msg({'type': 'unlock', 'pass': 'correct horse 123'}); check('Right passphrase unlocks', r and r.get('ok'), r)
    txt = reload_and_inject()
    check('After unlock, real value shows again', '7341 8259 0643' in txt, txt)
    raw = ext.evaluate("() => new Promise(r => chrome.storage.local.get(null, r))")
    check('Stored values are encrypted on disk', '7341' not in str(raw) and 'AADHAAR' not in str(raw), str(raw)[:200])
    msg({'type': 'forgetValues'})
    stored = msg({'type': 'getValues', 'site': 'chatgpt.com'})
    check('Forget all values empties the vault', not (stored or {}).get('map'), stored)
    ext.close()

    # 8. Popup shows the footprint; storage is encrypted
    pop = ctx.new_page()
    pop.goto(f'chrome-extension://{ext_id}/popup.html'); time.sleep(0.8)
    check('site-access button hidden when sites are allowed', pop.evaluate("document.getElementById('access').hidden") is True)
    ptxt = pop.inner_text('body')
    check('Popup lists chatgpt.com footprint', 'chatgpt.com' in ptxt and 'Employer' in ptxt and "Child's school" not in ptxt, ptxt[:400])
    raw = pop.evaluate("() => new Promise(r => chrome.storage.local.get(null, r))")
    blob = str(raw)
    check('Stored data is encrypted (no readable categories or values)', 'vault' in raw and 'employer' not in blob and '7341' not in blob and '4111' not in blob, blob[:200])
    if SHOTS: pop.set_viewport_size({'width': 380, 'height': 640}); pop.screenshot(path=os.path.join(SHOTS, '4-popup.png'))
    # 9. Typos and guesses: "adhar" + a number that fails the check is still held ("looks like")
    page.goto('https://chatgpt.com/'); page.wait_for_selector('#prompt-textarea'); time.sleep(0.6)
    page.evaluate("window.sent = []")
    type_and_enter(page, 'my adhar is 1234 2345 3456')
    t9 = panel_text(page)
    check('Typo "adhar" with a made-up number is held', page.evaluate('window.sent') == [] and 'Aadhaar number' in t9, t9[:200])
    click_panel(page, 'block'); page.evaluate("document.getElementById('prompt-textarea').innerText = ''")
    type_and_enter(page, 'ref 2314 1234 4567')
    check('Reference number is not flagged', 'Aadhaar' not in panel_text(page), panel_text(page)[:200])
    # 10. Global: a UK National Insurance number and a crypto seed phrase are held too
    page.evaluate("document.getElementById('prompt-textarea').innerText = ''; window.sent = []")
    type_and_enter(page, 'My NI number is AB 12 34 56 C')
    t10 = panel_text(page)
    check('UK National Insurance number is held', page.evaluate('window.sent') == [] and 'National Insurance' in t10, t10[:200])
    click_panel(page, 'block'); page.evaluate("document.getElementById('prompt-textarea').innerText = ''")
    type_and_enter(page, 'backup words: abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about')
    t11 = panel_text(page)
    check('Crypto recovery words are held', page.evaluate('window.sent') == [] and 'recovery words' in t11, t11[:200])
    # 11. Live highlights while typing (drawn over the box, nothing sent, nothing changed inside the editor)
    click_panel(page, 'block')
    page.evaluate("document.getElementById('prompt-textarea').innerText = ''; window.sent = []")
    marks = lambda: page.evaluate("""() => { const h = document.getElementById('unpiece-marks'); if (!h || !h.shadowRoot) return {n: 0, tag: '', rects: []};
        const r = h.shadowRoot; return { n: r.querySelectorAll('.mk').length, tag: (r.querySelector('.tag') || {}).textContent || '',
        rects: Array.from(r.querySelectorAll('.mk')).map(e => e.getBoundingClientRect().toJSON()) }; }""")
    page.click('#prompt-textarea'); page.keyboard.type('Meeting with Aisha Khan, card 4111 1111 1111 1111'); time.sleep(0.8)
    m = marks()
    box = page.evaluate("document.getElementById('prompt-textarea').getBoundingClientRect().toJSON()")
    inside = all(box['left'] - 1 <= r['left'] and r['right'] <= box['right'] + 1 and box['top'] - 1 <= r['top'] and r['bottom'] <= box['bottom'] + 1 for r in m['rects'])
    check('Typing shows marks over the name and the card', m['n'] >= 2 and '2 private details' in m['tag'], m)
    check('Marks sit inside the chat box', inside and m['rects'], (box, m['rects']))
    check('Nothing was sent while typing', page.evaluate('window.sent') == [])
    check('Editor text is unchanged by the marks', page.inner_text('#prompt-textarea') == 'Meeting with Aisha Khan, card 4111 1111 1111 1111')
    if SHOTS: page.screenshot(path=os.path.join(SHOTS, '5-highlights.png'))
    page.evaluate("const b = document.getElementById('prompt-textarea'); b.innerText = ''; b.dispatchEvent(new InputEvent('input', {bubbles: true}))")
    time.sleep(0.6)
    check('Marks clear when the box is emptied', marks()['n'] == 0, marks())
    page.click('#prompt-textarea'); page.keyboard.type('Translate this paragraph into French please'); time.sleep(0.6)
    check('Clean text gets no marks', marks()['n'] == 0 and marks()['tag'] == '', marks())
    # plain textarea editors (DeepSeek-style)
    page.evaluate("""() => { const t = document.createElement('textarea'); t.id = 'ta'; t.style.cssText = 'width:420px;height:80px;font:16px monospace;padding:6px';
        document.querySelector('main').appendChild(t); }""")
    page.click('#ta'); page.keyboard.type('hello, my card is 4111 1111 1111 1111 thanks'); time.sleep(0.8)
    m = marks(); ta = page.evaluate("document.getElementById('ta').getBoundingClientRect().toJSON()")
    ok = m['n'] >= 1 and all(ta['left'] + 60 < r['left'] < ta['right'] and ta['top'] <= r['top'] < ta['bottom'] for r in m['rects'])
    check('Textarea: mark lands on the card number, not the start', ok, (ta, m))
    # switch off in settings
    ext2 = ctx.new_page(); ext2.goto(f'chrome-extension://{ext_id}/popup.html'); time.sleep(0.4)
    ext2.evaluate("() => new Promise(r => chrome.storage.local.set({highlight: false}, r))"); time.sleep(0.4)
    check('Turning highlights off removes them', marks()['n'] == 0, marks())
    page.click('#ta'); page.keyboard.type(' again 4111 1111 1111 1111'); time.sleep(0.6)
    check('No marks while switched off', marks()['n'] == 0, marks())
    ext2.evaluate("() => new Promise(r => chrome.storage.local.set({highlight: true}, r))"); ext2.close()
    # 12. Private links and usernames are held
    page.goto('https://chatgpt.com/'); page.wait_for_selector('#prompt-textarea'); time.sleep(0.6)
    page.evaluate("window.sent = []")
    type_and_enter(page, 'summarise https://docs.google.com/document/d/1AbCdEfGhIj/edit?usp=sharing for me')
    t12 = panel_text(page)
    check('Shared Google Doc link is held', page.evaluate('window.sent') == [] and 'Private link' in t12, t12[:200])
    click_panel(page, 'protect'); time.sleep(1.0)
    sent = page.evaluate('window.sent')
    check('Link replaced by a label', len(sent) == 1 and '[PRIVATE_LINK_1]' in sent[0] and 'docs.google' not in sent[0], sent)
    type_and_enter(page, 'my username is aisha.k92, why is login failing?')
    check('Username is held', 'Username' in panel_text(page), panel_text(page)[:200])
    click_panel(page, 'block'); page.evaluate("document.getElementById('prompt-textarea').innerText = ''")
    # 13. "What to catch" switches in the popup
    pop2 = ctx.new_page(); pop2.goto(f'chrome-extension://{ext_id}/popup.html'); time.sleep(0.6)
    labels = pop2.eval_on_selector_all('#cats label', 'ls => ls.map(l => l.textContent.trim())')
    check('Popup shows 7 "What to catch" switches, all on', len(labels) == 7 and pop2.eval_on_selector_all('#cats input', 'is => is.every(i => i.checked)'), labels)
    pop2.click('#cats input[data-cat="names"]'); time.sleep(0.5)
    check('Switching off Names is saved', pop2.evaluate("() => new Promise(r => chrome.storage.local.get('off', s => r(s.off)))") == ['names'])
    check('Popup warns that something is switched off', pop2.is_visible('#catsnote'))
    type_and_enter(page, 'Please congratulate Aisha Khan on the promotion')
    time.sleep(0.6)
    sent = page.evaluate('window.sent')
    check('With Names off, a name is sent without a pause', len(sent) == 2 and 'Aisha Khan' in sent[1], sent)
    page.click('#prompt-textarea'); page.keyboard.type('card 4111 1111 1111 1111 for Aisha Khan'); time.sleep(0.8)
    m = marks()
    check('With Names off, only the card is marked', '1 private detail' in m['tag'], m)
    click_panel(page, 'block') if panel_text(page) else None
    pop2.click('#cats input[data-cat="names"]'); time.sleep(0.4)
    check('Names back on clears the setting', pop2.evaluate("() => new Promise(r => chrome.storage.local.get('off', s => r(s.off)))") == [])
    if SHOTS: pop2.set_viewport_size({'width': 380, 'height': 900}); pop2.screenshot(path=os.path.join(SHOTS, '6-categories.png'), full_page=True)
    pop2.close()
    ctx.close()

failed = [n for n, ok in results if not ok]
print(f'\n{len(results) - len(failed)}/{len(results)} checks passed')
sys.exit(1 if failed else 0)
