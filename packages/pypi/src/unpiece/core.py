"""
Unpiece core for Python (desktop). Same rules as the browser: loads rulepacks/rules.json.
Detect, redact, restore and Mosaic Guard. No network, no dependencies.
SPDX-License-Identifier: Apache-2.0
"""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
RULES_PATHS = [os.path.join(HERE, 'rules.json'), os.path.join(HERE, '..', 'rulepacks', 'rules.json')]

# ----------------------------------------------------------------- validators
_VD = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],
       [5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]]
_VP = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],
       [4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]]

def verhoeff(num):
    c = 0
    for i, ch in enumerate(reversed(re.sub(r'\D', '', str(num)))):
        c = _VD[c][_VP[i % 8][int(ch)]]
    return c == 0

def luhn(num):
    s = re.sub(r'\D', '', str(num)); total = 0; alt = False
    for ch in reversed(s):
        n = int(ch)
        if alt:
            n *= 2
            if n > 9: n -= 9
        total += n; alt = not alt
    return len(s) >= 13 and total % 10 == 0

def iban(value):
    s = re.sub(r'\s', '', str(value)).upper()
    if not re.fullmatch(r'[A-Z]{2}\d{2}[A-Z0-9]{10,30}', s): return False
    rem = 0
    for ch in s[4:] + s[:4]:
        for d in (str(ord(ch) - 55) if ch.isalpha() else ch):
            rem = (rem * 10 + int(d)) % 97
    return rem == 1

def _d(v): return re.sub(r'\D', '', str(v))

def _luhn_any(v):
    d = _d(v); total = 0; alt = False
    for ch in reversed(d):
        n = int(ch)
        if alt:
            n *= 2
            if n > 9: n -= 9
        total += n; alt = not alt
    return len(d) > 0 and total % 10 == 0

def cpf(v):
    d = _d(v)
    if len(d) != 11 or len(set(d)) == 1: return False
    def chk(n):
        r = sum(int(d[i]) * (n + 1 - i) for i in range(n)) * 10 % 11
        return 0 if r == 10 else r
    return chk(9) == int(d[9]) and chk(10) == int(d[10])

def dni(v):
    s = re.sub(r'[\s-]', '', str(v).upper())
    s = {'X': '0', 'Y': '1', 'Z': '2'}.get(s[:1], s[:1]) + s[1:]
    m = re.fullmatch(r'(\d{8})([A-Z])', s)
    return bool(m) and 'TRWAGMYFPDXBNJZSQVHLCKE'[int(m.group(1)) % 23] == m.group(2)

def cnid(v):
    s = str(v).upper()
    if not re.fullmatch(r'\d{17}[\dX]', s): return False
    w = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]
    return '10X98765432'[sum(int(s[i]) * w[i] for i in range(17)) % 11] == s[17]

def tfn(v):
    d = _d(v)
    return len(d) == 9 and sum(int(d[i]) * w for i, w in enumerate([1, 4, 3, 7, 5, 8, 6, 9, 10])) % 11 == 0

def aba(v):
    d = _d(v)
    if len(d) != 9: return False
    t = sum(int(d[i]) * [3, 7, 1][i % 3] for i in range(9))
    return t % 10 == 0 and t > 0

def bsn(v):
    d = _d(v)
    if len(d) != 9: return False
    t = sum(int(d[i]) * (9 - i) for i in range(8)) - int(d[8])
    return t % 11 == 0 and t > 0

def nir(v):
    s = re.sub(r'\s', '', str(v).upper())
    if not re.fullmatch(r'[12]\d{2}(0[1-9]|1[0-2])(\d{2}|2A|2B)\d{6}\d{2}', s): return False
    body = s[:13].replace('2A', '19').replace('2B', '18')
    return 97 - int(body) % 97 == int(s[13:])

def bech32(v):
    s = str(v).lower(); pos = s.rfind('1')
    if pos < 1 or len(s) - pos < 7: return False
    CH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'; G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]
    chk = 1
    def step(c, x):
        b = c >> 25; c = ((c & 0x1ffffff) << 5) ^ x
        for i in range(5):
            if (b >> i) & 1: c ^= G[i]
        return c
    for ch in s[:pos]: chk = step(chk, ord(ch) >> 5)
    chk = step(chk, 0)
    for ch in s[:pos]: chk = step(chk, ord(ch) & 31)
    for ch in s[pos + 1:]:
        if ch not in CH: return False
        chk = step(chk, CH.index(ch))
    return chk in (1, 0x2bc830a3)

VALIDATORS = {'verhoeff': verhoeff, 'luhn': luhn, 'iban': iban, 'cpf': cpf, 'dni': dni, 'cnid': cnid, 'tfn': tfn,
              'aba': aba, 'bsn': bsn, 'nir': nir, 'bech32': bech32,
              'luhn9': lambda v: len(_d(v)) == 9 and _luhn_any(v), 'luhn13': lambda v: len(_d(v)) == 13 and _luhn_any(v)}
SEVERITY_RANK = {'low': 1, 'high': 2, 'critical': 3}


def _load():
    for p in RULES_PATHS:
        if os.path.exists(p):
            with open(p, encoding='utf-8') as f:
                return json.load(f)
    raise FileNotFoundError('rules.json not found next to unpiece_core.py or in ../rulepacks/')

PACK = _load()

def _compile(rule):
    flags = re.ASCII
    if 'i' in (rule.get('flags') or ''): flags |= re.IGNORECASE
    if 'm' in (rule.get('flags') or ''): flags |= re.MULTILINE
    return re.compile(rule.get('pattern', '(?!)'), flags)

# Rules with a check this version does not know are skipped rather than guessed.
RULES = [(r, _compile(r)) for r in PACK['rules'] if not r.get('validator') or r['validator'] in VALIDATORS]
BIP39 = set(PACK.get('wordlists', {}).get('bip39', []))
_JOINER = re.compile(r'^[\s,;.)(\d-]{1,8}$')
_NM = PACK.get('wordlists', {}).get('names', {})
NAMES_SAFE, NAMES_AMB, NAMES_STOP = set(_NM.get('safe', [])), set(_NM.get('ambiguous', [])), set(_NM.get('stop', []))
NAME_TITLE, NAME_CUE, NAME_HELLO = set(_NM.get('title', [])), set(_NM.get('cue', [])), set(_NM.get('hello', []))
NAME_SIGNOFF, NAME_REL, NAME_POSS = set(_NM.get('signoff', [])), set(_NM.get('relation', [])), set(_NM.get('possessive', []))
_NAME_TOK = re.compile(r"[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’-]*")
_PLACE_WORD = re.compile(r'^(st|saint|san|santa|sant|fort|port|lake|mount|mt)$', re.I)


def _person_names(text, rule):
    """Names in ordinary sentences; same logic as personNames() in core/unpiece-core.js."""
    toks = [(m.group(0), m.start(), m.end()) for m in _NAME_TOK.finditer(text)]
    def kind_of(w):
        l = re.sub(r"['’]s$", '', w.lower())
        if l in NAMES_STOP: return 0
        if l in NAMES_SAFE: return 2
        if l in NAMES_AMB: return 1
        return 0
    cap = lambda w: w[0] != w[0].lower()
    gap = lambda a, b: text[a[2]:b[1]]
    one_space = lambda a, b: re.fullmatch(r'[ \t]{1,2}', gap(a, b)) is not None
    def at_sentence_start(t):
        b = re.sub(r'[ \t"\'(“]+$', '', text[:t[1]])
        return b == '' or b[-1] in '.!?\n:;'
    out, i = [], 0
    while i < len(toks):
        t = toks[i]; kind = kind_of(t[0])
        prev = toks[i - 1] if i > 0 else None
        if (not kind and prev and prev[0].lower() in NAME_TITLE and re.fullmatch(r'\.?[ \t]{1,2}', gap(prev, t))
                and cap(t[0]) and len(t[0]) > 1 and t[0].lower() not in NAMES_STOP):
            kind = 2
        if not kind: i += 1; continue
        if prev and _PLACE_WORD.match(prev[0]) and re.fullmatch(r'\.?[ \t]{1,2}', gap(prev, t)): i += 1; continue
        before = text[t[1] - 1] if t[1] > 0 else ''
        after = text[t[2]:t[2] + 2]
        if before in ('@', '/', '_') or re.match(r'^[@_]|^\.[A-Za-z]', after): i += 1; continue
        p2 = toks[i - 2] if i > 1 else None
        g1 = gap(prev, t) if prev else ''
        near1 = bool(prev) and re.fullmatch(r'[ \t.,]{1,3}', g1) is not None
        l1 = prev[0].lower() if near1 else ''
        l2 = p2[0].lower() if (near1 and p2 and re.fullmatch(r'[ \t]{1,2}', gap(p2, prev))) else ''
        signoff = bool(prev) and prev[0].lower() in NAME_SIGNOFF and re.fullmatch(r'[ \t]*,?[ \t]*\n[ \t]*|,[ \t]{1,2}', g1) is not None
        cue = (l1 in NAME_CUE or (l1 in NAME_REL and l2 in NAME_POSS) or (l2 == 'name' and l1 == 'is') or signoff or
               (kind == 2 and (l1 in NAME_HELLO or l1 in ("i'm", 'i’m') or (l2 == 'i' and l1 == 'am'))))
        end, level, j = t[2], None, i
        def extend(need_cap):
            nonlocal j, end
            while j < i + 2 and j + 1 < len(toks) and one_space(toks[j], toks[j + 1]):
                nx = toks[j + 1]; nl = nx[0].lower()
                if nl in NAMES_STOP or len(nx[0]) < 2 or (need_cap and not cap(nx[0])) or (not need_cap and not cap(nx[0]) and not kind_of(nx[0])): break
                j += 1; end = nx[2]
        nxt = toks[i + 1] if i + 1 < len(toks) else None
        if cue:
            level = 'likely'; extend(False)
        elif kind == 2 and cap(t[0]) and nxt and one_space(t, nxt) and cap(nxt[0]) and len(nxt[0]) > 1 and nxt[0].lower() not in NAMES_STOP:
            level = 'likely'; extend(True)
        elif kind == 2 and cap(t[0]) and len(t[0]) >= 4 and not at_sentence_start(t):
            level = 'maybe'
        if level:
            out.append({'type': rule['id'], 'label': rule['label'], 'severity': 'low' if level == 'maybe' else rule['severity'],
                        'value': text[t[1]:end], 'start': t[1], 'end': end, 'confidence': 0.7 if level == 'likely' else 0.4, 'level': level})
            i = j
        i += 1
    return out


def _word_run(text, rule):
    """Crypto recovery words: 12+ BIP39 words in a row."""
    out, run, prev_end = [], [], -1
    def flush():
        if len(run) >= rule.get('min', 12):
            s0, e0 = run[0][0], run[-1][1]
            out.append({'type': rule['id'], 'label': rule['label'], 'severity': rule['severity'], 'value': text[s0:e0],
                        'start': s0, 'end': e0, 'confidence': 0.95, 'level': 'high'})
        run.clear()
    for m in re.finditer(r'[A-Za-z]+', text):
        gap = '' if prev_end < 0 else text[prev_end:m.start()]
        if run and not _JOINER.match(gap): flush()
        if m.group(0).lower() in BIP39: run.append((m.start(), m.end()))
        else: flush()
        prev_end = m.end()
    flush()
    return out
QUASI = [(q, _compile(q)) for q in PACK['quasi']]
NEVER_KEEP = PACK.get('neverKeep', [])
DIRECT = PACK.get('direct', [])


LEVEL_RANK = {'maybe': 1, 'likely': 2, 'high': 3}
_WORD = re.compile(r'[^\W\d_]+')


def _norm_word(w):
    w = w.lower().replace('ph', 'f').replace('h', '')
    return re.sub(r'(.)\1+', r'\1', w)


def _edit_distance(a, b):
    d = [[0] * (len(b) + 1) for _ in range(len(a) + 1)]
    for i in range(len(a) + 1): d[i][0] = i
    for j in range(len(b) + 1): d[0][j] = j
    for i in range(1, len(a) + 1):
        for j in range(1, len(b) + 1):
            d[i][j] = min(d[i-1][j] + 1, d[i][j-1] + 1, d[i-1][j-1] + (0 if a[i-1] == b[j-1] else 1))
            if i > 1 and j > 1 and a[i-1] == b[j-2] and a[i-2] == b[j-1]:
                d[i][j] = min(d[i][j], d[i-2][j-2] + 1)
    return d[len(a)][len(b)]


def sounds_like(token, word):
    """Sound-alike match: 'adhar', 'aadhar' and 'aadhaar' all count. First letter must match."""
    a, b = _norm_word(token), _norm_word(word)
    if not a or not b: return False
    if a == b: return True
    if len(b) < 4 or a[0] != b[0]: return False
    return _edit_distance(a, b) <= (2 if len(b) >= 9 else 1)


def _words_near(text, start, end, words, before, after):
    pre = _WORD.findall(text[max(0, start - 160):start])
    post = _WORD.findall(text[end:end + 100])
    toks = (pre[-before:] if before else []) + post[:after]
    return any(sounds_like(t, w) or _joined(t, w) for t in toks for w in words)


JOIN_BEFORE = ['my', 'your', 'ur', 'his', 'her', 'our', 'the', 'mera', 'meri', 'mere', 'apna', 'new', 'old']
JOIN_AFTER = ['no', 'num', 'number', 'nmber', 'numbr', 'nbr', 'card', 'cards', 'id', 'detail', 'details', 'is']


def _joined(token, word):
    """Words typed together count too: 'mypan', 'panno', 'myaadhar'. Only with common little words."""
    a, b = token.lower(), word.lower()
    if len(b) < 3 or len(a) <= len(b): return False
    if any(a.startswith(p) and sounds_like(a[len(p):], b) for p in JOIN_BEFORE): return True
    return any(a.endswith(q) and sounds_like(a[:-len(q)], b) for q in JOIN_AFTER)


def _context_near(text, start, end, words, radius=40):
    win = text[max(0, start - radius):min(len(text), end + radius)].lower()
    return any(w.lower() in win for w in words)


def detect(text):
    found = []
    for rule, rx in RULES:
        if rule.get('kind') == 'wordrun':
            found.extend(_word_run(text, rule)); continue
        if rule.get('kind') == 'names':
            found.extend(_person_names(text, rule)); continue
        for m in rx.finditer(text):
            g = rule.get('group', 0)
            value = m.group(g)
            if not value: continue
            start = m.start(g); end = m.end(g)
            digits = len(re.sub(r'\D', '', value))
            if rule.get('minDigits') and digits < rule['minDigits']: continue
            if rule.get('maxDigits') and digits > rule['maxDigits']: continue
            conf, level, severity = 0.75, 'high', rule['severity']
            if rule.get('near'):
                b = rule.get('nearBefore', 5); a = rule.get('nearAfter', 3)
                if b is None: b = 5
                if a is None: a = 3
                if rule.get('notNear') and _words_near(text, m.start(), m.end(), rule['notNear'], b, a): continue
                level = rule.get('withNear') if _words_near(text, m.start(), m.end(), rule['near'], b, a) else rule.get('withoutNear')
                if not level: continue
                conf = 0.7 if level == 'likely' else 0.4
                if level == 'maybe': severity = 'low'
            if rule.get('validator'):
                if not VALIDATORS[rule['validator']](value): continue
                conf = 0.9
            if rule.get('context'):
                has = _context_near(text, start, end, rule['context'])
                if rule.get('contextRequired') and not has: continue
                if has: conf = min(0.99, conf + 0.08)
            found.append({'type': rule['id'], 'label': rule['label'], 'severity': severity,
                          'value': value, 'start': start, 'end': end, 'confidence': conf, 'level': level})
    return _resolve(found)


def _resolve(lst):
    L = lambda f: LEVEL_RANK[f.get('level', 'high')]
    S = lambda f: SEVERITY_RANK[f['severity']]
    lst.sort(key=lambda f: (f['start'], -L(f), -S(f), -(f['end'] - f['start'])))
    out = []
    for f in lst:
        clash = next((o for o in out if f['start'] < o['end'] and o['start'] < f['end']), None)
        if not clash: out.append(f); continue
        better = L(f) > L(clash) or (L(f) == L(clash) and (S(f) > S(clash) or (S(f) == S(clash) and f['confidence'] > clash['confidence'])))
        if better: out[out.index(clash)] = f
    return sorted(out, key=lambda f: f['start'])


def detect_quasi(text):
    out = []
    for q, rx in QUASI:
        for m in rx.finditer(text):
            g = q.get('group', 0)
            raw = m.group(g) or ''
            value = raw.strip()
            if not value: continue
            start = m.start(g) + raw.index(value)
            out.append({'category': q['id'], 'label': q['label'], 'weight': q['weight'], 'generic': q['generic'],
                        'value': value, 'start': start, 'end': start + len(value)})
    return out


def _tag(t): return re.sub(r'[^A-Z0-9]', '_', t.upper())

def redact(text, findings, mapping=None):
    mapping = dict(mapping or {})
    reverse = {v: k for k, v in mapping.items()}
    counters = {}
    for label in mapping:
        m = re.match(r'^\[([A-Z0-9_]+?)_(\d+)\]$', label)
        if m: counters[m.group(1)] = max(counters.get(m.group(1), 0), int(m.group(2)))
    out = []; pos = 0
    for f in sorted(findings, key=lambda f: f['start']):
        if f['start'] < pos: continue
        label = reverse.get(f['value'])
        if not label:
            t = _tag(f['type']); counters[t] = counters.get(t, 0) + 1
            label = f'[{t}_{counters[t]}]'
            mapping[label] = f['value']; reverse[f['value']] = label
        out.append(text[pos:f['start']]); out.append(label); pos = f['end']
    out.append(text[pos:])
    return ''.join(out), mapping


def restore(text, mapping):
    out = text
    for label, value in (mapping or {}).items():
        m = re.match(r'^\[([A-Z0-9_]+?)_(\d+)\]$', label)
        if not m: out = out.replace(label, value); continue
        name = m.group(1).replace('_', '[ _-]?')
        out = re.sub(r'\[?\b' + name + r'[ _-]?' + m.group(2) + r'\b\]?', lambda _: value, out, flags=re.IGNORECASE)
    return out


def generalise(text, quasi, only=None):
    out = []; pos = 0
    for q in sorted(quasi, key=lambda q: q['start']):
        if only and q['category'] not in only: continue
        if q['start'] < pos: continue
        out.append(text[pos:q['start']]); out.append(q['generic']); pos = q['end']
    out.append(text[pos:])
    return ''.join(out)


def assess_mosaic(known, quasi, findings, threshold=0.8):
    weight = {q['id']: q['weight'] for q, _ in QUASI}
    known = dict(known or {})
    before = min(1.0, sum(weight.get(k, 0) for k in known))
    new = []
    for q in quasi:
        if not known.get(q['category']): known[q['category']] = True; new.append(q['category'])
    direct = any(f['type'] in DIRECT for f in findings or [])
    after = min(1.0, sum(weight.get(k, 0) for k in known))
    if direct and before > 0: after = max(after, 0.95)
    r2 = lambda x: round(x * 100) / 100
    return {'before': r2(before), 'after': r2(after), 'threshold': threshold, 'newCategories': new,
            'crosses': after >= threshold and before < threshold, 'atRisk': after >= threshold}


def analyze(text, known=None):
    findings = detect(text); quasi = detect_quasi(text)
    mosaic = assess_mosaic(known, quasi, findings)
    top = max([SEVERITY_RANK[f['severity']] for f in findings] or [0])
    severity = 'critical' if top == 3 else 'high' if top == 2 else ('high' if mosaic['crosses'] else 'none')
    return {'findings': findings, 'quasi': quasi, 'mosaic': mosaic, 'severity': severity,
            'needsReview': severity != 'none' or mosaic['crosses']}
