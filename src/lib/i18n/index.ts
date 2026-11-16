/**
 * Tiny i18n layer. Arabic is the only shipped locale; `t()` and the typed
 * catalogue are the groundwork for adding an English UI later.
 */
import { ar } from './ar';

export type Messages = typeof ar;

type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string
    ? `${Prefix}${K}`
    : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type MessageKey = Leaves<Messages>;

export const locale = 'ar';
export const direction = 'rtl';
export const messages: Record<typeof locale, Messages> = { ar };

function lookup(key: string): string | undefined {
  let node: unknown = messages[locale];
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/**
 * Translate a catalogue key. `{name}` placeholders are replaced from `vars`;
 * an unknown key is returned unchanged so a missing string is easy to spot.
 */
export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const value = lookup(key) ?? key;
  if (!vars) return value;
  return value.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    name in vars ? String(vars[name]) : placeholder,
  );
}
