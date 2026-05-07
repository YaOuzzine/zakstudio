import { notFound } from "next/navigation";
import { createAdminClient } from "@/utils/supabase/admin";
import type { DocumentData, EditableSchema } from "@/lib/templates/types";
import Editor from "./Editor";

export const dynamic = "force-dynamic";

export default async function EditorPage({
  params,
}: {
  params: Promise<{ purchaseId: string }>;
}) {
  const { purchaseId } = await params;
  const supabase = createAdminClient();

  const { data: purchase, error: purchaseErr } = await supabase
    .from("purchases")
    .select("id, product_id, buyer_email")
    .eq("id", purchaseId)
    .maybeSingle();

  if (purchaseErr) throw new Error(purchaseErr.message);
  if (!purchase) notFound();

  const { data: product, error: productErr } = await supabase
    .from("products")
    .select("id, name, slug, editable_schema")
    .eq("id", purchase.product_id)
    .single();
  if (productErr || !product) throw new Error(productErr?.message ?? "product missing");

  const { data: document, error: docErr } = await supabase
    .from("documents")
    .select("data")
    .eq("purchase_id", purchase.id)
    .maybeSingle();
  if (docErr) throw new Error(docErr.message);

  const schema = product.editable_schema as EditableSchema;
  const initialData = (document?.data ?? {}) as DocumentData;

  return (
    <Editor
      purchaseId={purchase.id}
      productName={product.name}
      buyerEmail={purchase.buyer_email}
      schema={schema}
      initialData={initialData}
    />
  );
}
