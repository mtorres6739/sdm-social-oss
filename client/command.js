import { workspaceTitle } from "./summary.js";

// The saved projection has opaque refs, not names as routing keys. Resolve
// only with a complete, current, authorized roster. Do not guess on drift.
function changed() {
  throw Error("Client list changed. Refresh the dashboard.");
}
export function commandItem(row, workspace) {
  if (
    !row ||
    !workspace ||
    !row.id ||
    !workspace.id ||
    workspace.demo ||
    row.id !== workspace.healthRef
  )
    changed();
  const hold = !!row.match && row.match !== "confirmed";
  if (hold === !!row.summary) changed();
  const { summary, ...health } = row;
  return {
    ...summary,
    id: workspace.id,
    name: row.name,
    sourceName: workspaceTitle(workspace.name),
    health,
    matchState: row.match,
  };
}
export function commandSnapshot(data, roster) {
  if (!roster.agency || roster.preview || roster.readOnly)
    throw Object.assign(Error("Session changed."), { status: 403 });
  const byRef = new Map(),
    ids = new Map(),
    clients = new Set();
  for (const c of roster.clients) {
    if (!c.healthRef) continue;
    if (!c.id || c.demo || byRef.has(c.healthRef) || clients.has(c.id))
      changed();
    byRef.set(c.healthRef, c);
    clients.add(c.id);
  }
  const items = data.rows.map((row) => {
    const item = commandItem(row, byRef.get(row.id));
    if (ids.has(row.id)) changed();
    ids.set(row.id, item.id);
    return item;
  });
  if (ids.size !== byRef.size) changed();
  const grouped = new Set();
  for (const group of [...data.review, ...data.pending]) {
    if (!group.length) changed();
    for (const ref of group) {
      if (!ids.has(ref) || grouped.has(ref)) changed();
      grouped.add(ref);
    }
  }
  return { items, snapshot: { ...data, ids } };
}
