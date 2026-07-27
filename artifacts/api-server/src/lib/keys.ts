import crypto from "node:crypto";

const KEY_PREFIX = "LUAR";
const PARTS = 4;
const PART_LENGTH = 6;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DASHBOARD_KEY_LENGTH = 32;

export function generateLicenseKey(): string {
  const parts: string[] = [];
  for (let i = 0; i < PARTS; i++) {
    let part = "";
    for (let j = 0; j < PART_LENGTH; j++) {
      const byte = crypto.randomInt(0, ALPHABET.length);
      part += ALPHABET[byte];
    }
    parts.push(part);
  }
  return `${KEY_PREFIX}-${parts.join("-")}`;
}

export function generateDashboardKey(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let key = "";
  for (let i = 0; i < DASHBOARD_KEY_LENGTH; i++) {
    key += alphabet[crypto.randomInt(alphabet.length)];
  }
  return key;
}

export function generatePanelLoaderHash(): string {
  return crypto.randomBytes(16).toString("hex"); // 32 lowercase hex characters
}
