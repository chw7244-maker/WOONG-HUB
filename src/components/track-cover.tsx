'use client';

import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { browserCover, workerCover } from '@/lib/track-cover';

/** <img> of a Spotify track cover: the worker first, then the browser's own Spotify lookup; renders nothing when both fail. */
export default function TrackCover({ id, onMissing, ...rest }: { id: string; onMissing?: () => void } & Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'id'>) {
  const [src, setSrc] = useState(workerCover(id));
  const [stage, setStage] = useState<'worker' | 'browser' | 'none'>('worker');
  useEffect(() => { setSrc(workerCover(id)); setStage('worker'); }, [id]);
  useEffect(() => { if (stage === 'none') onMissing?.(); }, [stage, onMissing]);
  if (stage === 'none') return null;
  return <img alt="" referrerPolicy="no-referrer" draggable={false} {...rest} src={src} onError={() => {
    if (stage !== 'worker') { setStage('none'); return; }
    setStage('browser');
    void browserCover(id).then(url => { if (url) setSrc(url); else setStage('none'); });
  }}/>;
}
