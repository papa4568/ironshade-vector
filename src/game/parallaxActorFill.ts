import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';

// Neutral bounced work light for the actual authored operator and enemy
// meshes. Keep the physical deck and violet/amber gameplay cue materials
// unchanged; never mutate the shared cached GLTF materials.
export class ParallaxActorFill {
  private readonly light: HemisphericLight;
  private members = new Set<AbstractMesh>();

  constructor(scene: Scene) {
    this.light = new HemisphericLight('p28-g9-actor-neutral-work-fill', new Vector3(0.25, 1, 0.35), scene);
    this.light.diffuse = Color3.FromInts(210, 228, 239);
    this.light.groundColor = Color3.FromInts(100, 116, 131);
    // Preserve this actor-only contribution within the PBR light budget.
    this.light.renderPriority = 10;
    this.light.setEnabled(false);
  }

  sync(roots: readonly TransformNode[], detailScale: number) {
    const next = new Set<AbstractMesh>();
    for (const root of roots) {
      if (!root.isEnabled()) continue;
      for (const mesh of root.getChildMeshes(false)) {
        if (!mesh.isEnabled() || !mesh.isVisible) continue;
        next.add(mesh);
        // Native instances share their source material/submesh light binding.
        if (mesh instanceof InstancedMesh) next.add(mesh.sourceMesh);
      }
    }
    if (!next.size) {
      this.release();
      return;
    }
    if (next.size !== this.members.size || [...next].some(mesh => !this.members.has(mesh))) {
      this.members = next;
      this.light.includedOnlyMeshes = [...next];
    }
    this.light.intensity = detailScale < 0.58 ? 1.20 : 1.65;
    this.light.setEnabled(true);
  }

  release() {
    // An empty inclusion list means ALL meshes in Babylon; disable first.
    this.light.setEnabled(false);
    if (this.members.size) {
      this.light.includedOnlyMeshes = [];
      this.members.clear();
    }
  }

  dispose() {
    this.release();
    this.light.dispose();
  }
}
