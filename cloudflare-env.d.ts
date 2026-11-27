declare namespace Cloudflare {
  interface Env {
    BLIST_AUTH_PROVIDER?: string;
    GOOGLE_CLIENT_ID?: string;
    GOOGLE_CLIENT_SECRET?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
