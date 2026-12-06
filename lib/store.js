// Tiny document store on top of one D1 table: docs(col, id, data, updated_at, updated_by)
export const COLLECTIONS = new Set(["sids", "activities", "meta", "figures"]);
export const ID_RE = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;
export const MAX_BYTES = 900 * 1024; // a monthly figures table (e.g. the invoice report) can be a few hundred KB

export async function listDocs(db, col) {
  const { results } = await db.prepare("SELECT id, data FROM docs WHERE col = ?1").bind(col).all();
  return results.map((r) => ({ id: r.id, data: JSON.parse(r.data) }));
}
export async function getDoc(db, col, id) {
  const r = await db.prepare("SELECT data FROM docs WHERE col = ?1 AND id = ?2").bind(col, id).first();
  return r ? JSON.parse(r.data) : null;
}
export function putStmt(db, col, id, data, user) {
  return db
    .prepare(
      "INSERT INTO docs (col, id, data, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5) " +
        "ON CONFLICT(col, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by"
    )
    .bind(col, id, JSON.stringify(data), new Date().toISOString(), user || null);
}
export async function deleteDoc(db, col, id) {
  await db.prepare("DELETE FROM docs WHERE col = ?1 AND id = ?2").bind(col, id).run();
}
export function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
