import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const css = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8');

function luminance(hex) {
  const channels = hex.match(/../g).map(pair => parseInt(pair,16) / 255);
  const [r,g,b] = channels.map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  return .2126*r + .7152*g + .0722*b;
}

for (const [index,theme] of ['dark','light'].entries()) {
  test(theme+' journal text and status tokens keep 4.5:1 contrast on shared surfaces', () => {
    const block = css.split('--bg: #')[index+1].split('}')[0];
    const colors = Object.fromEntries(Array.from(('--bg: #'+block).matchAll(/--([a-z-]+):\s*#([a-f0-9]{6});/gi),
      ([,name,value]) => [name, luminance(value)+.05]));
    for (const background of ['bg','panel','panel-soft','hover','accent-soft']) {
      for (const ink of ['text','muted','faint','accent','teal','green','late','star','warning']) {
        const ratio = Math.max(colors[ink],colors[background]) / Math.min(colors[ink],colors[background]);
        assert.ok(ratio >= 4.5, ink+' on '+background+' = '+ratio.toFixed(2));
      }
    }
  });
}
