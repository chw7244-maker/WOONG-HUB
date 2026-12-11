'use client';

import { useEffect, useRef, useState, type ImgHTMLAttributes } from 'react';
import { browserCover, coverTurn, directCover, workerCover } from '@/lib/track-cover';

// When the worker could not get a cover (Spotify answers 429 when asked for dozens at once), it is asked again later.
const retryDelays = [2500, 8000];

/** <img> of a Spotify track cover: the worker first (tried three times, spread out), then the browser's own Spotify
 *  lookup; renders nothing when all fail. The picture stays hidden until it has loaded, so a broken-image icon never
 *  shows over the ♪ placeholder. */
export default function TrackCover({ id, onMissing, loading, ...rest }: { id: string; onMissing?: () => void } & Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'id'>) {
  const [src, setSrc] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [stage, setStage] = useState<'worker' | 'browser' | 'none'>('worker');
  const [loaded, setLoaded] = useState(false);
  const release = useRef<(() => void) | null>(null);
  const node = useRef<HTMLImageElement>(null);
  // loading="lazy" waits until the cover is near the screen before taking a turn; the <img> itself then loads at once,
  // so a turn is never held by a picture the browser keeps putting off.
  const [near, setNear] = useState(loading !== 'lazy');
  useEffect(() => {
    if (near || !node.current || typeof IntersectionObserver === 'undefined') { setNear(true); return; }
    const watch = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { setNear(true); watch.disconnect(); } }, { rootMargin: '400px' });
    watch.observe(node.current);
    return () => watch.disconnect();
  }, [near]);
  const done = () => { release.current?.(); release.current = null; };
  useEffect(() => { setSrc(''); setAttempt(0); setStage('worker'); setLoaded(false); }, [id]);
  // Each worker request waits for a turn (a few at a time), so a page full of covers does not ask all at once.
  useEffect(() => {
    if (stage !== 'worker' || !near) return;
    let live = true;
    const timer = setTimeout(() => {
      void coverTurn().then(free => { if (!live) { free(); return; } release.current = free; setSrc(workerCover(id, attempt)); });
    }, attempt ? retryDelays[attempt - 1] : 0);
    return () => { live = false; clearTimeout(timer); done(); };
  }, [id, attempt, stage, near]);
  useEffect(() => { if (stage === 'none') onMissing?.(); }, [stage, onMissing]);
  if (stage === 'none') return null;
  return <img ref={node} alt="" referrerPolicy="no-referrer" draggable={false} {...rest} src={src || undefined}
    style={loaded ? rest.style : { ...rest.style, visibility: 'hidden' }}
    onLoad={() => { done(); setLoaded(true); }}
    onError={() => {
      done();
      setLoaded(false);
      if (stage === 'browser') { const href = directCover(id); if (href && src !== href) setSrc(href); else setStage('none'); return; }
      if (attempt < retryDelays.length) { setAttempt(attempt + 1); return; }
      setStage('browser');
      void browserCover(id).then(url => { if (url) setSrc(url); else setStage('none'); });
    }}/>;
}
