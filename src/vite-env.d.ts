/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_MONETAG_ZONE_ID?: string;
  readonly VITE_MONETAG_SCRIPT_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
