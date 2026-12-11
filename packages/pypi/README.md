# unpiece

Keep private details out of AI prompts. `unpiece` finds ID numbers, cards, passwords, API keys, bank details, phone numbers and more, swaps them for labels like `[AADHAAR_1]`, and puts the real values back in the model's answer.

- Runs on your machine. No network calls, no dependencies.
- Checks the number, not just the shape: Aadhaar (Verhoeff), cards (Luhn), IBAN, Brazil CPF, China ID and more.
- IDs from many countries, secrets and keys, and passwords written in many languages.

```python
from unpiece import detect, redact, restore

prompt = "My Aadhaar is 2345 6789 0124, my password is Kashmir@2024"
safe, mapping = redact(prompt, detect(prompt))
# safe → "My Aadhaar is [AADHAAR_1], my password is [PASSWORD_1]"

reply = call_your_model(safe)        # the model never sees the real values
print(restore(reply, mapping))       # real values back, only on your side
```

Keep `mapping` on your side. It holds the real values.

## What it catches, and what it doesn't

**Caught and replaced** by `detect` + `redact`: ID numbers (Aadhaar, PAN, SSN, NINO, CPF, passports and more, with check-digit tests), card numbers and expiry dates, bank accounts and IBANs, passwords, OTPs, API keys, private keys and tokens, crypto addresses, emails, phone numbers, IP addresses, and dates of birth. Names are caught when a form labels them ("Name:", "Father's name", "certify that Shri …") and in ordinary sentences (below).

**Names** are caught in ordinary sentences too: a full name ("Aisha Khan"), a name after a title ("Dr. Mehta") or after a cue ("my friend …", "my name is …", "Regards, …"). A single first name mid-sentence is flagged as `maybe`. It uses a list of about 13,000 first names, so rare names or names in non-Latin scripts can be missed.

**Usernames and private links**: "username: …", shared Google Docs/Drive, Dropbox, OneDrive, Zoom, Meet and Teams links, and links carrying a key or token.

## Small details that add up (Mosaic Guard)

`detect_quasi` finds harmless-looking details: city, employer, job, age, birthday, PIN or postal code, a child's school, a hospital. One alone is fine. Together they can point to one person.

`analyze` runs everything in one call and scores the risk:

```python
from unpiece import analyze

# footprint: which kinds of detail this AI already has from earlier messages
known = {'employer': True, 'location': True}
r = analyze("I'm a 34 year old doctor, born on 12/03/1991", known)

r['findings']         # sensitive values to hide (here: the date of birth)
r['quasi']           # small details found: age, job_title, birth
r['mosaic']['before']     # risk before this message, 0 to 1 (0.45)
r['mosaic']['after']     # risk if you send it (0.95)
r['mosaic']['crosses']    # true: this message makes you identifiable
```

Keep the footprint yourself, per AI service, and add the new categories to it after each message you send. Lower-level: `assess_mosaic(known, quasi, findings, threshold=0.8)` takes those three pieces separately. `generalise(text, quasi)` makes details vaguer instead of hiding them ("St. Mary's" → "a local school").

Also on npm: `@zargaryasir/unpiece`. Part of [Unpiece](https://unpiece.org), the open-source AI privacy tool. Built by [Snow Stag](https://snowstag.com). Apache-2.0.
