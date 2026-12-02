/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

/** Injected at build time from package.json via vite.config.ts `define`. */
declare const __APP_VERSION__: string;

// The explicit browser ESM entry avoids the obsolete Node built-in of the same name.
declare module "punycode/punycode.es6.js" {
  export { decode } from "punycode";
}
