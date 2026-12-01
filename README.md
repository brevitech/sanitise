# Brevitech Sanitise — AI Based Classification Redactor

A 100% browser-only client-side document sanitisation web application hosted on GitHub Pages. Users upload PDF or DOCX documents alongside an independent Markdown sanitisation policy, review AI-detected entities, and export a permanently redacted, PDF.js-verified PDF + JSON audit report without any backend server or external document upload.

## Key Guarantees

- **Zero Server Upload:** Documents, extracted text, policy files, detections, and sanitised PDFs stay strictly inside browser memory and local browser cache.
- **Mandatory Nullify 68M Inference:** Runs `onnx/model.onnx` locally in a dedicated Web Worker using ONNX Runtime Web (WASM CPU default, WebGPU acceleration when available) with exact BIOES constrained Viterbi decoding and `detect()`-equivalent `PERSON` joining.
- **SHA256-Pinned Model Assets:** Downloads Nullify 68M from `brevitech/nullify-68m` (upstream `rbsriram/nullify-68m`), verifies SHA256 (`dc9be21937983956c55235af106ed56f0730ffe6218245c63d9c5325b78543f2` for `onnx/model.onnx`), and caches verified assets in IndexedDB & Cache Storage for offline reuse.
- **Independent Markdown Policy Engine:** Separates candidate entity detection from sanitisation rules (`REDACT`, `REVIEW`, `RETAIN`) parsed from any uploaded `.md` policy.
- **Permanent PDF Redaction + Verification:** Rasterizes pages & destroys redacted glyph pixels (`Flattened Visual-Safe PDF`) or rebuilds from already-sanitised text (`Clean Sanitised Text PDF` for DOCX / safe fallback), strips metadata, and re-extracts text with PDF.js to assert zero redacted strings remain.

## Local Development & Verification

```bash
npm install
npm test
npm run build
```

## Model Licence & Attribution

Nullify 68M is licensed under the Apache License, Version 2.0. See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).
