'use client';

import { useState, type ReactNode } from 'react';
import { Download, Share2 } from 'lucide-react';
import { fullCoverUrl } from '@/lib/cover-shrink';
import { splitTitleTags, watchCoverUrl, watchStatusLabels, watchTypes, type WatchEntry } from '@/lib/watch';
import Dialog from './dialog';

const stars = (rating?: number) => rating === undefined ? '' : '★'.repeat(Math.floor(rating)) + (rating % 1 ? '½' : '');

function cardLines(entry: WatchEntry) {
  const { watch } = entry;
  const { name } = splitTitleTags(entry.title);
  const meta = [watchTypes[watch.type], watch.catalog?.year, watch.author || watch.webtoonCatalog?.creator, watchStatusLabels(watch.type)[watch.status]]
    .filter(Boolean).join(' · ');
  return { name, meta, memo: entry.detail.trim().split('\n')[0].slice(0, 80) };
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>(resolve => {
    if (!src) { resolve(null); return; }
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

function wrap(context: CanvasRenderingContext2D, text: string, width: number, lines: number) {
  const out: string[] = [];
  let line = '';
  for (const char of text) {
    if (context.measureText(line + char).width > width && line) {
      out.push(line);
      line = char;
      if (out.length === lines) break;
    } else line += char;
  }
  if (out.length < lines && line) out.push(line);
  if (out.length === lines && out.join('').length < text.length) out[lines - 1] = out[lines - 1].slice(0, -1) + '…';
  return out;
}

/** Draws the card as a 1080 × 1350 picture. A cover that cannot be read across origins is left out rather than spoiling the picture. */
async function drawCard(entry: WatchEntry) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const { name, meta, memo } = cardLines(entry);
  const background = context.createLinearGradient(0, 0, 1080, 1350);
  background.addColorStop(0, '#2f5d50');
  background.addColorStop(1, '#1d3a33');
  context.fillStyle = background;
  context.fillRect(0, 0, 1080, 1350);
  const image = await loadImage(fullCoverUrl(watchCoverUrl(entry.watch, entry)));
  if (image) {
    try {
      const scale = Math.max(1080 / image.naturalWidth, 860 / image.naturalHeight);
      const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
      context.drawImage(image, (1080 - width) / 2, (860 - height) / 2, width, height);
      context.getImageData(0, 0, 1, 1);
    } catch {
      context.fillStyle = background;
      context.fillRect(0, 0, 1080, 1350);
    }
  }
  const fade = context.createLinearGradient(0, 480, 0, 900);
  fade.addColorStop(0, 'rgba(29, 58, 51, 0)');
  fade.addColorStop(1, '#1d3a33');
  context.fillStyle = fade;
  context.fillRect(0, 480, 1080, 420);
  context.fillStyle = '#1d3a33';
  context.fillRect(0, 900, 1080, 450);
  const font = (size: number, weight = 800) => `${weight} ${size}px Pretendard, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif`;
  context.fillStyle = '#f1f6ee';
  context.font = font(78);
  let y = 880;
  for (const line of wrap(context, name, 940, 2)) { context.fillText(line, 70, y); y += 92; }
  if (entry.watch.rating !== undefined) {
    context.fillStyle = '#f0c27a';
    context.font = font(60, 700);
    context.fillText(`${stars(entry.watch.rating)}  ${entry.watch.rating.toFixed(1)}`, 70, y + 10);
    y += 90;
  }
  if (memo) {
    context.fillStyle = '#d6e4dc';
    context.font = font(40, 500);
    for (const line of wrap(context, `“${memo}”`, 940, 2)) { context.fillText(line, 70, y + 10); y += 56; }
  }
  context.fillStyle = 'rgba(255, 255, 255, 0.16)';
  context.fillRect(70, 1230, 940, 2);
  context.fillStyle = '#a8c4b6';
  context.font = font(32, 600);
  context.fillText(meta, 70, 1290);
  context.textAlign = 'right';
  context.fillText('WOONG HUB', 1010, 1290);
  return new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
}

export default function WorkShareCard({ entry, cover, onClose }: { entry: WatchEntry; cover: ReactNode; onClose: () => void }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const { name, meta, memo } = cardLines(entry);
  const fileName = `${name.replace(/[\\/:*?"<>|]/g, '').slice(0, 40) || '감상 카드'}.png`;

  async function picture() {
    setBusy(true);
    setMessage('');
    try {
      const blob = await drawCard(entry);
      if (!blob) setMessage('카드 이미지를 만들지 못했어요.');
      return blob;
    } finally { setBusy(false); }
  }

  async function save() {
    const blob = await picture();
    if (!blob) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    setMessage('카드 이미지를 저장했어요.');
  }

  async function share() {
    const blob = await picture();
    if (!blob) return;
    const file = new File([blob], fileName, { type: 'image/png' });
    if (!navigator.canShare?.({ files: [file] })) { setMessage('이 기기에서는 바로 공유할 수 없어요. 이미지로 저장해 주세요.'); return; }
    await navigator.share({ files: [file], title: name }).catch(() => undefined);
  }

  return <Dialog title="감상 카드" onClose={onClose} className="work-share-dialog" backdropClassName="work-over-slide" focusField={false}>
    <div className="work-share-card" aria-label={`${name} 감상 카드 미리보기`}>
      <div className="work-share-art">{cover}</div>
      <div className="work-share-copy">
        <h3>{name}</h3>
        {entry.watch.rating !== undefined && <p className="work-share-stars">{stars(entry.watch.rating)} <span>{entry.watch.rating.toFixed(1)}</span></p>}
        {memo && <p className="work-share-memo">“{memo}”</p>}
        <footer><span>{meta}</span><span>WOONG HUB</span></footer>
      </div>
    </div>
    {message && <p className="watch-feedback" role="status">{message}</p>}
    <div className="dialog-footer">
      <button type="button" className="button secondary" disabled={busy} onClick={() => void save()}><Download size={15} aria-hidden="true"/>이미지로 저장</button>
      <button type="button" className="button primary" disabled={busy} onClick={() => void share()}><Share2 size={15} aria-hidden="true"/>공유하기</button>
    </div>
  </Dialog>;
}
