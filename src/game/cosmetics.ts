import { PENS } from './content';

type Requirement = { type: 'free' } | { type: 'rivals'; count: number } | { type: 'aura'; cost: number; rivals?: number };
type Rarity = 'Common' | 'Rare' | 'Epic' | 'Legendary';
type Item = { id: string; name: string; rarity: Rarity; requirement: Requirement };
type Palette = { primary: string; secondary: string; accent: string };
type Character = Item & { title: string; personality: string; color: string; portrait?: string };
type Banner = Item & { palette: Palette; art?: string };
export type PenSkin = Item & { palette?: Palette };
export type DeskFinish = Item & { palette?: Palette; pattern?: 'scratched' | 'exam' | 'tuition' | 'neon' | 'championship' };

const free: Requirement = { type: 'free' };
const rivals = (count: number): Requirement => ({ type: 'rivals', count });
const aura = (cost: number, minRivals?: number): Requirement => ({ type: 'aura', cost, rivals: minRivals });
const palette = (primary: string, secondary: string, accent: string): Palette => ({ primary, secondary, accent });
export const asset = (name: string) => name.startsWith('data:image/webp;base64,') ? name : `${import.meta.env?.BASE_URL ?? '/'}face-off/${name}`;

export const characters: Character[] = [
  { id: 'aditi', name: 'Aditi', title: 'The Backbench Editor', personality: 'Quietly observant, with a notebook full of sketches and plans.', rarity: 'Common', requirement: free, color: '#6bcfe9', portrait: 'aditi.webp' },
  { id: 'rishi', name: 'Rishi', title: 'The Quick Sketch', personality: 'Fills his notebook with cartoons before the bell.', rarity: 'Common', requirement: free, color: '#71cbd8', portrait: 'rishi.webp' },
  { id: 'ayaan', name: 'Ayaan', title: 'The Late Arrival', personality: 'Always makes it to the desk just as the bell rings.', rarity: 'Common', requirement: free, color: '#d2d99f', portrait: 'ayaan.webp' },
  { id: 'neel', name: 'Neel', title: 'The Chalk Artist', personality: 'Turns class notes into intricate chalk drawings.', rarity: 'Common', requirement: rivals(1), color: '#b8e1a3', portrait: 'neel.webp' },
  { id: 'sana', name: 'Sana', title: 'The Debate Captain', personality: 'Unflappable at the table, quick with a comeback.', rarity: 'Rare', requirement: aura(450, 2), color: '#f6a891', portrait: 'sana.webp' },
  { id: 'iqbal', name: 'Iqbal', title: 'The Tinkerer', personality: 'Keeps spare pen parts neatly sorted in a pencil tin.', rarity: 'Rare', requirement: rivals(8), color: '#88cbd2', portrait: 'iqbal.webp' },
  { id: 'pihu', name: 'Pihu', title: 'The Marginalist', personality: 'Leaves tiny floral drawings in the margins of every page.', rarity: 'Epic', requirement: aura(800, 8), color: '#d4a1f0', portrait: 'pihu.webp' },
  { id: 'om', name: 'Om', title: 'The Last Bell', personality: 'Always stays behind for one more match.', rarity: 'Legendary', requirement: rivals(24), color: '#f4cf7a', portrait: 'om.webp' },
  { id: 'dhruv', name: 'Dhruv', title: 'The Puzzle Solver', personality: 'Keeps a half-finished puzzle next to his pen case.', rarity: 'Rare', requirement: rivals(3), color: '#f0a98d', portrait: 'dhruv.webp' },
  { id: 'farhan', name: 'Farhan', title: 'The Spare Pen', personality: 'Always has a backup pen to lend to a friend.', rarity: 'Rare', requirement: rivals(6), color: '#94c7ef', portrait: 'farhan.webp' },
  { id: 'leela', name: 'Leela', title: 'The Notebook Keeper', personality: 'Records every close match in the margins.', rarity: 'Rare', requirement: rivals(4), color: '#e8c091', portrait: 'leela.webp' },
  { id: 'nuri', name: 'Nuri', title: 'The Study Partner', personality: 'Brings neat notes and a dry sense of humor.', rarity: 'Epic', requirement: rivals(12), color: '#dab1e1', portrait: 'nuri.webp' },
  { id: 'kiran', name: 'Kiran', title: 'The Quiet Captain', personality: 'Never leaves a close match unfinished.', rarity: 'Epic', requirement: rivals(16), color: '#91c8cc', portrait: 'kiran.webp' },
];

export const banners: readonly Banner[] = [
  { id: 'classroom-rookie', name: 'Classroom Rookie', rarity: 'Common', requirement: free, palette: palette('#1f384c', '#121825', '#dda969'), art: 'rookie-banner.webp' },
  { id: 'chalkboard-champion', name: 'Chalkboard Champion', rarity: 'Common', requirement: rivals(3), palette: palette('#24483b', '#101f21', '#a3dac1') },
  { id: 'neon-rival', name: 'Neon Rival', rarity: 'Rare', requirement: aura(350, 1), palette: palette('#362169', '#171528', '#8de8e7') },
  { id: 'tournament-ace', name: 'Tournament Ace', rarity: 'Epic', requirement: rivals(12), palette: palette('#153b56', '#12212c', '#e6bb77') },
  { id: 'golden-victory', name: 'Golden Victory', rarity: 'Epic', requirement: aura(850, 12), palette: palette('#674523', '#241d1d', '#f9d68e') },
  { id: 'aura-legend', name: 'Aura Legend', rarity: 'Legendary', requirement: rivals(24), palette: palette('#633e43', '#21172a', '#efcba7') },
  { id: 'district-colours', name: 'District Colours', rarity: 'Legendary', requirement: rivals(32), palette: palette('#125261', '#092236', '#ffcc78') },
];

export const penSkins: PenSkin[] = [
  { id: 'original', name: 'Original finish', rarity: 'Common', requirement: free },
  { id: 'school-blue', name: 'Classic School Blue', rarity: 'Common', requirement: free, palette: palette('#2585cf', '#174579', '#b8f3ff') },
  { id: 'red-rebel', name: 'Red Rebel', rarity: 'Common', requirement: rivals(1), palette: palette('#e14839', '#721e2a', '#ffd091') },
  { id: 'midnight-black', name: 'Midnight Black', rarity: 'Rare', requirement: aura(250, 1), palette: palette('#313743', '#10141e', '#8dbbdc') },
  { id: 'neon-circuit', name: 'Neon Circuit', rarity: 'Rare', requirement: rivals(6), palette: palette('#177e65', '#123946', '#a8ff67') },
  { id: 'chrome-silver', name: 'Chrome Silver', rarity: 'Epic', requirement: aura(550, 6), palette: palette('#b0c6d9', '#435770', '#eef8ff') },
  { id: 'golden-champion', name: 'Golden Champion', rarity: 'Epic', requirement: rivals(16), palette: palette('#d7a141', '#845023', '#fff0a0') },
  { id: 'galaxy-ink', name: 'Galaxy Ink', rarity: 'Legendary', requirement: rivals(24), palette: palette('#6550aa', '#262659', '#e69cf1') },
  { id: 'monsoon-ink', name: 'Monsoon Ink', rarity: 'Legendary', requirement: rivals(40), palette: palette('#087c8a', '#111c47', '#97ffe6') },
  { id: 'champion-ink', name: 'Champion Ink', rarity: 'Legendary', requirement: rivals(48), palette: palette('#861f32', '#250e21', '#ffdc83') },
];

export const deskFinishes: readonly DeskFinish[] = [
  { id: 'original', name: 'Original desk finish', rarity: 'Common', requirement: free },
  { id: 'school-oak', name: 'School Oak Classic', rarity: 'Common', requirement: free, palette: palette('#86532e', '#5f381d', '#d4a373') },
  { id: 'scratched-bench', name: 'Scratched Classroom Bench', rarity: 'Common', requirement: rivals(1), palette: palette('#865946', '#59342a', '#d4a573'), pattern: 'scratched' },
  { id: 'exam-hall', name: 'Examination Hall', rarity: 'Rare', requirement: rivals(4), palette: palette('#91816a', '#605247', '#e0cc9c'), pattern: 'exam' },
  { id: 'tuition-table', name: 'Tuition Center Table', rarity: 'Rare', requirement: aura(450, 4), palette: palette('#446c6c', '#263c51', '#e5b281'), pattern: 'tuition' },
  { id: 'neon-study', name: 'Neon Study Desk', rarity: 'Epic', requirement: rivals(12), palette: palette('#263349', '#171c31', '#7cdef4'), pattern: 'neon' },
  { id: 'championship-desk', name: 'Championship Desk', rarity: 'Legendary', requirement: rivals(24), palette: palette('#714748', '#3b2c3a', '#edc16e'), pattern: 'championship' },
  { id: 'national-desk', name: 'National Arena', rarity: 'Legendary', requirement: rivals(44), palette: palette('#1a485c', '#12253a', '#f7c174'), pattern: 'championship' },
];

export const catalog = { character: characters, banner: banners, skin: penSkins, finish: deskFinishes };
export type CosmeticKind = keyof typeof catalog;
export type CosmeticChoice = { kind: CosmeticKind; id: string };
type Owned = Record<CosmeticKind, string[]>;
export type Cosmetics = {
  owned: Owned;
  character: string;
  banner: string;
  finish: string;
  skinsByPen: Record<string, string>;
};

export function cosmeticItem(choice: CosmeticChoice) {
  return catalog[choice.kind]?.find(item => item.id === choice.id);
}

export function requirementText(requirement: Requirement) {
  if (requirement.type === 'free') return 'Free';
  if (requirement.type === 'rivals') return `Defeat ${requirement.count} distinct Tournament ${requirement.count === 1 ? 'rival' : 'rivals'}`;
  return `${requirement.cost.toLocaleString()} Aura Points${requirement.rivals ? ` after defeating ${requirement.rivals} Tournament ${requirement.rivals === 1 ? 'rival' : 'rivals'}` : ''}`;
}

const asRecord = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};

export function normalizeCosmetics(raw: unknown, ownedPens: readonly string[], defeatedCount: number): Cosmetics {
  const input = asRecord(raw);
  const ownedInput = asRecord(input.owned);
  const owned = Object.fromEntries((Object.keys(catalog) as CosmeticKind[]).map(kind => {
    const unlocked = ownedInput[kind];
    return [kind, catalog[kind].filter(({ id, requirement }) =>
      requirement.type === 'free' ||
      (requirement.type === 'rivals' && defeatedCount >= requirement.count) ||
      (Array.isArray(unlocked) && unlocked.includes(id)),
    ).map(item => item.id)];
  })) as Owned;

  function equipped(kind: CosmeticKind, id: unknown) {
    return typeof id === 'string' && owned[kind].includes(id) ? id : catalog[kind][0].id;
  }
  const skins = asRecord(input.skinsByPen);
  const skinsByPen = Object.fromEntries(PENS.flatMap(pen =>
    ownedPens.includes(pen.id) && typeof skins[pen.id] === 'string' && equipped('skin', skins[pen.id]) !== 'original'
      ? [[pen.id, equipped('skin', skins[pen.id])]] : [],
  ));

  return {
    owned, character: equipped('character', input.character), banner: equipped('banner', input.banner),
    finish: equipped('finish', input.finish), skinsByPen,
  };
}

export const PAID_COSMETICS_AVAILABLE = false; // Legacy cloud writers can replace the whole save, including the wallet.

export type CosmeticTransaction = 'equipped' | 'purchased' | 'unknown' | 'locked' | 'insufficient' | 'purchase-paused' | 'pen-unowned' | 'storage-unavailable';
type Wallet = { coins: number; cosmetics: Cosmetics; defeatedRivals: readonly number[]; unlockedPens: readonly string[]; equippedPenId: string };

export function applyCosmetic(draft: Wallet, choice: CosmeticChoice, paidAvailable: boolean): CosmeticTransaction {
  const item = cosmeticItem(choice);
  if (!item) return 'unknown';
  if (choice.kind === 'skin' && !draft.unlockedPens.includes(draft.equippedPenId)) return 'pen-unowned';
  const alreadyOwned = draft.cosmetics.owned[choice.kind].includes(item.id);
  if (!alreadyOwned) {
    if (item.requirement.type !== 'aura' || draft.defeatedRivals.length < (item.requirement.rivals ?? 0)) return 'locked';
    if (!paidAvailable) return 'purchase-paused';
    if (draft.coins < item.requirement.cost) return 'insufficient';
    draft.coins -= item.requirement.cost;
    draft.cosmetics.owned[choice.kind].push(item.id);
  }
  switch (choice.kind) {
    case 'skin':
      if (item.id === 'original') delete draft.cosmetics.skinsByPen[draft.equippedPenId];
      else draft.cosmetics.skinsByPen[draft.equippedPenId] = item.id;
      break;
    case 'character': case 'banner': case 'finish': draft.cosmetics[choice.kind] = item.id; break;
  }
  return alreadyOwned ? 'equipped' : 'purchased';
}

export function equippedId(cosmetics: Cosmetics, kind: CosmeticKind, penId: string) {
  return kind === 'skin' ? cosmetics.skinsByPen[penId] ?? 'original' : cosmetics[kind];
}

export type CosmeticIdentity = {
  character: string;
  banner: string;
};

// Use only a server-vetted identity in a future online introduction.
export const remoteCosmeticFallback: Readonly<CosmeticIdentity> = { character: 'neutral-rival', banner: 'classroom-rookie' };
