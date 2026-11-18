/**
 * Review state for the active note (Phase 8.2, ED4/ED5): its comments
 * (`{note}.review.json`), the project glossary (`glossary.json`) and the
 * suggestion-mode switch. Comments are anchored in the word processor's plain
 * text (WordProcessor.svelte re-anchors them as the document changes) and
 * saved when they change. Kept out of `review/comments.ts` (Tauri-free).
 */
import { get, writable } from 'svelte/store';
import { activeNoteId } from '$lib/stores';
import { readReviewFile, writeReviewFile, readGlossaryFile, writeGlossaryFile } from '$lib/fs';
import { parseReviewFile, serializeReviewFile, type ReviewComment } from './comments';
import { parseGlossary, serializeGlossary, type GlossaryEntry } from './checks';

export const reviewComments = writable<ReviewComment[]>([]);
export const glossary = writable<GlossaryEntry[]>([]);
/** Typing and deleting in the word processor become suggestions (CriticMarkup) instead of changes. */
export const suggestMode = writable(false);
/** The comment the user is looking at (highlighted differently). */
export const activeCommentId = writable<string | null>(null);

let loadedFor: string | null = null;

async function load(id: string | null) {
  loadedFor = id;
  if (!id) {
    reviewComments.set([]);
    return;
  }
  let json: string | null = null;
  try {
    json = await readReviewFile(id);
  } catch {
    json = null; // browser preview, or no file yet
  }
  if (loadedFor !== id) return; // switched again meanwhile
  reviewComments.set(parseReviewFile(json));
}

let started = false;
/** Start following the active note (called once by the Editor surface). */
export function startReview(): void {
  if (started) return;
  started = true;
  activeNoteId.subscribe((id) => {
    void load(id);
  });
  void loadGlossary();
}

export async function saveComments(next: ReviewComment[]): Promise<string | null> {
  reviewComments.set(next);
  const id = get(activeNoteId);
  if (!id) return null;
  try {
    await writeReviewFile(id, serializeReviewFile(next));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

export async function loadGlossary(): Promise<void> {
  try {
    glossary.set(parseGlossary(await readGlossaryFile()));
  } catch {
    glossary.set([]);
  }
}

export async function saveGlossary(next: GlossaryEntry[]): Promise<string | null> {
  glossary.set(next);
  try {
    await writeGlossaryFile(serializeGlossary(next));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
