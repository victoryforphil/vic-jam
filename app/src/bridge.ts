import { invoke, isTauri } from "@tauri-apps/api/core";

export type Source = {
  id: string;
  label: string;
  state: "live" | "standby";
  value: number;
  samples: number[];
};

export type Snapshot = {
  schemaVersion: 1;
  generatedAt: number;
  sources: Source[];
};

export const transport = isTauri() ? "Tauri IPC" : "HTTP gateway";

function isSource(value: unknown): value is Source {
  if (typeof value !== "object" || value === null) return false;
  const source = value as Partial<Source>;
  return typeof source.id === "string" && typeof source.label === "string"
    && (source.state === "live" || source.state === "standby")
    && Number.isFinite(source.value) && Array.isArray(source.samples)
    && source.samples.every(Number.isFinite);
}

function validateSnapshot(value: unknown): Snapshot {
  if (typeof value !== "object" || value === null) throw new Error("Bridge returned an invalid snapshot.");
  const snapshot = value as Partial<Snapshot>;
  if (snapshot.schemaVersion !== 1) throw new Error("Bridge protocol mismatch. Expected version 1.");
  if (!Number.isFinite(snapshot.generatedAt) || !Array.isArray(snapshot.sources)
    || !snapshot.sources.every(isSource)) {
    throw new Error("Bridge returned an invalid snapshot.");
  }
  return snapshot as Snapshot;
}

export async function readSnapshot(signal: AbortSignal): Promise<Snapshot> {
  if (isTauri()) return validateSnapshot(await invoke("bridge_snapshot"));
  const response = await fetch("/api/snapshot", {
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Gateway returned HTTP ${response.status}.`);
  return validateSnapshot(await response.json());
}
