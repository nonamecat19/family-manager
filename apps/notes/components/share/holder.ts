import { useSyncExternalStore } from "react";

import {
  SHARING,
  fileUri,
  listFiles,
  readHeld,
  readIncoming,
  removeFile,
  removeIncoming,
  takeRefusals,
  writeHeld,
} from "./files";
import {
  admit,
  expire,
  orphans,
  parseHeld,
  parseManifest,
  refuse,
  remove,
  save,
  sharedFiles,
  type HeldShare,
  type IncomingShare,
  type SavedShare,
  type Viewer,
} from "./inbox.ts";

const SWEEP_AFTER_MS = 10 * 60 * 1000;

export interface HolderState {
  held: HeldShare[];
  refused: number;
}

let state: HolderState = { held: [], refused: 0 };
let loaded = false;
let chain: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

function publish(next: Partial<HolderState>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

function run<T>(job: () => Promise<T>): Promise<T> {
  const next = chain.then(job, job);
  chain = next.catch(() => undefined);
  return next;
}

function drop(shares: readonly IncomingShare[]): void {
  for (const share of shares) for (const file of sharedFiles(share)) removeFile(file);
}

async function persist(held: HeldShare[]): Promise<void> {
  await writeHeld(JSON.stringify(held));
  publish({ held });
}

function load(): HeldShare[] {
  if (!loaded) {
    let data: string | null = null;
    try {
      data = readHeld();
    } catch (error) {
      console.warn("[notes] the held shared items could not be read", error);
    }
    state = { ...state, held: parseHeld(data) };
    loaded = true;
  }
  return state.held;
}

export function scanShares(viewer: Viewer): Promise<number> {
  if (!SHARING || viewer.userId === "") return Promise.resolve(0);
  return run(async () => {
    const now = Date.now();
    const kept = expire(load(), now);
    drop(kept.gone);
    let refused = takeRefusals();
    const known = new Set(kept.held.map((item) => item.id));
    const read = readIncoming();
    const arrived: IncomingShare[] = [];
    for (const file of read) {
      const share = file.data === null ? null : parseManifest(file.data);
      if (share && share.id === file.id) {
        if (!known.has(share.id)) arrived.push(share);
      } else {
        refused += 1;
      }
    }
    const admitted = admit(kept.held, arrived, viewer.userId);
    await persist(admitted.held);
    for (const file of read) removeIncoming(file.id);
    drop(admitted.refused);
    refused += admitted.refused.length;
    for (const name of orphans(listFiles(now - SWEEP_AFTER_MS), admitted.held, [])) removeFile(name);
    if (refused > 0) publish({ refused: state.refused + refused });
    return admitted.held.length - kept.held.length;
  });
}

export function saveShare(id: string, viewer: Viewer, choice: Omit<SavedShare, "familyId" | "rejection">): Promise<void> {
  return run(() => persist(save(load(), id, viewer, choice)));
}

export function refuseShare(id: string, reason: string): Promise<void> {
  return run(() => persist(refuse(load(), id, reason)));
}

export function discardShare(id: string, viewer: Viewer): Promise<void> {
  return run(async () => {
    const result = remove(load(), id, viewer);
    await persist(result.held);
    if (result.gone) drop([result.gone]);
  });
}

export function dismissRefusals(): void {
  publish({ refused: 0 });
}

export function photoUri(file: string): string {
  return fileUri(file);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const snapshot = () => state;

export function heldShares(): HeldShare[] {
  return state.held;
}

export function useHeldShares(): HolderState {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
