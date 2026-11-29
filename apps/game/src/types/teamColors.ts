export const TEAM_COLOR_IDS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'] as const;
export type TeamColor = (typeof TEAM_COLOR_IDS)[number];

export const TEAM_PALETTE: Record<TeamColor, { label: string; accent: string; surface: string; ink: string }> = {
  red: { label: 'Red', accent: '#FF8582', surface: '#321C1C', ink: '#29100F' },
  orange: { label: 'Orange', accent: '#FFB266', surface: '#302318', ink: '#24170B' },
  yellow: { label: 'Yellow', accent: '#F5D76E', surface: '#302B18', ink: '#242008' },
  green: { label: 'Green', accent: '#7AD9A4', surface: '#193025', ink: '#092215' },
  teal: { label: 'Teal', accent: '#61D4CB', surface: '#15302E', ink: '#09211E' },
  blue: { label: 'Blue', accent: '#8BBFFF', surface: '#1B2940', ink: '#0C1A2C' },
  purple: { label: 'Purple', accent: '#C3A4FF', surface: '#2B223A', ink: '#1F1531' },
  pink: { label: 'Pink', accent: '#F5A0C8', surface: '#351D2A', ink: '#2A1121' },
};

export const TEAM_STYLE_KEYS = [
  '--color-team-a', '--color-team-a-surface', '--color-team-a-ink',
  '--color-team-b', '--color-team-b-surface', '--color-team-b-ink',
] as const;

export function teamColorStyles(teamA: TeamColor | null, teamB: TeamColor | null): Record<string, string> {
  const styles: Record<string, string> = {};
  if (teamA) {
    styles['--color-team-a'] = TEAM_PALETTE[teamA].accent;
    styles['--color-team-a-surface'] = TEAM_PALETTE[teamA].surface;
    styles['--color-team-a-ink'] = TEAM_PALETTE[teamA].ink;
  }
  if (teamB) {
    styles['--color-team-b'] = TEAM_PALETTE[teamB].accent;
    styles['--color-team-b-surface'] = TEAM_PALETTE[teamB].surface;
    styles['--color-team-b-ink'] = TEAM_PALETTE[teamB].ink;
  }
  return styles;
}

export function randomTeamColors(random: () => number = Math.random): [TeamColor, TeamColor] {
  const first = Math.floor(random() * TEAM_COLOR_IDS.length);
  let second = Math.floor(random() * (TEAM_COLOR_IDS.length - 1));
  if (second >= first) second++;
  return [TEAM_COLOR_IDS[first], TEAM_COLOR_IDS[second]];
}

export function selectTeamColor(
  current: readonly [TeamColor, TeamColor],
  teamIndex: 0 | 1,
  next: TeamColor,
): readonly [TeamColor, TeamColor] {
  if (next === current[1 - teamIndex]) return current;
  return teamIndex === 0 ? [next, current[1]] : [current[0], next];
}
