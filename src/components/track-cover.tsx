'use client';

import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { browserCover, directCover, workerCover } from '@/lib/track-cover';

// When the worker could not get a cover (Spotify answers 429 when asked for dozens at once), it is asked again later.
const retryDelays = [2500, 8000];

/** <img> of a Spotify track cover: the worker first (tried three times, spread out), then the browser's own Spotify
 *  lookup; renders nothing when all fail. The picture stays hidden until it has loaded, so a broken-image icon never
 *  shows over the ♪ placeholder. */
export default function TrackCover({ id, onMissing, ...rest }: { id: string; onMissing?: () => void } & Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'id'>) {
  const [src, setSrc] = useState(workerCover(id));
  const [attempt, setAttempt] = useState(0);
  const [stage, setStage] = useState<'worker' | 'browser' | 'none'>('worker');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { setSrc(workerCover(id)); setAttempt(0); setStage('worker'); setLoaded(false); }, [id]);
  useEffect(() => {
    if (stage !== 'worker' || !attempt) return;
    const timer = setTimeout(() => setSrc(workerCover(id, attempt)), retryDelays[attempt - 1]);
    return () => clearTimeout(timer);
  }, [id, attempt, stage]);
  useEffect(() => { if (stage === 'none') onMissing?.(); }, [stage, onMissing]);
  if (stage === 'none') return null;
  return <img alt="" referrerPolicy="no-referrer" draggable={false} {...rest} src={src}
    style={loaded ? rest.style : { ...rest.style, visibility: 'hidden' }}
    onLoad={() => setLoaded(true)}
    onError={() => {
      setLoaded(false);
      if (stage === 'browser') { const href = directCover(id); if (href && src !== href) setSrc(href); else setStage('none'); return; }
      if (attempt < retryDelays.length) { setAttempt(attempt + 1); return; }
      setStage('browser');
      void browserCover(id).then(url => { if (url) setSrc(url); else setStage('none'); });
    }}/>;
}
