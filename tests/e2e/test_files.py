"""
File uploads end to end: real Chrome + the built extension + a mock chat page that has
a strict security policy (like real AI sites) and records every file it receives.
Run:  python3 tests/e2e/test_files.py
"""
import base64, io, json, os, sys, tempfile, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
EXT = os.path.join(ROOT, 'dist', 'chrome')
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
SHOTS = os.environ.get('SHOTS')
FIX = tempfile.mkdtemp()
AADHAAR, PAN, EMAIL = '7341 8259 0643', 'ABCPE1234F', 'test.person@example.com'
results = []

def check(name, cond, detail=''):
    results.append((name, bool(cond)))
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{str(detail)[:300]}]' if detail and not cond else ''), flush=True)

MOCK = """<!doctype html><html><head><meta charset="utf-8"><title>Upload mock</title></head><body>
<h1>Mock chat</h1>
<input type="file" id="pick" multiple>
<div id="drop" style="width:300px;height:120px;border:2px dashed #999">Drop here</div>
<div id="prompt-textarea" contenteditable="true"></div>
<script>
window.got = []; window.events = [];
async function take(files, how) {
  for (const f of files) {
    const b = new Uint8Array(await f.arrayBuffer()); let s = '';
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
    window.got.push({ how, name: f.name, type: f.type, b64: btoa(s) });
  }
}
document.getElementById('pick').addEventListener('change', e => take(Array.from(e.target.files), 'pick'));
const d = document.getElementById('drop');
d.addEventListener('dragover', e => e.preventDefault());
d.addEventListener('drop', e => { e.preventDefault(); window.events.push('drop'); take(Array.from(e.dataTransfer.files), 'drop'); });
d.addEventListener('dragleave', () => window.events.push('dragleave'));
document.addEventListener('paste', e => { window.events.push('paste'); take(Array.from(e.clipboardData.files), 'paste'); });
</script></body></html>"""
CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-src 'self'; worker-src 'self'; img-src 'self' data:"

# ------------------------------------------------------------------ fixtures
def make_fixtures():
    from docx import Document
    from openpyxl import Workbook
    from pptx import Presentation
    from reportlab.pdfgen import canvas as rl
    from PIL import Image, ImageDraw, ImageFont
    f = {}
    p = os.path.join(FIX, 'notes.txt'); open(p, 'w').write(f'Customer Aadhaar {AADHAAR}, PAN {PAN}. Call back Monday.\n'); f['txt'] = p
    p = os.path.join(FIX, 'hello.txt'); open(p, 'w').write('Hello, please summarise this plan for the garden.\n'); f['plain'] = p
    d = Document(); para = d.add_paragraph('My Aadhaar is 7341 '); r = para.add_run('8259 0643'); r.bold = True
    para.add_run(' and that is all.'); d.add_paragraph(f'PAN: {PAN}'); d.add_paragraph('Unrelated line stays.')
    p = os.path.join(FIX, 'form.docx'); d.save(p); f['docx'] = p
    wb = Workbook(); ws = wb.active; ws.append(['Name', 'Aadhaar', 'PAN', 'Village']); ws.append(['Test Person', 734182590643, PAN, 'Sample Village'])
    p = os.path.join(FIX, 'list.xlsx'); wb.save(p); f['xlsx'] = p
    pr = Presentation(); s = pr.slides.add_slide(pr.slide_layouts[1]); s.shapes.title.text = 'Contact'; s.placeholders[1].text = f'Email {EMAIL}'
    p = os.path.join(FIX, 'deck.pptx'); pr.save(p); f['pptx'] = p
    p = os.path.join(FIX, 'letter.pdf'); c = rl.Canvas(p); c.setFont('Helvetica', 13)
    for i, line in enumerate(['To the Branch Manager,', f'My Aadhaar number is {AADHAAR}.', f'My PAN is {PAN}.', 'Please update my KYC records.', 'Thank you.']):
        c.drawString(72, 760 - i * 22, line)
    c.save(); f['pdf'] = p
    font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 44)
    img = Image.new('RGB', (1200, 500), 'white'); dr = ImageDraw.Draw(img)
    dr.text((60, 80), 'Identity card (test)', fill='black', font=font)
    dr.text((60, 200), f'Aadhaar No: {AADHAAR}', fill='black', font=font)
    dr.text((60, 320), 'Address: Sample Village', fill='black', font=font)
    p = os.path.join(FIX, 'card.png'); img.save(p); f['png'] = p
    p = os.path.join(FIX, 'scan.pdf'); img.save(p, 'PDF', resolution=150); f['scan'] = p
    # A sample caste certificate (made-up person), and an official-looking page with nothing to pick out.
    f2 = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 34)
    lines = ['GOVERNMENT OF SAMPLE STATE', 'OFFICE OF THE TEHSILDAR', 'CASTE CERTIFICATE', 'Certificate No.: SS/2024/00871',
             'This is to certify that Shri Arif Ahmad Bhat', 'S/o Ghulam Nabi Bhat', 'Address: Ward 4, Sample Town',
             'Caste: Gujjar', 'Category: ST', 'Date of issue: 12/03/2024', 'Signature and Seal']
    img = Image.new('RGB', (1300, 60 + 62 * len(lines)), 'white'); dr = ImageDraw.Draw(img)
    for i, ln in enumerate(lines): dr.text((50, 30 + 62 * i), ln, fill='black', font=f2)
    p = os.path.join(FIX, 'certificate.png'); img.save(p); f['cert'] = p
    lines = ['GOVERNMENT OF SAMPLE STATE', 'DOMICILE CERTIFICATE', 'Issued by the Revenue Department', 'Signature and Seal of the Magistrate']
    img = Image.new('RGB', (1300, 60 + 62 * len(lines)), 'white'); dr = ImageDraw.Draw(img)
    for i, ln in enumerate(lines): dr.text((50, 30 + 62 * i), ln, fill='black', font=f2)
    p = os.path.join(FIX, 'official.png'); img.save(p); f['official'] = p
    # Same layout as a real backward-class certificate, with a made-up person and a real QR code.
    import qrcode
    fb = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 30)
    fr = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 26)
    img = Image.new('RGB', (1100, 1400), 'white'); dr = ImageDraw.Draw(img)
    y = 60
    for txt, ft in [('GOVERNMENT OF SAMPLE STATE', fb), ('OFFICE OF THE COMPETENT AUTHORITY TEHSILDAR SAMPLE EAST', fb), ('', fr),
                    ('CERTIFICATE OF BEING A MEMBER OF SOCIALLY', fb), ('AND EDUCATIONALLY BACKWARD CLASS', fb), ('', fr),
                    ('This is to certify that Shri/Smt/Km ARIF AHMAD BHAT S/D/o Shri GHULAM NABI', fr),
                    ('BHAT R/o WARD 4 SAMPLE TOWN is a member of', fr),
                    ('Socially and Educationally Backward Class, Falling under the category :-', fr), ('', fr),
                    ('OTHER BACKWARD CLASS (FOR SAMPLE STATE) - SUNAR / SWARANKAR /', fb), ('GOLDSMITH', fb), ('', fr),
                    ('This certificate shall remain valid for :', fr), ('1. A period of five years from the date of issue.', fr)]:
        dr.text((50, y), txt, fill='black', font=ft); y += 46
    q = qrcode.make('Name: ARIF AHMAD BHAT; Cert: JK-REV-SEB/2024/35860').resize((240, 240)); img.paste(q, (50, y + 20))
    dr.text((50, y + 290), 'No.: JK-REV-SEB/2024/35860', fill='black', font=fr)
    dr.text((50, y + 336), 'Date : 03/07/2024', fill='black', font=fr)
    dr.text((640, y + 290), 'TEST OFFICER', fill='black', font=fb); dr.text((640, y + 336), 'Tehsildar Sample East', fill='black', font=fr)
    p = os.path.join(FIX, 'obc.png'); img.save(p); f['obc'] = p
    p = os.path.join(FIX, 'ticket.pdf'); c = rl.Canvas(p); c.setFont('Helvetica', 11)
    for i, line in enumerate(['ELECTRONIC RESERVATION SLIP (ERS)', 'PNR: 2300800975   Train No./Name: 12446 / SAMPLE EXPRESS', 'Passenger Details',
                              '1  ARIF AHMAD BHAT  35  M  CNF/B2/45/LOWER', '2  SAMPLE PERSON  32  F  CNF/B2/46/MIDDLE', 'Total Fare: Rs 2,450.00']):
        c.drawString(60, 760 - i * 20, line)
    c.save(); f['ticket'] = p
    return f

def got(page):
    return page.evaluate('window.got')

def wait_got(page, n, secs=60):
    end = time.time() + secs
    while time.time() < end:
        g = got(page)
        if len(g) >= n: return g
        time.sleep(0.3)
    return got(page)

def panel(page):
    return page.evaluate("() => { const h = document.getElementById('unpiece-root'); return h && h.shadowRoot ? h.shadowRoot.getElementById('slot').innerText : ''; }")

def wait_panel(page, secs=90):
    end = time.time() + secs
    while time.time() < end:
        t = panel(page)
        if 'Upload clean copy' in t: return t
        time.sleep(0.3)
    return panel(page)

def click(page, a):
    page.evaluate("a => document.getElementById('unpiece-root').shadowRoot.querySelector('[data-a=\"'+a+'\"]').click()", a)

def reset(page):
    page.evaluate('window.got = []; window.events = []')

def last_bytes(page):
    g = got(page)
    return g[-1], base64.b64decode(g[-1]['b64'])

F = make_fixtures()
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(), executable_path=CHROME, headless=False,
        args=['--headless=new', f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', '--no-sandbox'],
        viewport={'width': 1100, 'height': 800})
    ctx.route('https://chatgpt.com/**', lambda r: r.fulfill(status=200, content_type='text/html', body=MOCK, headers={'Content-Security-Policy': CSP}))
    page = ctx.new_page()
    errors = []
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    if os.environ.get('DBG'): page.on('console', lambda m: print('  console:', m.type, m.text[:200], flush=True))
    page.goto('https://chatgpt.com/'); time.sleep(1.5)

    # 1. Text file: held, then clean copy uploaded
    page.set_input_files('#pick', F['txt'])
    t = wait_panel(page, 15)
    check('txt: upload held, panel shows', 'Aadhaar number' in t and 'PAN' in t and got(page) == [], t)
    check('txt: values are masked in the panel', AADHAAR not in t, t)
    if SHOTS: page.screenshot(path=os.path.join(SHOTS, 'files-1-panel.png'))
    click(page, 'clean'); g = wait_got(page, 1)
    body = base64.b64decode(g[0]['b64']).decode() if g else ''
    check('txt: site gets clean copy', g and g[0]['name'] == 'notes-unpiece.txt' and '[AADHAAR_1]' in body and '[PAN_1]' in body and AADHAAR not in body, body)

    # 2. Plain file goes straight through
    reset(page); page.set_input_files('#pick', F['plain']); g = wait_got(page, 1, 10)
    check('plain txt: no panel, original uploaded', g and g[0]['name'] == 'hello.txt' and 'Upload clean copy' not in panel(page), g)

    # 3. Word: value split across runs, formatting kept
    reset(page); page.set_input_files('#pick', F['docx']); t = wait_panel(page, 15)
    check('docx: Aadhaar and PAN found', 'Aadhaar number' in t and 'PAN' in t, t)
    click(page, 'clean'); g = wait_got(page, 1)
    from docx import Document
    doc = Document(io.BytesIO(base64.b64decode(g[0]['b64'])))
    txt = '\n'.join(pp.text for pp in doc.paragraphs)
    check('docx: clean copy opens, labels in, real values out', '[AADHAAR_' in txt and '[PAN_' in txt and '8259' not in txt and PAN not in txt, txt)
    check('docx: other text kept', 'and that is all.' in txt and 'Unrelated line stays.' in txt, txt)
    check('docx: same name style and format', g[0]['name'] == 'form-unpiece.docx', g[0]['name'])

    # 4. Excel: number cell and text cell
    reset(page); page.set_input_files('#pick', F['xlsx']); t = wait_panel(page, 15)
    check('xlsx: number-cell Aadhaar and PAN found', 'Aadhaar number' in t and 'PAN' in t, t)
    click(page, 'clean'); g = wait_got(page, 1)
    from openpyxl import load_workbook
    ws = load_workbook(io.BytesIO(base64.b64decode(g[0]['b64']))).active
    row = [c.value for c in ws[2]]
    check('xlsx: clean copy opens with labels', str(row[1]).startswith('[AADHAAR_') and str(row[2]).startswith('[PAN_') and row[3] == 'Sample Village', row)

    # 5. PowerPoint
    reset(page); page.set_input_files('#pick', F['pptx']); t = wait_panel(page, 15)
    click(page, 'clean'); g = wait_got(page, 1)
    from pptx import Presentation
    pr = Presentation(io.BytesIO(base64.b64decode(g[0]['b64'])))
    stxt = ' '.join(sh.text_frame.text for sl in pr.slides for sh in sl.shapes if sh.has_text_frame)
    check('pptx: email replaced in slide', '[EMAIL_' in stxt and EMAIL not in stxt, stxt)

    # 6. PDF with text -> clean text copy
    reset(page); page.set_input_files('#pick', F['pdf']); t = wait_panel(page, 30)
    check('pdf: details found through the reader frame', 'Aadhaar number' in t and 'PAN' in t, t + ' | ' + '; '.join(errors[-3:]))
    check('pdf: panel says clean copy is text', 'text file' in t, t)
    click(page, 'clean'); g = wait_got(page, 1)
    body = base64.b64decode(g[0]['b64']).decode() if g else ''
    check('pdf: clean .txt has labels only', g and g[0]['name'] == 'letter-unpiece.txt' and '[AADHAAR_' in body and AADHAAR not in body and 'KYC' in body, body)

    # 7. Picture of an ID card -> OCR -> covered picture
    reset(page); page.set_input_files('#pick', F['png']); t = wait_panel(page, 120)
    check('png: OCR finds the Aadhaar number', 'Aadhaar number' in t, t + ' | ' + '; '.join(errors[-3:]))
    if SHOTS: page.screenshot(path=os.path.join(SHOTS, 'files-2-ocr-panel.png'))
    click(page, 'clean'); g = wait_got(page, 1)
    if g:
        from PIL import Image
        im = Image.open(io.BytesIO(base64.b64decode(g[0]['b64']))).convert('L')
        if SHOTS: im.save(os.path.join(SHOTS, 'files-3-covered.png'))
        band = im.crop((360, 208, 700, 242))
        dark = sum(1 for px in band.getdata() if px < 60) / (band.width * band.height)
        top = im.crop((60, 80, 600, 130)); top_dark = sum(1 for px in top.getdata() if px < 60) / (top.width * top.height)
        check('png: number covered with a black box', g[0]['name'] == 'card-unpiece.png' and dark > 0.5, f'dark={dark:.2f}')
        check('png: rest of picture untouched', top_dark < 0.3, f'top_dark={top_dark:.2f}')
    else:
        check('png: clean picture uploaded', False, 'nothing received')

    # 8. Scanned PDF -> OCR -> covered image PDF
    reset(page); page.set_input_files('#pick', F['scan'])
    if os.environ.get('DBG'):
        for _ in range(12): time.sleep(1); print('  panel:', repr(panel(page))[:120], flush=True)
    t = wait_panel(page, 120)
    check('scan pdf: OCR finds the Aadhaar number', 'Aadhaar number' in t, (t or 'no panel') + ' | got=' + str([x['name'] for x in got(page)]) + ' | ' + '; '.join(errors[-3:]))
    click(page, 'clean'); g = wait_got(page, 1)
    data = base64.b64decode(g[0]['b64']) if g else b''
    ok_pdf = False
    if data:
        try:
            import pypdfium2 as pdfium
            pg = pdfium.PdfDocument(data)[0]; pil = pg.render(scale=1).to_pil().convert('L')
            ok_pdf = pil.width > 100
            if SHOTS: pil.save(os.path.join(SHOTS, 'files-4-scan-covered.png'))
        except ImportError:
            ok_pdf = data.startswith(b'%PDF') and b'/DCTDecode' in data
    check('scan pdf: clean copy is a valid PDF', g and g[0]['name'] == 'scan-unpiece.pdf' and ok_pdf, g[0]['name'] if g else 'none')

    # 9. Drag and drop, then "Don't upload"
    reset(page)
    page.evaluate("""async () => {
      const dt = new DataTransfer(); dt.items.add(new File(['PAN ABCPE1234F'], 'dropped.txt', { type: 'text/plain' }));
      document.getElementById('drop').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    }""")
    t = wait_panel(page, 15)
    check('drop: held before the site sees it', 'PAN' in t and page.evaluate('window.events') == [], page.evaluate('window.events'))
    click(page, 'block'); time.sleep(0.5)
    check("drop: Don't upload sends nothing", got(page) == [] and page.evaluate('window.events') == ['dragleave'], page.evaluate('window.events'))

    # 10. Drag and drop, clean copy
    reset(page)
    page.evaluate("""async () => {
      const dt = new DataTransfer(); dt.items.add(new File(['PAN ABCPE1234F'], 'dropped.txt', { type: 'text/plain' }));
      document.getElementById('drop').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    }""")
    wait_panel(page, 15); click(page, 'clean'); g = wait_got(page, 1, 10)
    body = base64.b64decode(g[0]['b64']).decode() if g else ''
    check('drop: clean copy dropped into the site', g and g[0]['how'] == 'drop' and '[PAN_' in body and PAN not in body, g)

    # 11. Pasting a file (screenshot-style, no text)
    reset(page)
    page.evaluate("""() => {
      const dt = new DataTransfer(); dt.items.add(new File(['My PAN ABCPE1234F'], 'pasted.txt', { type: 'text/plain' }));
      document.getElementById('prompt-textarea').dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
    }""")
    t = wait_panel(page, 15)
    check('paste: file paste held', 'PAN' in t and 'paste' not in page.evaluate('window.events'), t)
    click(page, 'clean'); g = wait_got(page, 1, 10)
    body = base64.b64decode(g[0]['b64']).decode() if g else ''
    check('paste: clean copy reaches the site', g and '[PAN_' in body and PAN not in body, g and g[0]['how'])

    # 12. Upload original needs two clicks for critical details
    reset(page); page.set_input_files('#pick', F['txt']); wait_panel(page, 15)
    click(page, 'anyway'); time.sleep(0.5)
    first = got(page)
    click(page, 'anyway'); g = wait_got(page, 1, 10)
    body = base64.b64decode(g[0]['b64']).decode() if g else ''
    check('original: needs a second click, then real file', first == [] and g and g[0]['name'] == 'notes.txt' and AADHAAR in body, first)

    # 13. A caste certificate photo: names, address, caste and certificate number found and covered
    reset(page); page.set_input_files('#pick', F['cert']); t = wait_panel(page, 120)
    check('certificate: names found', 'Name' in t, t + ' | ' + '; '.join(errors[-3:]))
    check('certificate: caste and address found', 'Caste, religion or ethnicity' in t and 'Address' in t, t)
    check('certificate: marked as an official document', 'Certificates, ID cards and tickets' in t, t)
    if SHOTS: page.screenshot(path=os.path.join(SHOTS, 'files-5-certificate.png'))
    click(page, 'clean'); g = wait_got(page, 1)
    if g and SHOTS:
        from PIL import Image
        Image.open(io.BytesIO(base64.b64decode(g[0]['b64']))).save(os.path.join(SHOTS, 'files-6-certificate-covered.png'))
    check('certificate: clean copy uploaded', g and g[0]['name'] == 'certificate-unpiece.png', g and g[0]['name'])

    # 14. Official-looking page with nothing to pick out: still stopped, never "nothing found"
    reset(page); page.set_input_files('#pick', F['official'])
    end = time.time() + 120
    while time.time() < end and 'official document' not in panel(page) and not got(page): time.sleep(0.3)
    t = panel(page)
    check('official page: held, not uploaded', 'This looks like an official or personal document' in t and got(page) == [], t[:200])
    check("official page: Don't upload is the main button", page.evaluate("document.getElementById('unpiece-root').shadowRoot.querySelector('.primary').dataset.a") == 'block')
    click(page, 'block'); time.sleep(0.4)
    check('official page: nothing uploaded after Don\'t upload', got(page) == [])

    # 15. Real-layout certificate: after cleaning, OCR and a QR scanner must find nothing sensitive left
    reset(page); page.set_input_files('#pick', F['obc']); t = wait_panel(page, 150)
    for want in ['Name', 'Address', 'Caste, religion or ethnicity', 'Document number', 'QR code']:
        check(f'obc certificate: finds {want}', want in t, t[:400])
    click(page, 'clean'); g = wait_got(page, 1)
    if g:
        out = os.path.join(FIX, 'obc-clean.png'); open(out, 'wb').write(base64.b64decode(g[0]['b64']))
        if SHOTS: import shutil; shutil.copy(out, os.path.join(SHOTS, 'files-7-obc-clean.png'))
        import subprocess
        rb = json.loads(subprocess.run(['node', os.path.join(ROOT, 'tests', 'e2e', 'readback.js'), out], capture_output=True, text=True, timeout=180).stdout)
        left = [w for w in ['ARIF', 'AHMAD', 'GHULAM', 'NABI', 'BHAT', 'SUNAR', 'SWARANKAR', 'GOLDSMITH', '35860', 'WARD 4'] if w in rb['text'].upper()]
        check('obc certificate: no name, caste or number readable in the clean copy', not left, left)
        check('obc certificate: QR code no longer readable', rb['qr'] is None, rb['qr'])
        check('obc certificate: ordinary text kept', 'GOVERNMENT OF SAMPLE STATE' in rb['text'].upper(), rb['text'][:200])
    else:
        check('obc certificate: clean copy uploaded', False, 'nothing received')

    # 16. Train ticket PDF: PNR and passenger names found; clean text has none of them
    reset(page); page.set_input_files('#pick', F['ticket']); t = wait_panel(page, 60)
    check('ticket: PNR and passenger names found', 'PNR or booking number' in t and 'Passenger name' in t, t[:300])
    click(page, 'clean'); g = wait_got(page, 1)
    body = base64.b64decode(g[0]['b64']).decode() if g else ''
    check('ticket: clean copy has no PNR or names', g and '2300800975' not in body and 'ARIF' not in body and 'SAMPLE PERSON' not in body and 'SAMPLE EXPRESS' in body, body[:300])

    check('no errors on the page', not [e for e in errors if 'unpiece' in e.lower() or 'reader' in e.lower()], errors[-5:])
    ctx.close()

passed = sum(1 for _, ok in results if ok)
print(f'\n{passed}/{len(results)} checks passed')
sys.exit(0 if passed == len(results) else 1)
