# Third-party code shipped in the extension

| Library | Use | License | Location |
|---|---|---|---|
| pdf.js 4.10.38 (Mozilla) | Reads text and pages of PDFs | Apache-2.0 | `extension/lib/pdf/` |
| Tesseract.js 5 + tesseract.js-core | Reads text in pictures and scanned PDFs (OCR) | Apache-2.0 | `extension/lib/ocr/` |
| jsQR 1.4 | Finds QR codes in pictures so they can be covered | Apache-2.0 | `extension/lib/qr/` |
| Tesseract English model (4.0.0_best_int) | OCR language data | Apache-2.0 | `extension/lib/ocr/lang/` |

All run on the device, inside the extension. None of them make network requests in Unpiece.
