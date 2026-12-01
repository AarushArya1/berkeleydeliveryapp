import { isGrubhub } from "./config";

// Shopping-list helpers for the request form: one row per item with a quantity,
// autofill suggestions, and the plain-text format the `requests.items` column
// stores (one item per line, "2 × Soda cans").

export type ItemLine = { name: string; qty: number };

export const MAX_QTY = 20;

// Common things students ask for. Store ids match STORES in config.ts; an item
// with no stores is sold almost everywhere. Kept short and generic on purpose:
// these are autofill hints, not a catalog.
type Suggestion = { name: string; stores?: string[] };

const GROCERY = ["target-shattuck", "trader-joes-shattuck", "safeway-shattuck", "bear-market-cafe3"];
const PHARMACY = ["walgreens-telegraph", "cvs-telegraph", "target-shattuck", "safeway-shattuck"];

const CATALOG: Suggestion[] = [
  // Dairy & eggs
  { name: "Milk (half gallon)", stores: GROCERY },
  { name: "Milk (gallon)", stores: GROCERY },
  { name: "Oat milk (half gallon)", stores: GROCERY },
  { name: "Almond milk", stores: GROCERY },
  { name: "Eggs (dozen)", stores: GROCERY },
  { name: "Greek yogurt", stores: GROCERY },
  { name: "Butter", stores: GROCERY },
  { name: "Shredded cheese", stores: GROCERY },
  { name: "Cheese slices", stores: GROCERY },
  { name: "Cream cheese", stores: GROCERY },
  // Bakery
  { name: "Bread (sliced loaf)", stores: GROCERY },
  { name: "Bagels", stores: GROCERY },
  { name: "Tortillas", stores: GROCERY },
  { name: "English muffins", stores: GROCERY },
  // Produce
  { name: "Bananas", stores: GROCERY },
  { name: "Apples", stores: GROCERY },
  { name: "Avocados", stores: GROCERY },
  { name: "Strawberries", stores: GROCERY },
  { name: "Blueberries", stores: GROCERY },
  { name: "Grapes", stores: GROCERY },
  { name: "Baby carrots", stores: GROCERY },
  { name: "Spinach", stores: GROCERY },
  { name: "Salad kit", stores: GROCERY },
  { name: "Lemons", stores: GROCERY },
  { name: "Onions", stores: GROCERY },
  { name: "Tomatoes", stores: GROCERY },
  // Pantry & meals
  { name: "Pasta", stores: GROCERY },
  { name: "Pasta sauce", stores: GROCERY },
  { name: "Rice", stores: GROCERY },
  { name: "Instant ramen" },
  { name: "Cup noodles" },
  { name: "Mac and cheese" },
  { name: "Cereal" },
  { name: "Oatmeal packets" },
  { name: "Peanut butter" },
  { name: "Jelly", stores: GROCERY },
  { name: "Honey", stores: GROCERY },
  { name: "Canned soup" },
  { name: "Frozen pizza", stores: GROCERY },
  { name: "Frozen dumplings", stores: GROCERY },
  { name: "Frozen burritos", stores: GROCERY },
  { name: "Ice cream" },
  { name: "Deli turkey", stores: GROCERY },
  { name: "Chicken breast", stores: GROCERY },
  { name: "Tofu", stores: GROCERY },
  { name: "Hummus", stores: GROCERY },
  { name: "Salsa", stores: GROCERY },
  { name: "Olive oil", stores: GROCERY },
  { name: "Hot sauce" },
  // Snacks
  { name: "Chips" },
  { name: "Tortilla chips" },
  { name: "Pretzels" },
  { name: "Popcorn" },
  { name: "Granola bars" },
  { name: "Protein bars" },
  { name: "Trail mix" },
  { name: "Crackers" },
  { name: "Cookies" },
  { name: "Chocolate bar" },
  { name: "Gummy candy" },
  { name: "Gum" },
  // Drinks
  { name: "Soda can" },
  { name: "Soda (2 liter)" },
  { name: "Coke can" },
  { name: "Diet Coke can" },
  { name: "Sparkling water" },
  { name: "Bottled water (24 pack)" },
  { name: "Bottled water" },
  { name: "Orange juice" },
  { name: "Apple juice" },
  { name: "Energy drink" },
  { name: "Iced coffee" },
  { name: "Cold brew" },
  { name: "Ground coffee" },
  { name: "Tea bags" },
  { name: "Kombucha" },
  { name: "Gatorade" },
  // Health
  { name: "Advil (ibuprofen)", stores: PHARMACY },
  { name: "Tylenol (acetaminophen)", stores: PHARMACY },
  { name: "Cough drops", stores: PHARMACY },
  { name: "Cold medicine (DayQuil)", stores: PHARMACY },
  { name: "NyQuil", stores: PHARMACY },
  { name: "Allergy pills (Claritin)", stores: PHARMACY },
  { name: "Band-Aids", stores: PHARMACY },
  { name: "Vitamins", stores: PHARMACY },
  { name: "Melatonin", stores: PHARMACY },
  { name: "Thermometer", stores: PHARMACY },
  { name: "Tissues" },
  { name: "Face masks", stores: PHARMACY },
  { name: "Electrolyte packets", stores: PHARMACY },
  // Personal care
  { name: "Toothpaste" },
  { name: "Toothbrush" },
  { name: "Floss" },
  { name: "Mouthwash" },
  { name: "Deodorant" },
  { name: "Shampoo" },
  { name: "Conditioner" },
  { name: "Body wash" },
  { name: "Bar soap" },
  { name: "Hand soap" },
  { name: "Lotion" },
  { name: "Sunscreen" },
  { name: "Lip balm" },
  { name: "Razors" },
  { name: "Shaving cream" },
  { name: "Contact solution", stores: PHARMACY },
  { name: "Tampons" },
  { name: "Pads" },
  { name: "Cotton pads" },
  { name: "Hair ties" },
  // Household
  { name: "Paper towels" },
  { name: "Toilet paper" },
  { name: "Trash bags" },
  { name: "Laundry detergent" },
  { name: "Laundry pods" },
  { name: "Dryer sheets" },
  { name: "Dish soap" },
  { name: "Sponges" },
  { name: "Disinfecting wipes" },
  { name: "Ziploc bags" },
  { name: "Aluminum foil" },
  { name: "Paper plates" },
  { name: "Plastic utensils" },
  { name: "Batteries (AA)" },
  { name: "Batteries (AAA)" },
  { name: "Phone charger", stores: ["target-shattuck", "walgreens-telegraph", "cvs-telegraph"] },
  { name: "Light bulb", stores: ["target-shattuck", "walgreens-telegraph", "cvs-telegraph", "safeway-shattuck"] },
  { name: "Command strips", stores: ["target-shattuck"] },
  { name: "Extension cord", stores: ["target-shattuck", "walgreens-telegraph", "cvs-telegraph"] },
  // School
  { name: "Notebook" },
  { name: "Pens" },
  { name: "Pencils", stores: ["target-shattuck", "walgreens-telegraph", "cvs-telegraph"] },
  { name: "Highlighters", stores: ["target-shattuck", "walgreens-telegraph", "cvs-telegraph"] },
  { name: "Sticky notes", stores: ["target-shattuck", "walgreens-telegraph", "cvs-telegraph"] },
  { name: "Scantron", stores: ["bear-market-cafe3"] },
  { name: "Blue book", stores: ["bear-market-cafe3"] },
  { name: "Index cards", stores: ["target-shattuck", "walgreens-telegraph", "cvs-telegraph"] },
];

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// "sodas" should find "Soda can"; "batteries" should find "Batteries (AA)".
const stem = (w: string) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

/** How well `name` matches what was typed: 0 = no match, higher = better. */
function score(name: string, query: string): number {
  const n = norm(name);
  const q = norm(query);
  if (!q) return 0;
  if (n === q) return 100;
  if (n.startsWith(q)) return 80;
  const words = n.split(" ").map(stem);
  const terms = q.split(" ").map(stem);
  // Every typed word must be the start of some word in the name.
  if (!terms.every((t) => words.some((w) => w.startsWith(t)))) return 0;
  return words[0].startsWith(terms[0]) ? 60 : 40;
}

/**
 * Autofill suggestions for one item row.
 *
 * `recent` is the requester's own past items (most recent first); a match
 * there outranks the built-in list, which is what makes re-ordering a long,
 * familiar list fast. Items already on the list are left out.
 */
export function suggestItems(
  query: string,
  { store, recent = [], exclude = [], limit = 5 }: { store?: string; recent?: string[]; exclude?: string[]; limit?: number } = {},
): string[] {
  if (norm(query).length < 1) return [];
  const taken = new Set(exclude.map(norm));
  taken.add(norm(query)); // nothing to suggest if it's already typed out exactly
  const seen = new Set<string>();
  const ranked: { name: string; s: number; i: number }[] = [];

  const consider = (name: string, s: number, i: number) => {
    const key = norm(name);
    if (!s || taken.has(key) || seen.has(key)) return;
    seen.add(key);
    ranked.push({ name, s, i });
  };

  recent.forEach((name, i) => consider(name, score(name, query) && score(name, query) + 30, i));
  // Campus dining menus aren't in the list: only the requester's own past orders help there.
  if (!(store && isGrubhub(store))) CATALOG.forEach((c, i) => {
    const s = score(c.name, query);
    // Items the chosen store doesn't usually carry sink, but stay findable.
    const fits = !store || !c.stores || c.stores.includes(store);
    consider(c.name, s && (fits ? s : s - 25), recent.length + i);
  });

  return ranked
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map((r) => r.name);
}

/** Popular picks for a store, shown as one-tap chips before anything is typed. */
export function popularItems(store: string | undefined, exclude: string[] = [], limit = 6): string[] {
  if (store && isGrubhub(store)) return [];
  const taken = new Set(exclude.map(norm));
  const picks: Record<string, string[]> = {
    "target-shattuck": ["Paper towels", "Laundry pods", "Toilet paper", "Chips", "Shampoo", "Phone charger"],
    "trader-joes-shattuck": ["Bananas", "Eggs (dozen)", "Frozen dumplings", "Oat milk (half gallon)", "Bread (sliced loaf)", "Hummus"],
    "walgreens-telegraph": ["Advil (ibuprofen)", "Cough drops", "Tissues", "Toothpaste", "Band-Aids", "Electrolyte packets"],
    "safeway-shattuck": ["Milk (half gallon)", "Bread (sliced loaf)", "Eggs (dozen)", "Bananas", "Chips", "Soda can"],
    "bear-market-cafe3": ["Instant ramen", "Iced coffee", "Granola bars", "Scantron", "Blue book", "Energy drink"],
    "cvs-telegraph": ["Advil (ibuprofen)", "Cold medicine (DayQuil)", "Tissues", "Deodorant", "Contact solution", "Tampons"],
  };
  const base = (store && picks[store]) || ["Milk (half gallon)", "Bread (sliced loaf)", "Eggs (dozen)", "Bananas", "Paper towels", "Advil (ibuprofen)"];
  return base.filter((n) => !taken.has(norm(n))).slice(0, limit);
}

/** "2 soda cans" → { qty: 2, name: "soda cans" }. Also "2x soda", "soda x2". */
export function parseItem(raw: string): ItemLine {
  let text = raw.replace(/\s+/g, " ").trim();
  let qty = 1;
  // "24 pack water" and "12 oz cup" are sizes, not quantities.
  const size = /^(?:pack|pk|ct|count|oz|fl|lb|lbs|g|kg|ml|l|liter|litre|inch|in|ft|piece|pc)\b/i;
  const m = text.match(/^(\d{1,2})\s*(?:x|×|\*)?\s+(.+)$/i) ?? text.match(/^(\d{1,2})\s*(?:x|×|\*)\s*(.+)$/i);
  const lead = m && !size.test(m[2]) ? m : null;
  const trail = text.match(/^(.+?)\s*(?:x|×|\*)\s*(\d{1,2})$/i);
  if (lead) {
    qty = Number(lead[1]);
    text = lead[2];
  } else if (trail) {
    qty = Number(trail[2]);
    text = trail[1];
  }
  return { name: text, qty: Math.min(MAX_QTY, Math.max(1, qty || 1)) };
}

/**
 * Splits a typed or pasted list into items: commas, semicolons, newlines and
 * a final "and" ("bread, milk, and 2 soda cans"). Commas inside parentheses
 * are kept, so "Oat milk (half gallon, unsweetened)" stays one item.
 */
export function splitItems(text: string): ItemLine[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of text) {
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && (ch === "," || ch === ";" || ch === "\n")) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  parts.push(cur);
  return parts
    .map((p) => p.replace(/^\s*(?:and|&)\s+/i, "").replace(/^\s*[-•*]\s+/, ""))
    .map(parseItem)
    .filter((l) => l.name.length > 0);
}

/** The stored text: one item per line, "2 × Soda cans" for quantities. */
export function serializeItems(lines: ItemLine[]): string {
  return lines
    .map((l) => ({ name: l.name.replace(/\s+/g, " ").trim(), qty: l.qty }))
    .filter((l) => l.name)
    .map((l) => (l.qty > 1 ? `${l.qty} × ${l.name}` : l.name))
    .join("\n");
}

/** A request's items on one line, for feeds, texts and payment notes. */
export function itemsInline(items: string): string {
  return items
    .split("\n")
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(", ");
}
