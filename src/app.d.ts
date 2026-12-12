import type { SupabaseClient, User } from '@supabase/supabase-js';

declare global {
  namespace App {
    interface Locals {
      supabase: SupabaseClient | null;
      getVerifiedUser(): Promise<User | null>;
    }
    interface Platform {
      env: {
        HYPERDRIVE?: { connectionString: string };
        SUPABASE_URL?: string;
        SUPABASE_PUBLISHABLE_KEY?: string;
        DATABASE_URL?: string;
        INSTACART_API_KEY?: string;
      };
    }
  }
}

export {};
