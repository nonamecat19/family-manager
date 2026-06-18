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
  ownedBy,
  parseHeld,
  parseManifest,
  refuse,
  remove,
  save,
  sharedFiles,
  type HeldShare,
  type IncomingShare,
  type ScanOutcome,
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
let damaged = false;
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
  damaged = false;
  publish({ held });
}

function load(): HeldShare[] {
  if (!loaded) {
    let current: HeldShare[] | null = null;
    let next: HeldShare[] | null = null;
    try {
      const files = readHeld();
      current = parseHeld(files.current);
      next = files.next === null || files.next === "" ? null : parseHeld(files.next);
    } catch (error) {
      console.warn("[notes] the held shared items could not be read", error);
    }
    const held = next ?? current;
    damaged = held === null;
    state = { ...state, held: held ?? [] };
    loaded = true;
  }
  return state.held;
}

export function scanShares(viewer: Viewer): Promise<ScanOutcome> {
  if (!SHARING || viewer.userId === "") return Promise.resolve({ arrived: 0, refused: 0 });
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
    const admitted = admit(kept.held, arrived, viewer.userId, now);
    const sweep = !damaged;
    await persist(admitted.held);
    for (const file of read) removeIncoming(file.id);
    drop(admitted.refused);
    refused += admitted.refused.length;
    if (sweep) for (const name of orphans(listFiles(now - SWEEP_AFTER_MS), admitted.held, [])) removeFile(name);
    if (refused > 0) publish({ refused: state.refused + refused });
    return { arrived: admitted.held.length - kept.held.length, refused };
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

export function countShares(userId: string): number {
  if (!SHARING || userId === "") return 0;
  return ownedBy(load(), userId).gone.length;
}

export function clearShares(userId: string): Promise<void> {
  if (!SHARING || userId === "") return Promise.resolve();
  return run(async () => {
    const result = ownedBy(load(), userId);
    if (result.gone.length === 0) return;
    await persist(result.held);
    drop(result.gone);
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
