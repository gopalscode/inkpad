// One-off: rasterise public/icons/icon.svg into the PNG sizes the manifest and iOS need.
import sharp from 'sharp';

const src = 'public/icons/icon.svg';
const out = [
  ['apple-touch-icon-180.png', 180, 0],
  ['icon-192.png', 192, 0],
  ['icon-512.png', 512, 0],
  ['maskable-512.png', 512, 64],
];
for (const [name, size, pad] of out) {
  const inner = size - pad * 2;
  const img = await sharp(src).resize(inner, inner).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: '#fbfaf7' } })
    .composite([{ input: img, top: pad, left: pad }])
    .png()
    .toFile(`public/icons/${name}`);
  console.log('wrote', name);
}
