// The seven dice, drawn for this app. Facets stay at the edges so the number in the middle is easy to read.
const shapes: Record<number, { edge: string; facets: string }> = {
  4: { edge: 'M50 8 94 86H6Z', facets: 'M50 8V24M94 86 80 78M6 86 20 78' },
  6: { edge: 'M18 12H82a6 6 0 0 1 6 6V82a6 6 0 0 1-6 6H18a6 6 0 0 1-6-6V18a6 6 0 0 1 6-6Z', facets: '' },
  8: { edge: 'M50 4 92 50 50 96 8 50Z', facets: 'M8 50 22 66H78L92 50M22 66 50 96M78 66 50 96' },
  10: { edge: 'M50 4 94 44V58L50 96 6 58V44Z', facets: 'M6 58 24 64 50 76 76 64 94 58M50 76V96' },
  12: { edge: 'M50 4 79 13 96 37V65L79 88 50 97 21 88 4 65V37L21 13Z', facets: 'M50 4V16M96 37 85 41M79 88 72 78M21 88 28 78M4 37 15 41' },
  20: { edge: 'M50 3 92 27V74L50 97 8 74V27Z', facets: 'M50 3V16M92 27 80 33M92 74 82 70M50 97V84M8 74 18 70M8 27 20 33' },
  100: { edge: 'M50 4a46 46 0 1 1 0 92 46 46 0 0 1 0-92Z', facets: 'M50 4V14M96 50H86M50 96V86M4 50H14M82 18 75 25M82 82 75 75M18 82 25 75M18 18 25 25' },
};

/** Other sizes take the shape of the next die up. */
const shape = (sides: number) => shapes[[4, 6, 8, 10, 12, 20].find((s) => s >= sides) ?? 100]!;

export const DieShape = ({ sides, size }: { sides: number; size?: number }) => (
  <svg viewBox="0 0 100 100" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={size && size < 40 ? 6 : 2.5} strokeLinejoin="round" strokeLinecap="round" aria-hidden>
    <path d={shape(sides).edge} />
    {!(size && size < 40) && <path d={shape(sides).facets} opacity={0.5} />}
  </svg>
);
