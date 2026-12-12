import type { SupabaseClient, User } from '@supabase/supabase-js';

declare global {
  namespace App {
    interface Locals {
      supabase: SupabaseClient | null;
      getVerifiedUser(): Promise<User | null>;
    }
  }
}

export {};
