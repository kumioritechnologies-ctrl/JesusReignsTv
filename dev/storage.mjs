// Minimal Supabase Storage API shim (enough for supabase-js storage-js v2).
// Files live on disk under .local/storage/<bucket>/<object path>; metadata in
// storage.objects. Every object/bucket operation runs as the caller's role
// (anon / authenticated / service_role from the JWT) with request.jwt.claims
// set, so storage RLS policies written for hosted Supabase are enforced.
//
// Implemented:
//   POST/PUT  /object/{bucket}/{path}               upload / update (x-upsert)
//   GET/HEAD  /object/public/{bucket}/{path}        public buckets, Range support
//   GET/HEAD  /object/authenticated/{bucket}/{path} RLS-checked download
//   GET/HEAD  /object/{bucket}/{path}               RLS-checked download (storage-js download())
//   POST      /object/sign/{bucket}/{path}          createSignedUrl
//   POST      /object/sign/{bucket}                 createSignedUrls
//   GET       /object/sign/{bucket}/{path}?token=   signed download
//   DELETE    /object/{bucket}  {prefixes:[...]}    remove
//   POST      /object/list/{bucket}                 list (one folder level)
//   GET       /bucket, GET /bucket/{id}, POST /bucket, DELETE /bucket/{id}
// Not implemented: image transformations (/render/image), resumable/TUS
// uploads, move/copy, signed upload URLs, bucket update/empty, S3 protocol,
// object info endpoint, version history.
import { createHmac, createHash, timingSafeEqual, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import pg from 'pg';

const b64url = (b) => Buffer.from(b).toString('base64url');

export function createStorageHandler({ jwtSecret, dbUrl, root, publicUrl, maxUploadBytes }) {
  const pool = new pg.Pool({ connectionString: dbUrl, max: 10 });
  pool.on('error', (e) => console.error('[storage] pg pool error', e.message));
  const rootDir = resolve(root);

  // ------------------------------------------------------------- jwt
  function verify(token) {
    const parts = (token ?? '').split('.');
    if (parts.length !== 3) return null;
    const expected = createHmac('sha256', jwtSecret).update(`${parts[0]}.${parts[1]}`).digest();
    const got = Buffer.from(parts[2], 'base64url');
    if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
    try {
      const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
      if (header.alg !== 'HS256') return null;
      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
      if (typeof claims.exp === 'number' && claims.exp < Date.now() / 1000) return null;
      return claims;
    } catch {
      return null;
    }
  }
  function sign(payload) {
    const h = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const p = b64url(JSON.stringify(payload));
    return `${h}.${p}.${createHmac('sha256', jwtSecret).update(`${h}.${p}`).digest('base64url')}`;
  }

  // ---------------------------------------------------------- helpers
  const err = (status, error, message) => ({
    status,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ statusCode: String(status), error, message }),
  });
  const ok = (data, status = 200) => ({ status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });

  function safeName(name) {
    if (!name || name.startsWith('/') || name.includes('\0')) return null;
    if (name.split('/').some((s) => s === '' || s === '.' || s === '..')) return null;
    return name;
  }
  function filePath(bucket, name) {
    const p = resolve(rootDir, bucket, name);
    if (!p.startsWith(rootDir + sep)) throw new Error('path escapes storage root');
    return p;
  }

  /** Run fn(client) in a transaction as the role in the JWT (like PostgREST). */
  async function asUser(claims, fn) {
    const role = claims.role;
    if (!['anon', 'authenticated', 'service_role'].includes(role)) {
      const e = new Error(`role "${role}" not allowed`);
      e.status = 403;
      throw e;
    }
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query(`set local role ${role}`);
      await client.query(
        `select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true),
                set_config('request.jwt.claim.role', $3, true), set_config('search_path', 'storage, public, extensions', true)`,
        [JSON.stringify(claims), claims.sub ?? '', role],
      );
      const out = await fn(client);
      await client.query('commit');
      return out;
    } catch (e) {
      await client.query('rollback').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  async function superQuery(sql, params) {
    return (await pool.query(sql, params)).rows;
  }

  function pgError(e) {
    if (e.status) return err(e.status, 'Unauthorized', e.message);
    if (e.code === '42501') return err(403, 'Unauthorized', 'new row violates row-level security policy');
    if (e.code === '23505') return err(409, 'Duplicate', 'The resource already exists');
    if (e.code === '23503') return err(404, 'Bucket not found', 'Bucket not found');
    console.error('[storage] db error', e);
    return err(500, 'internal', e.message);
  }

  async function readBody(req, limit) {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > limit) {
        const e = new Error('Payload too large');
        e.tooLarge = true;
        throw e;
      }
      chunks.push(c);
    }
    return Buffer.concat(chunks);
  }

  async function serveFile(req, bucket, row, url) {
    const path = filePath(bucket, row.name);
    let st;
    try {
      st = await stat(path);
    } catch {
      return err(404, 'not_found', 'Object not found');
    }
    const meta = row.metadata ?? {};
    const headers = {
      'content-type': meta.mimetype ?? 'application/octet-stream',
      'cache-control': `max-age=${meta.cacheControl?.replace(/^max-age=/, '') ?? '3600'}`,
      etag: meta.eTag ?? `"${st.size}-${st.mtimeMs}"`,
      'last-modified': new Date(st.mtimeMs).toUTCString(),
      'accept-ranges': 'bytes',
    };
    const dl = url.searchParams.get('download');
    if (dl !== null) {
      const fname = dl || row.name.split('/').pop();
      headers['content-disposition'] = `attachment; filename="${encodeURIComponent(fname)}"`;
    }
    const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : st.size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : st.size - 1;
      start = Math.max(0, start);
      end = Math.min(end, st.size - 1);
      if (start > end) return { status: 416, headers: { 'content-range': `bytes */${st.size}` }, body: '' };
      headers['content-range'] = `bytes ${start}-${end}/${st.size}`;
      headers['content-length'] = String(end - start + 1);
      return { status: 206, headers, stream: req.method === 'HEAD' ? null : createReadStream(path, { start, end }), body: '' };
    }
    headers['content-length'] = String(st.size);
    return { status: 200, headers, stream: req.method === 'HEAD' ? null : createReadStream(path), body: '' };
  }

  // ------------------------------------------------------------ ops
  async function upload(req, claims, bucketId, name, isUpdate) {
    const bucket = (await superQuery('select * from storage.buckets where id = $1', [bucketId]))[0];
    if (!bucket) return err(404, 'Bucket not found', 'Bucket not found');
    const limit = Math.min(maxUploadBytes, bucket.file_size_limit ? Number(bucket.file_size_limit) : Infinity);
    let raw;
    try {
      raw = await readBody(req, limit);
    } catch (e) {
      if (e.tooLarge) return err(413, 'Payload too large', 'The object exceeded the maximum allowed size');
      throw e;
    }
    let data = raw;
    let mimetype = req.headers['content-type'] ?? 'application/octet-stream';
    let cacheControl = req.headers['cache-control'] ?? 'max-age=3600';
    let userMetadata = null;
    if (mimetype.startsWith('multipart/form-data')) {
      const form = await new Request('http://local/', { method: 'POST', headers: { 'content-type': mimetype }, body: raw }).formData();
      let file = null;
      for (const [k, v] of form.entries()) {
        if (typeof v === 'object' && v !== null && 'arrayBuffer' in v) file = v;
        else if (k === 'cacheControl') cacheControl = `max-age=${v}`;
        else if (k === 'metadata') {
          try {
            userMetadata = JSON.parse(v);
          } catch { /* ignore */ }
        }
      }
      if (!file) return err(400, 'invalid_request', 'No file found in multipart body');
      data = Buffer.from(await file.arrayBuffer());
      mimetype = file.type || 'application/octet-stream';
    }
    if (req.headers['x-metadata']) {
      try {
        userMetadata = JSON.parse(Buffer.from(req.headers['x-metadata'], 'base64').toString());
      } catch { /* ignore */ }
    }
    mimetype = mimetype.split(';')[0].trim();
    if (bucket.allowed_mime_types?.length) {
      const allowed = bucket.allowed_mime_types.some((p) =>
        p.endsWith('/*') ? mimetype.startsWith(p.slice(0, -1)) : p === mimetype,
      );
      if (!allowed) return err(415, 'invalid_mime_type', `mime type ${mimetype} is not supported`);
    }
    const upsert = isUpdate || String(req.headers['x-upsert']).toLowerCase() === 'true';
    const eTag = `"${createHash('md5').update(data).digest('hex')}"`;
    const now = new Date().toISOString();
    const metadata = {
      eTag, size: data.length, mimetype, cacheControl, lastModified: now, contentLength: data.length, httpStatusCode: 200,
    };
    const owner = claims.role === 'authenticated' ? claims.sub ?? null : null;
    const target = filePath(bucketId, name);
    const tmp = `${target}.upload-${randomUUID()}`;
    await mkdir(dirname(target), { recursive: true });
    await writeFile(tmp, data);
    try {
      const row = await asUser(claims, async (c) => {
        let r;
        if (isUpdate) {
          r = await c.query(
            `update storage.objects set metadata = $3, user_metadata = $4, updated_at = now(), owner = coalesce($5::uuid, owner), owner_id = coalesce($6::text, owner_id)
              where bucket_id = $1 and name = $2 returning id`,
            [bucketId, name, metadata, userMetadata, owner, owner],
          );
          if (!r.rowCount) {
            const e = new Error('Object not found');
            e.status = 404;
            throw e;
          }
        } else if (upsert) {
          r = await c.query(
            `insert into storage.objects (bucket_id, name, owner, owner_id, metadata, user_metadata, version)
             values ($1, $2, $3::uuid, $6::text, $4, $5, gen_random_uuid()::text)
             on conflict (bucket_id, name) do update set metadata = excluded.metadata, user_metadata = excluded.user_metadata,
               owner = excluded.owner, owner_id = excluded.owner_id, updated_at = now(), version = excluded.version
             returning id`,
            [bucketId, name, owner, metadata, userMetadata, owner],
          );
        } else {
          r = await c.query(
            `insert into storage.objects (bucket_id, name, owner, owner_id, metadata, user_metadata, version)
             values ($1, $2, $3::uuid, $6::text, $4, $5, gen_random_uuid()::text) returning id`,
            [bucketId, name, owner, metadata, userMetadata, owner],
          );
        }
        return r.rows[0];
      });
      await rename(tmp, target);
      return ok({ Id: row.id, Key: `${bucketId}/${name}`, id: row.id, path: name, fullPath: `${bucketId}/${name}` });
    } catch (e) {
      await rm(tmp, { force: true });
      if (e.status === 404) return err(404, 'not_found', 'Object not found');
      return pgError(e);
    }
  }

  async function download(req, claims, bucketId, name, url) {
    const rows = await asUser(claims, async (c) =>
      (await c.query('select name, metadata from storage.objects where bucket_id = $1 and name = $2', [bucketId, name])).rows,
    );
    if (!rows.length) return err(404, 'not_found', 'Object not found');
    return serveFile(req, bucketId, rows[0], url);
  }

  async function publicDownload(req, bucketId, name, url) {
    const rows = await superQuery(
      `select o.name, o.metadata from storage.objects o join storage.buckets b on b.id = o.bucket_id
        where b.public and o.bucket_id = $1 and o.name = $2`,
      [bucketId, name],
    );
    if (!rows.length) return err(400, 'not_found', 'Object not found'); // hosted returns 400 here
    return serveFile(req, bucketId, rows[0], url);
  }

  async function createSigned(claims, bucketId, names, expiresIn) {
    const visible = await asUser(claims, async (c) =>
      (await c.query('select name from storage.objects where bucket_id = $1 and name = any($2)', [bucketId, names])).rows.map((r) => r.name),
    );
    const exp = Math.floor(Date.now() / 1000) + Number(expiresIn || 60);
    return names.map((n) => {
      if (!visible.includes(n)) return { path: n, error: 'Either the object does not exist or you do not have access to it', signedURL: null };
      const token = sign({ url: `${bucketId}/${n}`, iat: Math.floor(Date.now() / 1000), exp });
      return { path: n, error: null, signedURL: `/object/sign/${bucketId}/${n.split('/').map(encodeURIComponent).join('/')}?token=${token}` };
    });
  }

  async function signedDownload(req, bucketId, name, url) {
    const claims = verify(url.searchParams.get('token'));
    if (!claims || claims.url !== `${bucketId}/${name}`) return err(400, 'InvalidSignature', 'The signature is invalid or expired');
    const rows = await superQuery('select name, metadata from storage.objects where bucket_id = $1 and name = $2', [bucketId, name]);
    if (!rows.length) return err(400, 'not_found', 'Object not found');
    return serveFile(req, bucketId, rows[0], url);
  }

  async function remove(claims, bucketId, prefixes) {
    const deleted = await asUser(claims, async (c) =>
      (await c.query('delete from storage.objects where bucket_id = $1 and name = any($2) returning *', [bucketId, prefixes])).rows,
    );
    for (const r of deleted) await rm(filePath(bucketId, r.name), { force: true });
    return ok(deleted.map(({ path_tokens, ...r }) => ({ ...r, bucket_id: bucketId })));
  }

  async function list(claims, bucketId, body) {
    const prefix = (body.prefix ?? '').replace(/^\/+|\/+$/g, '');
    const like = prefix ? `${prefix}/` : '';
    const rows = await asUser(claims, async (c) =>
      (await c.query(
        `select id, name, updated_at, created_at, last_accessed_at, metadata from storage.objects
          where bucket_id = $1 and name like $2 || '%' order by name`,
        [bucketId, like.replace(/[%_\\]/g, '\\$&')],
      )).rows,
    );
    const seen = new Map();
    for (const r of rows) {
      const restName = r.name.slice(like.length);
      const slash = restName.indexOf('/');
      if (slash >= 0) {
        const folder = restName.slice(0, slash);
        if (!seen.has(folder)) seen.set(folder, { name: folder, id: null, updated_at: null, created_at: null, last_accessed_at: null, metadata: null });
      } else {
        seen.set(restName, { ...r, name: restName });
      }
    }
    let items = [...seen.values()];
    if (body.search) items = items.filter((i) => i.name.toLowerCase().includes(String(body.search).toLowerCase()));
    const sortBy = body.sortBy ?? { column: 'name', order: 'asc' };
    items.sort((a, b) => {
      const x = a[sortBy.column] ?? '';
      const y = b[sortBy.column] ?? '';
      return (x < y ? -1 : x > y ? 1 : 0) * (sortBy.order === 'desc' ? -1 : 1);
    });
    const offset = Number(body.offset ?? 0);
    return ok(items.slice(offset, offset + Number(body.limit ?? 100)));
  }

  // ---------------------------------------------------------- router
  return async function handle(req, path, url, authorization) {
    const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
    const method = req.method;
    const needClaims = () => {
      const c = verify(token);
      if (!c) {
        const e = new Error('invalid JWT');
        e.status = 400;
        throw e;
      }
      return c;
    };
    try {
      if (parts[0] === 'object') {
        if ((method === 'GET' || method === 'HEAD') && parts[1] === 'public') {
          const name = safeName(parts.slice(3).join('/'));
          return name ? publicDownload(req, parts[2], name, url) : err(400, 'invalid_key', 'Invalid key');
        }
        if ((method === 'GET' || method === 'HEAD') && parts[1] === 'sign') {
          const name = safeName(parts.slice(3).join('/'));
          return name ? signedDownload(req, parts[2], name, url) : err(400, 'invalid_key', 'Invalid key');
        }
        const claims = needClaims();
        if (method === 'POST' && parts[1] === 'sign') {
          const body = JSON.parse((await readBody(req, 1e6)).toString() || '{}');
          if (parts.length === 3) return ok(await createSigned(claims, parts[2], body.paths ?? [], body.expiresIn));
          const name = safeName(parts.slice(3).join('/'));
          if (!name) return err(400, 'invalid_key', 'Invalid key');
          const [r] = await createSigned(claims, parts[2], [name], body.expiresIn);
          return r.error ? err(400, 'not_found', r.error) : ok({ signedURL: r.signedURL });
        }
        if (method === 'POST' && parts[1] === 'list') {
          return list(claims, parts[2], JSON.parse((await readBody(req, 1e6)).toString() || '{}'));
        }
        if (method === 'DELETE' && parts.length === 2) {
          const body = JSON.parse((await readBody(req, 1e6)).toString() || '{}');
          return remove(claims, parts[1], body.prefixes ?? []);
        }
        if ((method === 'GET' || method === 'HEAD') && parts[1] === 'authenticated') {
          const name = safeName(parts.slice(3).join('/'));
          return name ? download(req, claims, parts[2], name, url) : err(400, 'invalid_key', 'Invalid key');
        }
        const bucket = parts[1];
        const name = safeName(parts.slice(2).join('/'));
        if (!bucket || !name) return err(400, 'invalid_key', 'Invalid key');
        if (method === 'POST') return upload(req, claims, bucket, name, false);
        if (method === 'PUT') return upload(req, claims, bucket, name, true);
        if (method === 'GET' || method === 'HEAD') return download(req, claims, bucket, name, url);
        return err(405, 'method_not_allowed', `${method} not supported by the local storage shim`);
      }
      if (parts[0] === 'bucket') {
        const claims = needClaims();
        if (method === 'GET' && parts.length === 1) {
          return ok(await asUser(claims, async (c) => (await c.query('select * from storage.buckets order by name')).rows));
        }
        if (method === 'GET' && parts.length === 2) {
          const rows = await asUser(claims, async (c) => (await c.query('select * from storage.buckets where id = $1', [parts[1]])).rows);
          return rows.length ? ok(rows[0]) : err(404, 'Bucket not found', 'Bucket not found');
        }
        if (method === 'POST' && parts.length === 1) {
          const b = JSON.parse((await readBody(req, 1e6)).toString() || '{}');
          await asUser(claims, (c) =>
            c.query(
              `insert into storage.buckets (id, name, owner, public, file_size_limit, allowed_mime_types)
               values ($1, $2, $3, $4, $5, $6)`,
              [b.id ?? b.name, b.name ?? b.id, claims.role === 'authenticated' ? claims.sub : null, !!b.public, b.file_size_limit ?? null, b.allowed_mime_types ?? null],
            ),
          );
          return ok({ name: b.name ?? b.id });
        }
        if (method === 'DELETE' && parts.length === 2) {
          const n = await asUser(claims, async (c) => {
            const cnt = (await c.query('select count(*)::int n from storage.objects where bucket_id = $1', [parts[1]])).rows[0].n;
            if (cnt) {
              const e = new Error('Bucket not empty');
              e.notEmpty = true;
              throw e;
            }
            return (await c.query('delete from storage.buckets where id = $1', [parts[1]])).rowCount;
          }).catch((e) => {
            if (e.notEmpty) return -1;
            throw e;
          });
          if (n === -1) return err(409, 'InvalidRequest', 'The bucket you tried to delete is not empty');
          if (!n) return err(404, 'Bucket not found', 'Bucket not found');
          await rm(join(rootDir, parts[1]), { recursive: true, force: true });
          return ok({ message: 'Successfully deleted' });
        }
      }
      return err(404, 'not_found', `${method} /storage/v1${path} is not implemented by the local storage shim (see dev/README.md)`);
    } catch (e) {
      if (e instanceof SyntaxError) return err(400, 'invalid_json', e.message);
      return pgError(e);
    }
  };
}

export { createStorageHandler as default };
