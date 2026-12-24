/* Text with an optional image beside it. Without an image it's a centred text section. */
import { h, img, paragraphs } from '../lib/dom.js';
import { sectionHead, button, section } from './_shared.js';

export function render(data) {
  const photo = img(data.image, 'image', { width: 800, height: 600 });
  const copy = h('div', { class: 'text-col' },
    sectionHead(data, { align: 'left', text: false }),
    paragraphs('text', data.text, { class: 'copy' }),
    button(data.button, 'button', { arrow: true }));

  if (!photo) return section(data.tone || 'light', 'text-image', h('div', { class: 'text-only' }, copy));

  return section(data.tone || 'light', ['text-image', data.imageSide === 'left' && 'image-left'],
    h('div', { class: 'grid-2' },
      copy,
      h('div', { class: 'media-col' }, h('div', { class: 'media-frame' }, photo))));
}
