// tests/fake-models.mjs — a tiny in-memory stand-in for a mongoose model
// (equality queries, $set, upsert), for libs that take their models as
// arguments. Not a database: the real ones are tested on GitHub.
import crypto from "node:crypto";

// A tiny stand-in for a mongoose model: equality queries, $set, upsert.
export function fakeModel({ unique = [] } = {}) {
  const rows = [];
  let n = 0;
  // Dotted paths ("messages.offers") and the few operators the libs use.
  // Through an array, as Mongo does: "team.userId" reads every member's.
  const get = (r, k) => k.split(".").reduce((o, p) => (o == null ? undefined : Array.isArray(o) && !/^\d+$/.test(p) ? o.map((e) => (e == null ? undefined : e[p])) : o[p]), r);
  const eq = (x, v) => (v === null ? x == null : String(x) === String(v));
  const test1 = (x, v) => {
    // An array field matches a plain value it holds ({ members: id }).
    if (Array.isArray(x) && !Array.isArray(v) && !(v && typeof v === "object" && !(v instanceof Date) && Object.keys(v).some((k) => k.startsWith("$")))) return x.some((y) => eq(y, v));
    if (Array.isArray(x) && v && typeof v === "object" && Array.isArray(v.$in)) return x.some((y) => v.$in.some((w) => eq(y, w)));
    if (v && typeof v === "object" && !(v instanceof Date) && !Array.isArray(v) && Object.keys(v).some((k) => k.startsWith("$"))) {
      return Object.entries(v).every(([op, w]) => {
        if (op === "$in") return w.some((y) => eq(x, y));
        if (op === "$nin") return !w.some((y) => eq(x, y));
        if (op === "$ne") return !eq(x, w);
        if (op === "$gte") return x != null && x >= w;
        if (op === "$gt") return x != null && x > w;
        if (op === "$lt") return x != null && x < w;
        throw new Error("fake: " + op);
      });
    }
    return eq(x, v);
  };
  // $expr: the arithmetic the libs use ($add, $lte, $gte, $and, "$field").
  const ev = (x, r) => {
    if (typeof x === "string" && x.startsWith("$")) return Number(get(r, x.slice(1))) || 0;
    if (x && typeof x === "object" && !Array.isArray(x)) {
      const [[op, args]] = Object.entries(x);
      const v = (Array.isArray(args) ? args : [args]).map((a) => ev(a, r));
      if (op === "$add") return v.reduce((s, y) => s + y, 0);
      if (op === "$subtract") return v[0] - v[1];
      if (op === "$lte") return v[0] <= v[1];
      if (op === "$gte") return v[0] >= v[1];
      if (op === "$and") return v.every(Boolean);
      throw new Error("fake: " + op);
    }
    return x;
  };
  const match = (r, q) => Object.entries(q || {}).every(([k, v]) => (k === "$or" ? v.some((sub) => match(r, sub)) : k === "$expr" ? Boolean(ev(v, r)) : test1(get(r, k), v)));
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
  const setPath = (r, k, v) => { const parts = k.split("."); let o = r; for (const p of parts.slice(0, -1)) { if (o[p] == null || typeof o[p] !== "object") o[p] = {}; o = o[p]; } o[parts[parts.length - 1]] = v; };
  const apply = (r, u) => {
    for (const [k, v] of Object.entries((u && u.$set) || {})) setPath(r, k, v);
    for (const [k, v] of Object.entries((u && u.$inc) || {})) setPath(r, k, (Number(get(r, k)) || 0) + v);
    r.updatedAt = new Date(Date.now() + n++);
  };
  return {
    rows,
    async create(doc, opts) {
      // Model.create([docs], { session }) as well as Model.create(doc).
      if (Array.isArray(doc)) { const out = []; for (const d of doc) out.push(await this.create(d, opts)); return out; }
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
      if (!r && opts.upsert) {
        const plain = Object.fromEntries(Object.entries(q).filter(([k, v]) => !k.startsWith("$") && !(v && typeof v === "object" && !(v instanceof Date) && Object.keys(v).some((x) => x.startsWith("$")))));
        for (const keys of unique) if (rows.some((x) => keys.every((k) => String(x[k]) === String(plain[k])))) throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
        r = { _id: crypto.randomBytes(12).toString("hex"), createdAt: new Date(), ...plain }; rows.push(r);
      }
      if (!r) return null;
      apply(r, u);
      return { ...r };
    },
    async updateMany(q, u) { const hit = rows.filter((x) => match(x, q)); hit.forEach((r) => apply(r, u)); return { matchedCount: hit.length }; },
    async updateOne(q, u) { const r = rows.find((x) => match(x, q)); if (r) apply(r, u); return { matchedCount: r ? 1 : 0 }; },
    async deleteOne(q) { const i = rows.findIndex((r) => match(r, q)); if (i >= 0) rows.splice(i, 1); },
    async deleteMany(q) { for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i], q)) rows.splice(i, 1); },
  };
}

