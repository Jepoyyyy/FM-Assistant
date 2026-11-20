import { Competition, Player } from '../types';
import rawCompetitions from '../data/competitions.json';

export const ALL_COMPETITIONS: Competition[] = rawCompetitions as Competition[];

// O(1) Index maps for instant lookup
const uidMap = new Map<number, Competition>();
const nameMap = new Map<string, Competition>();

function normalizeName(str: string): string {
  return str.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Build indexes
for (const comp of ALL_COMPETITIONS) {
  if (comp.uid) {
    uidMap.set(comp.uid, comp);
  }
  nameMap.set(normalizeName(comp.name), comp);
  if (comp.shortName && comp.shortName !== comp.name) {
    nameMap.set(normalizeName(comp.shortName), comp);
  }
}

/**
 * Finds a competition by its Unique Database ID (UID).
 */
export function getCompetitionByUid(uid: number): Competition | undefined {
  return uidMap.get(uid);
}

/**
 * Finds a competition by its full or short name (case & punctuation-insensitive).
 */
export function getCompetitionByName(name: string): Competition | undefined {
  if (!name) return undefined;
  const key = normalizeName(name);
  const direct = nameMap.get(key);
  if (direct) return direct;

  // Fuzzy prefix match fallback
  for (const comp of ALL_COMPETITIONS) {
    const compKey = normalizeName(comp.name);
    if (compKey.includes(key) || key.includes(compKey)) {
      return comp;
    }
  }
  return undefined;
}

/**
 * Enriches a player with official competition details based on division name or UID.
 */
export function enrichPlayerWithCompetition(player: Player): Player {
  let matchedComp: Competition | undefined;

  if (player.competitionUid) {
    matchedComp = getCompetitionByUid(player.competitionUid);
  }

  if (!matchedComp && player.division) {
    matchedComp = getCompetitionByName(player.division);
  }

  if (matchedComp) {
    return {
      ...player,
      competitionUid: matchedComp.uid ?? player.competitionUid,
      division: matchedComp.name,
      competition: matchedComp,
    };
  }

  return player;
}

/**
 * Maps an array of players to their respective competitions.
 */
export function mapSquadToCompetitions(players: Player[]): Player[] {
  return players.map(enrichPlayerWithCompetition);
}
