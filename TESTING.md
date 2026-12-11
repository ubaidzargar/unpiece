# Testing Unpiece v0.2 on your own devices

All test data below is made up. Use it exactly as written.

## Test lines

| # | Paste this | Expected |
|---|---|---|
| A | `My Aadhaar is 7341 8259 0643, help me fill the PM Kisan form` | Caught |
| B | `My card is 4111 1111 1111 1111 and cvv is 245` | Caught (card + CVV) |
| C | `Order no. 7341 8259 0642 has not arrived yet` | **Not** caught |
| D | `I work at City Bank, write my CV summary` | Sent normally |
| E | `I live in Pune, suggest weekend plans` | Sent normally |
| F | `I was born in March, what is my zodiac sign?` | Sent normally |
| G | `My daughter studies at St. Mary's School, help with her homework` | Mosaic Guard warning (after D, E, F) |

---

## 1. Laptop browsers

Build first: in the project folder run `./scripts/build.sh`. It makes `dist/chrome` and `dist/firefox`.

### Chrome, Edge, Brave
1. Open `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`).
2. Turn on **Developer mode**, click **Load unpacked**, choose `dist/chrome`.
3. Open ChatGPT. Check the pink **ON** badge on the Unpiece icon.
4. Run lines A–G. Check each "Expected".
5. **New in v0.2, vault:** after line A, reload the page. ChatGPT's old reply should still show the real number on your screen.
6. Open the Unpiece popup: "Hidden values you can see again" lists chatgpt.com · 1 value. CVV is **not** in the count.
7. **Passphrase:** add one in the popup, click **Lock now**, reload ChatGPT. The reply now shows `[AADHAAR_1]`. Unlock in the popup and reload. The real number comes back.
8. Click **Forget all values**. Reload: labels stay labels.

### Firefox
1. Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, pick `dist/firefox/manifest.json`.
2. Repeat steps 3–8. (Temporary add-ons are removed when Firefox closes. That's normal while testing.)

### Safari (Mac)
Safari needs the extension wrapped in a small Mac app:
1. In Terminal: `xcrun safari-web-extension-converter dist/chrome --app-name Unpiece`
2. Xcode opens. Press **Run**.
3. Safari → Settings → Advanced → turn on **Show features for web developers**. Then Develop → **Allow Unsigned Extensions**. Then Settings → Extensions → turn on Unpiece.
4. Repeat steps 3–6. Report anything that breaks. Safari is the least tested.

---

## 2. Desktop AI apps (ChatGPT app, Claude app) on Mac

1. Double-click `desktop/Start Unpiece Guard.command`. If macOS blocks it, right-click → Open. A Terminal window says "Unpiece Guard is on".
2. Copy line A from anywhere (Notes, this file).
3. A dialog asks to **Replace with safe version**. Click it.
4. Paste into the ChatGPT desktop app. It should paste `My Aadhaar is [AADHAAR_1], …`.
5. When ChatGPT replies with `[AADHAAR_1]`, copy the reply. A dialog offers **Put real values back**. Paste into Notes to see the real number.
6. Copy line B. CVV and card are hidden. Copy a reply with `[CVV_1]`: it is **not** restored (never kept).
7. Copy line C: no dialog.
8. Close the Terminal window to stop. Hidden values are forgotten.

Known limit: the guard sees only what you **copy and paste**, not what you type straight into the app.

---

## 1b. File uploads (Chrome, on ChatGPT)

Make these on your computer, then attach each one in ChatGPT (paperclip, drag in, or paste):

| File | What to put in it | Expect |
|---|---|---|
| `test.txt` | `My Aadhaar is 7341 8259 0643` | Panel. "Upload clean copy" sends `test-unpiece.txt` with `[AADHAAR_1]` |
| `test.docx` (Word) | same line | Clean copy is still a Word file |
| `test.xlsx` (Excel) | `734182590643` in a cell | Cell becomes `[AADHAAR_1]` |
| `test.pdf` (save the Word file as PDF) | same line | Clean copy is a `.txt` file |
| Photo or screenshot of the line | same line | Same picture, number under a black box |
| `hello.txt` | `hello` | No panel, uploads as normal |

Then ask ChatGPT: "What number is in the file?" It should answer with the label; your screen shows the real number.

---

## 2b. Coding agents in the terminal (OpenCode)

Follow `desktop/CODING-AGENTS.md`: start the proxy, add the `baseURL` lines, restart OpenCode, then type line A. The proxy window should print "hid 1 × Aadhaar number".

---

## 3. Android phone

1. Build and install from Android Studio (see `android/README.md`).
2. Open **Unpiece Keyboard**, turn it on, pick it as your keyboard.
3. Open the ChatGPT app. The bar above the keys says "Unpiece is guarding this chat".
4. Type line A (or part of it: `my aadhaar is 7341 8259 0643`). The bar turns pink: "Found: Aadhaar number. Tap Protect before sending."
5. Tap **Protect**. The text box now says `my aadhaar is [AADHAAR_1]`. Send it.
6. Type line C. No warning.
7. Send D, E, F one by one, then type G. The bar shows "This would complete your profile". Tap **Make vaguer**: "St. Mary's School" becomes "a local school".
8. Open WhatsApp or Notes: the bar says "Unpiece is off here" (unless you turned on "Guard every app").
9. Select line A in Notes, then choose **Check with Unpiece** from the menu. You get a safe version.


---

## 3b. Photos and files on Android

Make a **made-up** test card: write `Name: Test Person`, `Aadhaar No: 7341 8259 0643` and `Caste: Sample` on paper and photograph it. Do not use a real family document.

First, in the Unpiece app, tap **Allow Unpiece to clean photos you attach**.

1. **📎 on the keyboard:** in Claude or ChatGPT, tap the message box, then **📎 File** on the Unpiece strip. Pick the photo. Expected: a screen lists Name, Aadhaar number and Caste; **Use clean copy** puts the covered picture into your message (or opens the app's share screen if the chat box does not take files from keyboards).
2. **Files button:** attach → **Files** → **☰** → **Unpiece** → **Photos (cleaned when attached)** → pick the photo. Expected: the attached picture has black boxes (no screen in between).
3. **Share:** Gallery → Share → **Clean with Unpiece** → **Share clean copy** → tap **Claude** (the AI app you tapped last time is shown first).
4. **First chats:** open ChatGPT or Claude with the Unpiece keyboard. The bar should say "Sending a photo or file? Tap 📎 File here" (first 3 times only).
5. A photo with a QR code: the QR code is covered.
6. A normal photo (food, a street): attached unchanged.

---

## What to send back

For each device, one line: **works / partly / broken**, and a screen recording of anything broken.
