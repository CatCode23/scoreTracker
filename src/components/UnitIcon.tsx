import { unitIconUrl } from '../lib/unitIcons';
import { cx } from './ui';

/** A unit's crest. Decorative (the unit or team name is always shown next to it). */
export function UnitIcon({
  unit,
  size = 20,
  className,
}: {
  unit: string | null | undefined;
  size?: number;
  className?: string;
}) {
  const src = unitIconUrl(unit);
  if (!src) return null;
  return (
    <img
      src={src}
      alt=""
      aria-hidden
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className={cx('shrink-0 object-contain', className)}
      style={{ width: size, height: size }}
    />
  );
}
