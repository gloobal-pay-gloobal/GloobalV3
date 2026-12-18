// tests/fake-models.mjs — a tiny in-memory stand-in for a mongoose model
// (equality queries, $set, upsert), for libs that take their models as
// arguments. Not a database: the real ones are tested on GitHub.
import crypto from "node:crypto";

// A tiny stand-in for a mongoose model: equality queries, $set, upsert.
export function fakeModel({ unique = [] } = {}) {
  const rows = [];
  let n = 0;
  const match = (r, q) => Object.entries(q || {}).every(([k, v]) => (v === null ? r[k] == null : String(r[k]) === String(v)));
  const chain = (list) => {
    let out = list.slice();
    const c = {
      sort(spec) { const [[k, d]] = Object.entries(spec); out.sort((a, b) => ((a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * d)); return c; },
      limit(k) { out = out.slice(0, k); return c; },
      select() { return c; },
      lean() { return Promise.resolve(out.map((r) => ({ ...r }))); },
      then(f, g) { return c.lean().then(f, g); },
    };
    return c;
  };
  const single = (r) => ({ select() { return this; }, lean: () => Promise.resolve(r ? { ...r } : null), then(f, g) { return this.lean().then(f, g); } });
  const apply = (r, u) => { Object.assign(r, (u && u.$set) || {}); r.updatedAt = new Date(Date.now() + n++); };
  return {
    rows,
    async create(doc) {
      if (doc.clientId && rows.some((r) => r.clientId === doc.clientId && "secretHash" in doc)) throw new Error("dup");
      // Like a unique index: an E11000 when every listed field matches a row.
      for (const keys of unique) if (rows.some((r) => keys.every((k) => String(r[k]) === String(doc[k])))) throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
      const r = { _id: crypto.randomBytes(12).toString("hex"), createdAt: new Date(Date.now() + n++), ...doc };
      rows.push(r);
      return { ...r, toObject: () => ({ ...r }) };
    },
    findOne: (q) => single(rows.find((r) => match(r, q))),
    findById: (id) => single(rows.find((r) => String(r._id) === String(id))),
    find: (q) => chain(rows.filter((r) => match(r, q))),
    async countDocuments(q) { return rows.filter((r) => match(r, q)).length; },
    async findOneAndUpdate(q, u, opts = {}) {
      let r = rows.find((x) => match(x, q));
      if (!r && opts.upsert) { r = { _id: crypto.randomBytes(12).toString("hex"), createdAt: new Date(), ...q }; rows.push(r); }
      if (!r) return null;
      apply(r, u);
      return { ...r };
    },
    async updateOne(q, u) { const r = rows.find((x) => match(x, q)); if (r) apply(r, u); return { matchedCount: r ? 1 : 0 }; },
    async deleteOne(q) { const i = rows.findIndex((r) => match(r, q)); if (i >= 0) rows.splice(i, 1); },
    async deleteMany(q) { for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i], q)) rows.splice(i, 1); },
  };
}

