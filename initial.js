import { directory, providerArchive, profileLabel } from "./providers.js";
export function initial(seed, brands, read) {
  if (seed.postFiles) {
    seed.posts = seed.postFiles.flatMap((file) => {
      if (!/^history-\d+$/u.test(file))
        throw new Error("Unexpected history file.");
      const part = read(file, null);
      if (!Array.isArray(part)) throw new Error("Missing import file: " + file);
      return part;
    });
    if (
      seed.posts.length !== seed.postCount ||
      new Set(seed.posts.map((p) => p.id)).size !== seed.postCount
    )
      throw new Error("Incomplete or duplicate Zernio records in the import.");
  }
  let clients = directory(seed, brands);
  const archive = providerArchive(clients, seed.posts, seed.accounts);
  if (archive) clients.push(archive);
  return {
    clients,
    profileLabels: seed.profiles.map((p) => ({
      id: p.id,
      name: profileLabel(p),
    })),
    syncedAt: seed.syncedAt,
    postsSyncedAt: seed.historyImportedAt || null,
  };
}
