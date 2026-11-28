import type { CharacterId } from '../types/game.ts';

export interface CharacterProfile {
  id: CharacterId;
  name: string;
  role: string;
  tagline: string;
  primaryColor: string;
  secondaryColor: string;
  visorColor: string;
  capeColor: string;
  accentHex: string;
  badgeText: string;
}

export const CHARACTERS: CharacterProfile[] = [
  {
    id: 'nova',
    name: 'Nova',
    role: 'Cyber Explorer',
    tagline: 'Swift thinker armed with photonic scanner optics.',
    primaryColor: '#2563eb',
    secondaryColor: '#06b6d4',
    visorColor: '#38bdf8',
    capeColor: '#1d4ed8',
    accentHex: '#0284c7',
    badgeText: 'Speed & Precision',
  },
  {
    id: 'kael',
    name: 'Kael',
    role: 'Chrono Scholar',
    tagline: 'Master of patterns, timelines, and logic puzzles.',
    primaryColor: '#7c3aed',
    secondaryColor: '#ec4899',
    visorColor: '#f472b6',
    capeColor: '#5b21b6',
    accentHex: '#7c3aed',
    badgeText: 'Logic & Pattern',
  },
  {
    id: 'zuri',
    name: 'Zuri',
    role: 'Quantum Guardian',
    tagline: 'Fearless problem-solver forged for championship arenas.',
    primaryColor: '#059669',
    secondaryColor: '#f59e0b',
    visorColor: '#fbbf24',
    capeColor: '#047857',
    accentHex: '#059669',
    badgeText: 'Strategy & Grit',
  },
];

export const GUIDE_CHARACTER = {
  name: 'Pip',
  role: 'Arena Guide Bot',
  primaryColor: '#0ea5e9',
  accentColor: '#fbbf24',
};

export const VICTORY_CHARACTER = {
  name: 'Aurelia',
  role: 'Championship Trophy Spirit',
  primaryColor: '#f59e0b',
  accentColor: '#fef08a',
};

