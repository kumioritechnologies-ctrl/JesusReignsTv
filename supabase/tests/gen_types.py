#!/usr/bin/env python3
"""
Generate src/integrations/supabase/types.ts from a migrated database, in the
same shape `supabase gen types typescript` produces (Tables Row/Insert/Update/
Relationships, Views, Functions Args/Returns(/SetofOptions), Enums,
CompositeTypes, helper types, Constants).

  python3 supabase/tests/gen_types.py --write    # regenerate the file
  python3 supabase/tests/gen_types.py --check    # exit 1 if the file is stale

Connection defaults match supabase/tests/run.sh (run it with KEEP_RUNNING=1
first). On hosted Supabase prefer the official CLI; output is equivalent.
Only the standard library is used; the catalog is read through psql.
"""
import argparse
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(ROOT, "src", "integrations", "supabase", "types.ts")
POSTGREST_VERSION = "13"

CATALOG_SQL = r"""
with rels as (
  select c.oid, c.relname, c.relkind
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
),
cols as (
  select r.relname, a.attname, a.attnum, a.attnotnull, a.atthasdef, a.attidentity, a.attgenerated,
         t.typname, t.typtype, et.typname as elem_typname, et.typtype as elem_typtype,
         coalesce(ic.is_updatable, 'NO') as is_updatable
  from rels r
  join pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
  join pg_type t on t.oid = a.atttypid
  left join pg_type et on et.oid = t.typelem and t.typcategory = 'A'
  left join information_schema.columns ic
    on ic.table_schema = 'public' and ic.table_name = r.relname and ic.column_name = a.attname
),
fks as (
  select con.conname, src.relname as src, tgt.relname as tgt, tn.nspname as tgt_schema,
         (select array_agg(a.attname order by k.ord) from unnest(con.conkey) with ordinality k(attnum, ord)
            join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum) as cols,
         (select array_agg(a.attname order by k.ord) from unnest(con.confkey) with ordinality k(attnum, ord)
            join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.attnum) as refcols,
         exists (select 1 from pg_index i where i.indrelid = con.conrelid and i.indisunique and i.indpred is null
                 and (select array_agg(x order by x) from unnest(i.indkey::int2[]) x)
                   = (select array_agg(x order by x) from unnest(con.conkey) x)) as one_to_one
  from pg_constraint con
  join pg_class src on src.oid = con.conrelid
  join pg_namespace sn on sn.oid = src.relnamespace
  join pg_class tgt on tgt.oid = con.confrelid
  join pg_namespace tn on tn.oid = tgt.relnamespace
  where con.contype = 'f' and sn.nspname = 'public'
),
enums as (
  select t.typname, array_agg(e.enumlabel order by e.enumsortorder) as labels
  from pg_type t join pg_namespace n on n.oid = t.typnamespace join pg_enum e on e.enumtypid = t.oid
  where n.nspname = 'public' group by t.typname
),
funcs as (
  select p.proname, p.proretset, rt.typname as ret_typname, rt.typtype as ret_typtype,
         ret_et.typname as ret_elem_typname, ret_et.typtype as ret_elem_typtype,
         rrel.relname as ret_relname,
         p.pronargdefaults, p.proargnames, p.proargmodes::text[] as modes,
         (select array_agg(t.typname order by o) from unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) with ordinality x(oid, o)
            join pg_type t on t.oid = x.oid) as argtypes,
         (select array_agg(t.typtype::text order by o) from unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) with ordinality x(oid, o)
            join pg_type t on t.oid = x.oid) as argtyptypes,
         (select array_agg(coalesce(et.typname, '') order by o) from unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) with ordinality x(oid, o)
            join pg_type t on t.oid = x.oid left join pg_type et on et.oid = t.typelem and t.typcategory = 'A') as argelems,
         (select array_agg(coalesce(et.typtype::text, '') order by o) from unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) with ordinality x(oid, o)
            join pg_type t on t.oid = x.oid left join pg_type et on et.oid = t.typelem and t.typcategory = 'A') as argelemtyptypes
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  join pg_type rt on rt.oid = p.prorettype
  left join pg_type ret_et on ret_et.oid = rt.typelem and rt.typcategory = 'A'
  left join pg_class rrel on rrel.oid = rt.typrelid and rt.typtype = 'c'
  where n.nspname = 'public' and p.prokind = 'f' and rt.typname not in ('trigger', 'event_trigger')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
)
select json_build_object(
  'rels',  (select json_agg(json_build_object('name', relname, 'kind', relkind) order by relname) from rels),
  'cols',  (select json_agg(row_to_json(cols) order by relname, attname) from cols),
  'fks',   (select coalesce(json_agg(row_to_json(fks) order by src, conname), '[]') from fks),
  'enums', (select coalesce(json_agg(row_to_json(enums) order by typname), '[]') from enums),
  'funcs', (select coalesce(json_agg(row_to_json(funcs) order by proname), '[]') from funcs)
)
"""

STRING_TYPES = {"text", "varchar", "bpchar", "char", "uuid", "date", "time", "timetz", "timestamp",
                "timestamptz", "interval", "citext", "bytea", "inet", "cidr", "macaddr", "name"}
NUMBER_TYPES = {"int2", "int4", "int8", "float4", "float8", "numeric", "oid"}


def base_ts(typname, typtype):
    if typtype == "e":
        return f'Database["public"]["Enums"]["{typname}"]'
    if typname == "bool":
        return "boolean"
    if typname in NUMBER_TYPES:
        return "number"
    if typname in ("json", "jsonb"):
        return "Json"
    if typname in STRING_TYPES:
        return "string"
    if typname == "void":
        return "undefined"
    return "unknown"


def col_ts(typname, typtype, elem, elemtyptype):
    if elem:
        return base_ts(elem, elemtyptype) + "[]"
    return base_ts(typname, typtype)


def key(name):
    return name if name.replace("_", "a").isalnum() and not name[0].isdigit() else json.dumps(name)


def load_catalog(args):
    env = dict(os.environ)
    cmd = ["psql", "-X", "-q", "-tA", "-v", "ON_ERROR_STOP=1", "-h", args.host, "-p", str(args.port),
           "-U", args.user, "-d", args.db, "-c", CATALOG_SQL]
    if os.geteuid() == 0 and args.user == "postgres":
        cmd = ["runuser", "-u", "postgres", "--"] + cmd
    out = subprocess.run(cmd, check=True, capture_output=True, text=True, env=env).stdout
    return json.loads(out)


def render(cat):
    rels = cat["rels"]
    cols_by = {}
    for c in cat["cols"]:
        cols_by.setdefault(c["relname"], []).append(c)
    fks_by = {}
    for f in cat["fks"]:
        fks_by.setdefault(f["src"], []).append(f)
    rowtypes = {}

    def row_fields(rel, view):
        fields = []
        for c in sorted(cols_by.get(rel, []), key=lambda c: c["attname"]):
            t = col_ts(c["typname"], c["typtype"], c["elem_typname"], c["elem_typtype"])
            nullable = view or not c["attnotnull"]
            fields.append((c["attname"], t + (" | null" if nullable else "")))
        return fields

    L = []
    w = L.append
    w("// =============================================================================")
    w("// GENERATED FILE — do not edit by hand.")
    w("// Source of truth: supabase/migrations/*.sql. Regenerate with")
    w("//   KEEP_RUNNING=1 supabase/tests/run.sh && python3 supabase/tests/gen_types.py --write")
    w("// (or `supabase gen types typescript` against a project with the migrations).")
    w("// supabase/tests/run.sh fails if this file is out of date.")
    w("// =============================================================================")
    w("")
    w("export type Json =")
    w("  | string")
    w("  | number")
    w("  | boolean")
    w("  | null")
    w("  | { [key: string]: Json | undefined }")
    w("  | Json[]")
    w("")
    w("export type Database = {")
    w("  // Allows to automatically instantiate createClient with right options")
    w("  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)")
    w("  __InternalSupabase: {")
    w(f'    PostgrestVersion: "{POSTGREST_VERSION}"')
    w("  }")
    w("  public: {")

    def emit_relation(rel, view):
        cols = sorted(cols_by.get(rel["name"], []), key=lambda c: c["attname"])
        fields = row_fields(rel["name"], view)
        rowtypes[rel["name"]] = fields
        w(f"      {key(rel['name'])}: {{")
        w("        Row: {")
        for n, t in fields:
            w(f"          {key(n)}: {t}")
        w("        }")
        updatable = (not view) or any(c["is_updatable"] == "YES" for c in cols)
        if updatable:
            for section in ("Insert", "Update"):
                w(f"        {section}: {{")
                for c in cols:
                    if view and c["is_updatable"] != "YES":
                        continue
                    t = col_ts(c["typname"], c["typtype"], c["elem_typname"], c["elem_typtype"])
                    nullable = view or not c["attnotnull"]
                    if c["attgenerated"] == "s" or c["attidentity"] == "a":
                        w(f"          {key(c['attname'])}?: never")
                        continue
                    optional = section == "Update" or nullable or c["atthasdef"] or c["attidentity"] == "d" or view
                    w(f"          {key(c['attname'])}{'?' if optional else ''}: {t}{' | null' if nullable else ''}")
                w("        }")
        fks = sorted(fks_by.get(rel["name"], []), key=lambda f: f["conname"])
        fks = [f for f in fks if f["tgt_schema"] == "public"]
        if fks:
            w("        Relationships: [")
            for f in fks:
                w("          {")
                w(f'            foreignKeyName: "{f["conname"]}"')
                w(f"            columns: [{', '.join(json.dumps(x) for x in f['cols'])}]")
                w(f"            isOneToOne: {'true' if f['one_to_one'] else 'false'}")
                w(f'            referencedRelation: "{f["tgt"]}"')
                w(f"            referencedColumns: [{', '.join(json.dumps(x) for x in f['refcols'])}]")
                w("          },")
            w("        ]")
        else:
            w("        Relationships: []")
        w("      }")

    tables = [r for r in rels if r["kind"] in ("r", "p")]
    views = [r for r in rels if r["kind"] in ("v", "m")]
    w("    Tables: {")
    for r in tables:
        emit_relation(r, False)
    w("    }")
    w("    Views: {")
    if views:
        for r in views:
            emit_relation(r, True)
    else:
        w("      [_ in never]: never")
    w("    }")

    # ---------------------------------------------------------------- functions
    w("    Functions: {")
    for f in cat["funcs"]:
        names = f["proargnames"] or []
        modes = f["modes"] or ["i"] * len(f["argtypes"] or [])
        types = f["argtypes"] or []
        ttypes = f["argtyptypes"] or []
        elems = f["argelems"] or []
        etts = f["argelemtyptypes"] or []
        ins, outs = [], []
        for i, t in enumerate(types):
            m = modes[i] if i < len(modes) else "i"
            n = names[i] if i < len(names) else ""
            ts = col_ts(t, ttypes[i], elems[i] or None, etts[i] or None)
            if m in ("i", "b", "v"):
                ins.append([n, ts])
            if m in ("o", "b", "t"):
                outs.append([n, ts])
        ndef = f["pronargdefaults"] or 0
        for j in range(len(ins) - ndef, len(ins)):
            ins[j].append(True)
        w(f"      {key(f['proname'])}: {{")
        if ins:
            w("        Args: {")
            for a in sorted(ins, key=lambda a: a[0]):
                opt = len(a) > 2
                w(f"          {key(a[0])}{'?' if opt else ''}: {a[1]}")
            w("        }")
        else:
            w("        Args: never")
        setof_table = None
        if any(m == "t" for m in modes):
            w("        Returns: {")
            for n, ts in sorted(outs, key=lambda o: o[0]):
                w(f"          {key(n)}: {ts}")
            w("        }[]")
        elif f["ret_relname"]:
            setof_table = f["ret_relname"]
            w("        Returns: {")
            for n, ts in rowtypes.get(setof_table, []):
                w(f"          {key(n)}: {ts}")
            w("        }" + ("[]" if f["proretset"] else ""))
        else:
            ts = col_ts(f["ret_typname"], f["ret_typtype"], f["ret_elem_typname"], f["ret_elem_typtype"])
            w(f"        Returns: {ts}{'[]' if f['proretset'] else ''}")
        if setof_table:
            w("        SetofOptions: {")
            w('          from: "*"')
            w(f'          to: "{setof_table}"')
            w(f"          isOneToOne: {'false' if f['proretset'] else 'true'}")
            w(f"          isSetofReturn: {'true' if f['proretset'] else 'false'}")
            w("        }")
        w("      }")
    w("    }")

    # ---------------------------------------------------------------- enums
    w("    Enums: {")
    for e in cat["enums"]:
        labels = " | ".join(json.dumps(x) for x in e["labels"])
        if len(e["labels"]) > 3:
            w(f"      {key(e['typname'])}:")
            for x in e["labels"]:
                w(f"        | {json.dumps(x)}")
        else:
            w(f"      {key(e['typname'])}: {labels}")
    w("    }")
    w("    CompositeTypes: {")
    w("      [_ in never]: never")
    w("    }")
    w("  }")
    w("}")
    w("")
    w(HELPERS.strip("\n"))
    w("")
    w("export const Constants = {")
    w("  public: {")
    w("    Enums: {")
    for e in cat["enums"]:
        w(f"      {key(e['typname'])}: [")
        for x in e["labels"]:
            w(f"        {json.dumps(x)},")
        w("      ],")
    w("    },")
    w("  },")
    w("} as const")
    return "\n".join(L) + "\n"


HELPERS = r'''
type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never
'''


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--write", action="store_true")
    g.add_argument("--check", action="store_true")
    g.add_argument("--stdout", action="store_true")
    ap.add_argument("--host", default="/tmp/claude-0/s/230877423746/scratchpad/pgtest/sock")
    ap.add_argument("--port", default="54329")
    ap.add_argument("--user", default="postgres")
    ap.add_argument("--db", default="jrtv_test")
    args = ap.parse_args()

    text = render(load_catalog(args))
    if args.stdout:
        sys.stdout.write(text)
        return 0
    if args.write:
        os.makedirs(os.path.dirname(OUT), exist_ok=True)
        with open(OUT, "w") as fh:
            fh.write(text)
        print(f"wrote {OUT}")
        return 0
    current = open(OUT).read() if os.path.exists(OUT) else ""
    if current != text:
        print(f"{OUT} is out of date")
        return 1
    print("types.ts up to date")
    return 0


if __name__ == "__main__":
    sys.exit(main())
