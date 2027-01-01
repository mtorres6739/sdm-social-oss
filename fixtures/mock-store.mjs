// Isolated child only. Exercise the hosted restore/commit boundary without a
// database or network. This is not a PostgreSQL concurrency or SQL test.
import { Pool } from "pg";
let snapshot;
Pool.prototype.query = async function (sql) {
  if (sql.includes("CREATE SCHEMA")) return { rows: [] };
  process.send("unexpected-store-query");
  throw Error("Unexpected pool query in fixture");
};
Pool.prototype.connect = async function () {
  return {
    release() {},
    async query(sql, values) {
      if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|SELECT pg_advisory)/.test(sql))
        return { rows: [] };
      if (sql.startsWith("SELECT data FROM") && sql.includes("id='workspace'"))
        return { rows: snapshot ? [{ data: snapshot }] : [] };
      if (sql.includes("VALUES('workspace',$1)")) {
        snapshot = values[0];
        process.send("workspace-upsert");
        return { rows: [] };
      }
      process.send("unexpected-store-query");
      throw Error("Unexpected transaction query in fixture");
    },
  };
};
