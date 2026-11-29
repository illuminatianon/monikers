import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  TEAM_COLOR_IDS, TEAM_PALETTE, randomTeamColors, selectTeamColor, teamColorStyles,
} from './teamColors.ts';

test('initial and edited teams always have distinct color names', () => {
  for (let first = 0; first < TEAM_COLOR_IDS.length; first++) {
    for (let second = 0; second < TEAM_COLOR_IDS.length - 1; second++) {
      const values = [first / TEAM_COLOR_IDS.length, second / (TEAM_COLOR_IDS.length - 1)];
      const colors = randomTeamColors(() => values.shift());
      assert.notEqual(colors[0], colors[1]);
    }
  }
  const pair = ['red', 'pink'];
  assert.strictEqual(selectTeamColor(pair, 0, 'pink'), pair);
  assert.deepEqual(selectTeamColor(pair, 0, 'blue'), ['blue', 'pink']);
  assert.deepEqual(selectTeamColor(pair, 1, 'yellow'), ['red', 'yellow']);
});

test('all eight teams have readable accents and foregrounds on their surfaces', () => {
  const luminance = (hex) => {
    const rgb = hex.match(/[a-f\d]{2}/gi).map((part) => {
      const channel = parseInt(part, 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  };
  const contrast = (a, b) => {
    const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (lighter + 0.05) / (darker + 0.05);
  };
  for (const id of TEAM_COLOR_IDS) {
    const { label, accent, surface, ink } = TEAM_PALETTE[id];
    assert.equal(label.toLowerCase(), id);
    assert.ok(contrast(accent, surface) >= 4.5, `${id} on tinted surface`);
    assert.ok(contrast(ink, accent) >= 4.5, `${id} ink on filled accent`);
  }
  assert.deepEqual(teamColorStyles(null, null), {});
  assert.equal(teamColorStyles('red', 'pink')['--color-team-b'], TEAM_PALETTE.pink.accent);
});
