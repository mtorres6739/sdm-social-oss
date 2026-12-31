// Keep report collision checks aligned with provider directory matching.
export const workspaceNameKey = (name) =>
  typeof name === "string"
    ? name.toLowerCase().replace(/\b(llc|pllc)\b|[^a-z0-9]/g, "")
    : "";
