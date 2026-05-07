/**
 * Register an HTML template as a product in Supabase.
 *
 * Usage:
 *   pnpm exec tsx --env-file=.env.local scripts/register-template.ts \
 *     <slug> <path-to-html> [--name "Display Name"] [--description "..."]
 *
 * Re-running with the same slug updates the row (upsert on slug).
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { parseTemplate } from "../src/lib/templates/parse";

function parseFlags(tokens: string[]): { name?: string; description?: string } {
  const out: { name?: string; description?: string } = {};
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "--name") out.name = tokens[++i];
    else if (t === "--description") out.description = tokens[++i];
    else throw new Error(`Unknown flag: ${t}`);
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length < 2) {
    console.error(
      'Usage: pnpm exec tsx --env-file=.env.local scripts/register-template.ts <slug> <path-to-html> [--name "..."] [--description "..."]',
    );
    process.exit(1);
  }

  const [slug, htmlPath, ...rest] = args;
  const flags = parseFlags(rest);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY");
    process.exit(1);
  }

  const html = readFileSync(resolve(htmlPath), "utf8");

  console.log(`→ parsing ${htmlPath}`);
  const schema = parseTemplate(html);

  const totalFields = schema.groups.reduce((n, g) => n + g.fields.length, 0);
  console.log(`  ${schema.groups.length} group(s), ${totalFields} top-level field(s)`);
  for (const group of schema.groups) {
    console.log(`    [${group.name}]`);
    for (const f of group.fields) {
      if (f.type === "list") {
        console.log(`      • ${f.key} (list of ${f.itemFields.length} fields)`);
      } else {
        console.log(`      • ${f.key} (${f.type})`);
      }
    }
  }

  const supabase = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  console.log(`→ upserting product "${slug}"`);
  const { data, error } = await supabase
    .from("products")
    .upsert(
      {
        slug,
        name: flags.name ?? slug,
        description: flags.description ?? null,
        template_key: slug,
        editable_schema: schema,
        active: true,
      },
      { onConflict: "slug" },
    )
    .select("id, slug, name")
    .single();

  if (error) {
    console.error("upsert failed:", error);
    process.exit(1);
  }

  console.log(`✓ ${data.slug} (${data.id})`);
}

main();
