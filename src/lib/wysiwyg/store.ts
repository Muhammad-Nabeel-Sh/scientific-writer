/** The active word processor (Editor mode) and its toolbar state, for the side panel and mode switches. */
import { writable } from 'svelte/store';
import type { WordProcessor, WpInfo } from './editor';

export const wordProcessor = writable<WordProcessor | null>(null);
export const wpInfo = writable<WpInfo | null>(null);
/** Bumped on every document change (suggestion list, comment anchors). */
export const wpDocVersion = writable(0);
