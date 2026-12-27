import type { ReactNode } from 'react';

/**
 * Renders Arabic-Indic fractions the way they appear in the teacher's notes:
 * a stacked fraction (numerator above denominator) instead of "٤/١٢", which the
 * right-to-left layout would otherwise display inverted.
 *
 * Handles:
 *  - plain fractions: ٤/١٢
 *  - mixed numbers: ٢ ١/٢  (whole number to the left of the fraction, as in his note)
 * Anything else, including dates and slashes that are not between two numbers, is
 * left as ordinary text.
 */

const AR_DIGITS = '٠-٩';
const FRACTION = new RegExp(`([${AR_DIGITS}]+)\\s*/\\s*([${AR_DIGITS}]+)`, 'g');
const MIXED = new RegExp(`([${AR_DIGITS}]+)\\s+([${AR_DIGITS}]+)\\s*/\\s*([${AR_DIGITS}]+)`, 'g');

function Fraction({ numerator, denominator }: { numerator: string; denominator: string }) {
  return (
    <span
      dir="ltr"
      className="inline-flex flex-col items-center justify-center align-middle mx-1 leading-none"
      style={{ verticalAlign: 'middle' }}
    >
      <span className="px-1">{numerator}</span>
      <span className="block w-full border-t border-current my-[1px]" />
      <span className="px-1">{denominator}</span>
    </span>
  );
}

export function MathText({ text, className }: { text: string; className?: string }) {
  if (!text) return null;
  if (!new RegExp(`[${AR_DIGITS}]\\s*/\\s*[${AR_DIGITS}]`).test(text)) {
    return <span className={className}>{text}</span>;
  }

  const parts: ReactNode[] = [];
  let rest = text;
  let key = 0;

  // Mixed numbers first so "٢ ١/٢" is not split into a whole number and a fraction.
  const mixedMatches: Array<{ index: number; length: number; whole: string; num: string; den: string }> = [];
  MIXED.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = MIXED.exec(text)) !== null) {
    mixedMatches.push({ index: m.index, length: m[0].length, whole: m[1], num: m[2], den: m[3] });
  }

  const plainMatches: Array<{ index: number; length: number; num: string; den: string }> = [];
  FRACTION.lastIndex = 0;
  let f: RegExpExecArray | null;
  while ((f = FRACTION.exec(text)) !== null) {
    const insideMixed = mixedMatches.some(
      (mm) => f!.index >= mm.index && f!.index + f![0].length <= mm.index + mm.length
    );
    if (!insideMixed) plainMatches.push({ index: f.index, length: f[0].length, num: f[1], den: f[2] });
  }

  const all = [
    ...mixedMatches.map((x) => ({ ...x, kind: 'mixed' as const })),
    ...plainMatches.map((x) => ({ ...x, kind: 'plain' as const })),
  ].sort((a, b) => a.index - b.index);

  if (all.length === 0) return <span className={className}>{text}</span>;

  all.forEach((match) => {
    if (match.index > text.length - rest.length) {
      parts.push(text.slice(text.length - rest.length, match.index));
    }
    if (match.kind === 'mixed') {
      parts.push(
        <span key={`m${key++}`} dir="ltr" className="inline-flex items-center align-middle mx-0.5">
          <span className="px-0.5">{match.whole}</span>
          <Fraction numerator={match.num} denominator={match.den} />
        </span>
      );
    } else {
      parts.push(<Fraction key={`f${key++}`} numerator={match.num} denominator={match.den} />);
    }
    rest = text.slice(match.index + match.length);
  });
  if (rest) parts.push(rest);

  return <span className={className}>{parts}</span>;
}
