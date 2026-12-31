import { strict as assert } from 'node:assert';
import { BabylonParallaxArrayPresentation } from '../src/game/babylonParallaxArrayPresentation';

export function testParallaxRelease() {
  for (const ownsLighting of [true, false]) {
    const iblTexture = { name: 'parallax' };
    const nextTexture = { name: 'next-route' };
    const scene = {
      environmentTexture: ownsLighting ? iblTexture : nextTexture,
      environmentIntensity: 0.48,
    };
    const canvas = { dataset: {
      parallaxPremiumAssetState: 'ready',
      parallaxPremiumBindings: '42',
      parallaxPremiumSurfaces: 'deck-plate,emissive-fixture',
      unrelated: 'preserved',
    } };
    const events: string[] = [];
    // Exercise the real release path without constructing browser-only
    // dynamic textures and the complete instrument gallery.
    const route: BabylonParallaxArrayPresentation = Object.assign(
      Object.create(BabylonParallaxArrayPresentation.prototype),
      {
        scene, canvas, iblTexture, released: false,
        actorFill: { release: () => events.push('fill') },
        root: { setEnabled: (enabled: boolean) => events.push('root:' + enabled) },
        setLightingEnabled: (enabled: boolean) => events.push('lighting:' + enabled),
      },
    );
    route.release('scenario-switch');
    assert.equal(scene.environmentTexture, ownsLighting ? null : nextTexture);
    assert.equal(scene.environmentIntensity, ownsLighting ? 0 : 0.48);
    assert.deepEqual(canvas.dataset, {
      unrelated: 'preserved',
      babylonParallaxArrayRelease: 'scenario-switch',
    });
    route.release('scenario-exit');
    assert.deepEqual(events.sort(), ['fill', 'lighting:false', 'root:false']);
  }
}
