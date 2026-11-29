# Project conventions
- UI stays in src/ui; it must not import host or native modules.
- core and contracts are runtime independent; no React, Sketch, Node or Foundation imports.
- Host owns credentials, file paths, cancellation and upload state.
- Never log credentials, login bodies, cookies or request headers.
- Commands: npm run check; npm run package.
- Never edit dist directly. Do not add skpm or Node polyfills to the host runtime.
- Add meaningful tests for protocol boundaries, cancellation and selected-document integrity.
