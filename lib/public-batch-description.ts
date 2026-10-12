// Only already-published safe catalogue display fields are used for
// the non-personal Batch Description tab. Ambiguous IDs and incomplete
// descriptions fall back to the original authenticated/public Worker API.
const ID = /^[a-zA-Z0-9_-]{6,128}$/;
type PublicRow = Record<string, unknown>;
const val = (v: unknown,max=8000) => typeof v === "string" ? v.trim().slice(0,max) : "";

export function staticBatchDescription(items: unknown, batchId: string) {
  if (!ID.test(batchId) || !Array.isArray(items)) return null;
  const matched = items.filter(v => v && typeof v==="object" && !Array.isArray(v) &&
    ((v as PublicRow).id===batchId || (v as PublicRow).batchId===batchId)) as PublicRow[];
  if (matched.length !== 1) return null;
  const r=matched[0];
  const name=val(r.name,220), description=val(r.description);
  if (!name || !description) return null;
  // Explicit projection rejects tokens, passwords, personal state, file URLs.
  const data: PublicRow = { name, title:name, description, shortDescription:description };
  for (const k of ["id","batchId"]) {
    if (r[k] === batchId) data[k] = batchId;
  }
  for (const k of ["language","start_date","end_date"]) {
    const s=val(r[k],100);
    if(s)data[k]=s;
  }
  return { success:true, batchId, data, source:"pwmax-static-public-catalogue-v1" };
}
