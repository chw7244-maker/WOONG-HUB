import type { Entry } from './store.ts';
import { guessAccessory, isGear, isSetup, legacyAccessoryCategory } from './audio.ts';

/** The kinds of place in a listening chain. A setup is any order of them, chosen by the person. */
export const setupSlots = ['소스', 'DAC · 앰프', '케이블', '이어폰', '헤드폰', '이어팁', '기타'] as const;
export type SetupSlot = typeof setupSlots[number];
export type SlotChoice = { slot: SetupSlot; id: string | null };

const defaultOrders: SetupSlot[][] = [['케이블', '이어폰', '이어팁'], ['이어폰', '이어팁'], ['DAC · 앰프', '헤드폰']];
export const recentSetupLimit = 30;

/** Which slot a piece of gear fills: DAP is the source; the old 케이블 · 이어팁 is guessed from its name. */
export function slotOf(gear: Entry): SetupSlot {
  const category = gear.category || '기타';
  if (category === 'DAP') return '소스';
  if (category === legacyAccessoryCategory) {
    const text = [gear.title, gear.audio?.type === 'gear' ? `${gear.audio.manufacturer} ${gear.audio.model} ${gear.audio.connection}` : ''].join(' ');
    return guessAccessory(text) ?? '케이블';
  }
  return (setupSlots as readonly string[]).includes(category) ? category as SetupSlot : '기타';
}

/** Gear that can go in a slot: what the person owns (not wishlist or sold), plus anything already chosen. */
export function slotCandidates(slot: SetupSlot, entries: Entry[], keep: (string | null)[] = []) {
  return entries.filter(entry => isGear(entry) && slotOf(entry) === slot && (!['위시리스트', '판매 완료'].includes(entry.status) || keep.includes(entry.id)));
}

/** A saved setup as slots in its own order, for editing. Devices that no longer exist are left out. */
export function slotsFromSetup(setup: Entry | undefined, entries: Entry[]): SlotChoice[] {
  if (setup?.audio?.type !== 'setup') return [];
  return setup.audio.deviceIds.flatMap(id => {
    const gear = entries.find(entry => entry.id === id && isGear(entry));
    return gear ? [{ slot: slotOf(gear), id }] : [];
  });
}

/** Up to three orders to offer as one-tap starting points: the person's own most used orders first, then common ones. */
export function orderPresets(entries: Entry[]) {
  const counts = new Map<string, { order: SetupSlot[]; count: number }>();
  for (const setup of entries.filter(isSetup)) {
    const order = slotsFromSetup(setup, entries).map(choice => choice.slot);
    if (order.length < 2) continue;
    const key = order.join('>');
    counts.set(key, { order, count: (counts.get(key)?.count ?? 0) + 1 });
  }
  const own = [...counts.values()].sort((a, b) => b.count - a.count).map(item => item.order);
  const seen = new Set<string>();
  return [...own, ...defaultOrders].filter(order => { const key = order.join('>'); if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, 3);
}

/** A gear's short name: the model without a leading maker name. */
export function shortGearName(gear: Entry) {
  const maker = gear.audio?.type === 'gear' ? gear.audio.manufacturer.trim() : '';
  return maker && gear.title.toLocaleLowerCase().startsWith(maker.toLocaleLowerCase() + ' ') ? gear.title.slice(maker.length + 1) : gear.title;
}

/** A name for a new setup: the first device and what you listen with, like "DX180 + VxV". */
export function autoSetupName(ids: string[], entries: Entry[]) {
  const gear = ids.map(id => entries.find(entry => entry.id === id && isGear(entry))).filter((entry): entry is Entry => !!entry);
  if (!gear.length) return '';
  const listener = gear.find(entry => ['이어폰', '헤드폰'].includes(slotOf(entry)));
  const names = (listener && listener !== gear[0] ? [gear[0], listener] : [gear[0], gear[gear.length - 1]]).filter((entry, i, list) => list.indexOf(entry) === i).map(shortGearName);
  return names.join(' + ').slice(0, 200);
}

/** Setups with the most recently used first, then the rest newest first. */
export function recentSetups(entries: Entry[], recent: string[] = []) {
  const rank = new Map(recent.map((id, i) => [id, i]));
  return entries.filter(isSetup).sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || b.createdAt.localeCompare(a.createdAt));
}

export function pushRecentSetup(recent: string[] = [], id: string) {
  return [id, ...recent.filter(other => other !== id)].slice(0, recentSetupLimit);
}

/** Titles of other setups that already use this gear. */
export function setupsUsing(gearId: string, entries: Entry[], exceptId?: string) {
  return entries.filter(entry => isSetup(entry) && entry.id !== exceptId && entry.audio?.type === 'setup' && entry.audio.deviceIds.includes(gearId)).map(entry => entry.title);
}

