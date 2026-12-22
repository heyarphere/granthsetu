import { useState } from 'react';
import { BookOpen } from 'lucide-react';

interface BookCoverProps {
  title: string;
  author?: string;
  coverUrl?: string;
  size?: 'sm' | 'lg';
}

const COVER_PALETTES = [
  { bg: '#1E3A5F', ink: '#F1DCAB' },
  { bg: '#2B4C3F', ink: '#F0DEC0' },
  { bg: '#5C2C32', ink: '#F4DFB8' },
  { bg: '#4A3852', ink: '#ECD7AE' },
  { bg: '#6E4726', ink: '#F4E4C4' },
  { bg: '#2F3640', ink: '#E7D1A4' },
];

function pickPalette(title: string) {
  let sum = 0;
  for (let i = 0; i < title.length; i += 1) {
    sum += title.charCodeAt(i);
  }
  return COVER_PALETTES[sum % COVER_PALETTES.length];
}

export function BookCover({ title, author, coverUrl, size = 'sm' }: BookCoverProps) {
  const [failed, setFailed] = useState(false);
  const palette = pickPalette(title);

  const dims =
    size === 'lg'
      ? 'w-full max-w-[280px] aspect-[2/3] rounded-lg'
      : 'w-20 sm:w-24 aspect-[2/3] rounded-md shrink-0';

  if (coverUrl && !failed) {
    return (
      <div className={`${dims} relative overflow-hidden border border-hairline bg-surface`}>
        <img
          src={coverUrl}
          alt={`Cover of ${title}`}
          referrerPolicy="no-referrer"
          loading={size === 'lg' ? 'eager' : 'lazy'}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`${dims} relative flex flex-col justify-between overflow-hidden border border-hairline p-3.5`}
      style={{ backgroundColor: palette.bg, color: palette.ink }}
      aria-label={`Typographic cover for ${title}`}
    >
      <div className="flex items-center justify-between opacity-75">
        <BookOpen className={size === 'lg' ? 'h-5 w-5' : 'h-3.5 w-3.5'} />
        <span className="h-px flex-1 ml-2 bg-current opacity-40" />
      </div>
      <div className="my-auto py-2">
        <p
          className={`font-serif font-semibold leading-snug line-clamp-4 ${
            size === 'lg' ? 'text-2xl' : 'text-[11px]'
          }`}
        >
          {title}
        </p>
        {size === 'lg' && author && (
          <p className="mt-3 text-xs tracking-wide opacity-80 line-clamp-2">{author}</p>
        )}
      </div>
      <div className="h-px w-full bg-current opacity-35" />
    </div>
  );
}
