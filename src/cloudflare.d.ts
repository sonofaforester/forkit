declare module 'cloudflare:workers' {
  export const env: {
    HYPERDRIVE?: { connectionString: string };
    SUPABASE_URL?: string;
    SUPABASE_PUBLISHABLE_KEY?: string;
    DATABASE_URL?: string;
    INSTACART_API_KEY?: string;
    GEMINI_API_KEY?: string;
  };
}
