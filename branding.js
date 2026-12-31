import { IANAZone } from "luxon";

// Public display settings, never credentials. Read at call time: the local
// server loads .env after its imports have been evaluated.
const label = (value, max = 80) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .trim()
    .slice(0, max);

function secureUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
}

export function agencyBranding(env = process.env) {
  return {
    name: label(env.AGENCY_NAME) || "Your agency",
    operator: label(env.OPERATOR_NAME) || "Agency operator",
    // The workspace to open on the first sign-in, by exact name.
    homeClient: label(env.AGENCY_HOME_CLIENT, 200),
    // Optional external page where the agency already collects connections.
    connectPortal: secureUrl(env.CONNECT_PORTAL_URL),
  };
}

// Used only when a provider record has no time zone of its own.
export function defaultZone(env = process.env) {
  return validZone(env.AGENCY_TIME_ZONE) || "UTC";
}
export function validZone(value) {
  const zone = label(value);
  return IANAZone.isValidZone(zone) ? zone : "";
}
