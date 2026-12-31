/**
 * Where your notes live. Both values are meant to be public: they only say which project to
 * talk to. What protects the notes is your password and the rules in supabase/schema.sql.
 */
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL ?? 'https://ngjboufjvbzedbpjsvmv.supabase.co';
export const SUPABASE_KEY: string = import.meta.env.VITE_SUPABASE_KEY ?? 'sb_publishable_UIP7y801cIRD03j9gSN6Pg_zq2PJzEf';
export const MAX_UPLOAD_MB = 50;
