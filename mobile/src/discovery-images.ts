import { discoveryImagePath } from '../../src/lib/marketplace/discovery-images.js';

// Metro needs literal paths. Reuse the existing editorial artwork without an API fetch.
const discoveryAssets: Record<string, number> = {
  '/images/discovery/bird.webp': require('../../public/images/discovery/bird.webp'),
  '/images/discovery/cat.webp': require('../../public/images/discovery/cat.webp'),
  '/images/discovery/dog.webp': require('../../public/images/discovery/dog.webp'),
  '/images/discovery/essentials.webp': require('../../public/images/discovery/essentials.webp'),
  '/images/discovery/fish.webp': require('../../public/images/discovery/fish.webp'),
  '/images/discovery/livestock.webp': require('../../public/images/discovery/livestock.webp'),
};

export function discoveryImageSource(slug: string): number {
  return discoveryAssets[discoveryImagePath(slug)] ?? discoveryAssets['/images/discovery/essentials.webp'];
}
