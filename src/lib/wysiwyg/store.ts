/** The active word processor (Editor mode) and its toolbar state, for the side panel and mode switches. */
import { writable } from 'svelte/store';
import type { WordProcessor, WpInfo } from './editor';
import type { MessageKey } from '$lib/i18n';

export const wordProcessor = writable<WordProcessor | null>(null);
export const wpInfo = writable<WpInfo | null>(null);
/** Bumped on every document change (suggestion list, comment anchors). */
export const wpDocVersion = writable(0);

export type InspectorTab = 'outline' | 'styles' | 'review' | 'checks' | 'references' | 'page';

/** The inspector's tabs: id, icon, label key (VW4). */
export const INSPECTOR_TABS: [InspectorTab, string, MessageKey][] = [
  ['outline', '☰', 'inspector.outline'],
  ['styles', 'Aa', 'sidePanel.styles'],
  ['review', '💬', 'sidePanel.review'],
  ['checks', '✓', 'sidePanel.checks'],
  ['references', '@', 'inspector.references'],
  ['page', 'ⓘ', 'inspector.page'],
];
/** The side panel (VW4): which tab is open, or null when it is hidden (the default in Write). */
export const inspectorTab = writable<InspectorTab | null>(null);
