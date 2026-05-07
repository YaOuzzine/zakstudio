# Brochure → Pixel-Perfect PDF (Playwright)

Renders `Brochure.html` and `Brochure AR.html` to A4 landscape PDFs using a headless Chromium browser — same engine as Chrome, so the output matches the preview exactly.

## One-time setup

```bash
cd pdf
npm install
npx playwright install chromium
```

## Generate PDFs

```bash
npm run build
```

Outputs (written to project root):
- `Brochure.pdf`
- `Brochure AR.pdf`

Both are A4 landscape, zero margins, background graphics ON, fonts fully loaded before capture.

## Build a single file

```bash
node brochure-to-pdf.js "../Brochure.html"
node brochure-to-pdf.js "../Brochure AR.html"
```

## Why this works when browser print doesn't

- `printBackground: true` is forced on — no user toggle needed
- `preferCSSPageSize: true` respects the `@page { size: A4 landscape }` rule in the HTML
- `waitUntil: 'networkidle'` + explicit `document.fonts.ready` wait ensures Google Fonts (Montserrat, Cairo, Tajawal) finish loading before capture
- Zero margins, zero scaling — the 297×210mm page fills the PDF edge-to-edge
