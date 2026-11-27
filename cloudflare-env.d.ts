declare namespace Cloudflare {
  interface Env {
    BLIST_AUTH_PROVIDER?: string;
    GOOGLE_CLIENT_ID?: string;
    GOOGLE_CLIENT_SECRET?: string;
    BLIST_MAIL_PASSWORD?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
