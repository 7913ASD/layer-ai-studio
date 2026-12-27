declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    DEEPSEEK_API_KEY?: string;
    DEEPSEEK_MODEL?: string;
    LAYER_DAILY_LIMIT?: string;
    LAYER_TOTAL_LIMIT?: string;
  }
}
