# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.

## Offline field collection

The production app shell and its JavaScript/CSS assets are cached by a service worker after it has been opened online. API responses are never cached. The last signed-in username is kept locally only to identify that user's encrypted drafts; no credential or auth token is stored. In an interview, choose **Enable protected offline saving** and create a passphrase of at least 12 characters before working offline. The browser encrypts each draft with AES-GCM using a key derived with PBKDF2; the passphrase and key are not persisted or sent to the server. After a reload, enter the same passphrase to unlock the draft. Keep it safe because lost passphrases cannot be recovered. Drafts are removed after a successful sync; conflicting completed interviews are retained locally and surfaced for review.

Offline drafts currently support interviews that were created and opened while online; creating households and starting new interviews still requires a connection. Offline creation and supervisor monitoring/review remain Phase 3 work.
