import { resolve } from "node:path";

// Supabase's managed pooler uses its own CA. Scope trust to this connection.
// https://supabase-downloads.s3.ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt
const key = process.env.DATABASE_URL ? "DATABASE_URL" : "POSTGRES_URL";
const value = process.env[key];
if (value && URL.canParse(value)) {
  const url = new URL(value);
  if (
    ["postgres:", "postgresql:"].includes(url.protocol) &&
    url.hostname.endsWith(".pooler.supabase.com") &&
    !url.searchParams.has("sslrootcert")
  ) {
    url.searchParams.set("sslrootcert", resolve("certs/supabase-ca.crt"));
    url.searchParams.set("sslmode", "verify-full");
    process.env[key] = url.href;
  }
}
