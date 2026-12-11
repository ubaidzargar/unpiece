export interface Finding { type: string; value: string; start: number; end: number; severity?: string; level?: 'high' | 'likely' | 'maybe'; confidence?: number; }
export interface Redacted { text: string; map: Record<string, string>; }
export function detect(text: string, opts?: object): Finding[];
export function redact(text: string, findings: Finding[], map?: Record<string, string>): Redacted;
export function restore(text: string, map: Record<string, string>): string;
export function analyze(text: string, opts?: object): { findings: Finding[]; quasi: Quasi[]; mosaic: Mosaic; severity: string; needsReview: boolean };
export const version: string;
export interface Quasi { category: string; label: string; weight: number; generic: string; value: string; start: number; end: number; }
export interface Footprint { categories: Record<string, boolean>; }
export interface Mosaic { before: number; after: number; threshold: number; newCategories: string[]; crosses: boolean; atRisk: boolean; knownCategories: string[]; }
export function detectQuasi(text: string): Quasi[];
export function assessMosaic(footprint: Footprint | null, quasi: Quasi[], findings: Finding[], threshold?: number): Mosaic;
export function generalise(text: string, quasi: Quasi[], only?: string[]): string;
export interface Category { id: string; label: string; types: string[]; }
export const categories: Category[];
export function categoryOf(type: string): string;
export function configure(o: { off?: string[] }): void;
