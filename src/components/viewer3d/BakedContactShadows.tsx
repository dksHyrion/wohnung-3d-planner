import React, { useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { HorizontalBlurShader } from 'three/examples/jsm/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/examples/jsm/shaders/VerticalBlurShader.js';
import { ShadowBakeThrottle } from '../../core/shadowBakeThrottle';

export type BakedContactShadowsProps = Omit<
  JSX.IntrinsicElements['group'],
  'scale' | 'color'
> & {
  opacity?: number;
  width?: number;
  height?: number;
  blur?: number;
  near?: number;
  far?: number;
  smooth?: boolean;
  resolution?: number;
  scale?: number | [x: number, y: number];
  color?: THREE.ColorRepresentation;
  depthWrite?: boolean;
  renderOrder?: number;
  /** External scene signature; the shadow only re-bakes when this value or shadow parameters change. */
  signature?: string | number;
  /** Minimum interval in ms between bakes during continuous signature changes (default 200 ms). */
  throttleMs?: number;
};

export interface BakedContactShadowResources {
  renderTarget: THREE.WebGLRenderTarget;
  renderTargetBlur: THREE.WebGLRenderTarget;
  planeGeometry: THREE.PlaneGeometry;
  blurPlane: THREE.Mesh;
  depthMaterial: THREE.MeshDepthMaterial;
  horizontalBlurMaterial: THREE.ShaderMaterial;
  verticalBlurMaterial: THREE.ShaderMaterial;
}

export function createBakedContactShadowResources(
  resolution: number,
  width: number,
  height: number,
  color: THREE.ColorRepresentation
): BakedContactShadowResources {
  const renderTarget = new THREE.WebGLRenderTarget(resolution, resolution);
  const renderTargetBlur = new THREE.WebGLRenderTarget(resolution, resolution);
  renderTarget.texture.generateMipmaps = false;
  renderTargetBlur.texture.generateMipmaps = false;

  const planeGeometry = new THREE.PlaneGeometry(width, height).rotateX(
    Math.PI / 2
  );
  const blurPlane = new THREE.Mesh(planeGeometry);
  blurPlane.visible = false;

  const depthMaterial = new THREE.MeshDepthMaterial();
  depthMaterial.depthTest = false;
  depthMaterial.depthWrite = false;
  depthMaterial.customProgramCacheKey = () => 'baked-contact-shadows-depth';
  depthMaterial.onBeforeCompile = (shader) => {
    shader.uniforms = {
      ...shader.uniforms,
      ucolor: {
        value: new THREE.Color(color),
      },
    };
    shader.fragmentShader = shader.fragmentShader.replace(
      'void main() {',
      `uniform vec3 ucolor;
         void main() {
        `
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      'vec4( vec3( 1.0 - fragCoordZ ), opacity );',
      'vec4( ucolor * fragCoordZ * 2.0, ( 1.0 - fragCoordZ ) * 1.0 );'
    );
  };

  const horizontalBlurMaterial = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.clone(HorizontalBlurShader.uniforms),
    vertexShader: HorizontalBlurShader.vertexShader,
    fragmentShader: HorizontalBlurShader.fragmentShader,
  });
  horizontalBlurMaterial.depthTest = false;

  const verticalBlurMaterial = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.clone(VerticalBlurShader.uniforms),
    vertexShader: VerticalBlurShader.vertexShader,
    fragmentShader: VerticalBlurShader.fragmentShader,
  });
  verticalBlurMaterial.depthTest = false;

  return {
    renderTarget,
    renderTargetBlur,
    planeGeometry,
    blurPlane,
    depthMaterial,
    horizontalBlurMaterial,
    verticalBlurMaterial,
  };
}

export function disposeBakedContactShadowResources(
  resources: BakedContactShadowResources
): void {
  resources.renderTarget.dispose();
  resources.renderTargetBlur.dispose();
  resources.planeGeometry.dispose();
  resources.depthMaterial.dispose();
  resources.horizontalBlurMaterial.dispose();
  resources.verticalBlurMaterial.dispose();
}

export function renderBakedContactShadowPass(params: {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  group: THREE.Group;
  camera: THREE.OrthographicCamera;
  resources: BakedContactShadowResources;
  blur: number;
  smooth: boolean;
}): void {
  const { gl, scene, group, camera, resources, blur, smooth } = params;
  const {
    renderTarget,
    renderTargetBlur,
    blurPlane,
    depthMaterial,
    horizontalBlurMaterial,
    verticalBlurMaterial,
  } = resources;

  const prevBackground = scene.background;
  const prevOverrideMaterial = scene.overrideMaterial;
  const prevRenderTarget = gl.getRenderTarget();
  const prevVisible = group.visible;
  const { autoUpdate: prevShadowAutoUpdate, needsUpdate: prevShadowNeedsUpdate } =
    gl.shadowMap;

  const blurShadows = (amount: number) => {
    blurPlane.visible = true;
    try {
      blurPlane.material = horizontalBlurMaterial;
      horizontalBlurMaterial.uniforms.tDiffuse.value = renderTarget.texture;
      horizontalBlurMaterial.uniforms.h.value = amount / 256;
      gl.setRenderTarget(renderTargetBlur);
      gl.render(blurPlane, camera);

      blurPlane.material = verticalBlurMaterial;
      verticalBlurMaterial.uniforms.tDiffuse.value = renderTargetBlur.texture;
      verticalBlurMaterial.uniforms.v.value = amount / 256;
      gl.setRenderTarget(renderTarget);
      gl.render(blurPlane, camera);
    } finally {
      blurPlane.visible = false;
    }
  };

  try {
    group.visible = false;
    scene.background = null;
    scene.overrideMaterial = depthMaterial;
    // The depth pass needs no sun shadows. A pending update is left to the main pass.
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = false;

    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    gl.setRenderTarget(renderTarget);
    gl.render(scene, camera);

    blurShadows(blur);
    if (smooth) {
      blurShadows(blur * 0.4);
    }
  } finally {
    gl.shadowMap.autoUpdate = prevShadowAutoUpdate;
    gl.shadowMap.needsUpdate = prevShadowNeedsUpdate;
    gl.setRenderTarget(prevRenderTarget);
    group.visible = prevVisible;
    scene.overrideMaterial = prevOverrideMaterial;
    scene.background = prevBackground;
  }
}

function positionKeyOf(position: BakedContactShadowsProps['position']): string {
  if (position === undefined) return '';
  if (typeof position === 'number') return `${position}`;
  if (Array.isArray(position)) {
    return `${position[0]},${position[1]},${position[2]}`;
  }
  if (position instanceof THREE.Vector3) {
    return `${position.x},${position.y},${position.z}`;
  }
  return '';
}

export const BakedContactShadows = React.forwardRef<
  THREE.Group,
  BakedContactShadowsProps
>(function BakedContactShadows(
  {
    scale = 10,
    opacity = 1,
    width = 1,
    height = 1,
    blur = 1,
    near = 0,
    far = 10,
    resolution = 512,
    smooth = true,
    color = '#000000',
    depthWrite = false,
    renderOrder,
    signature,
    throttleMs = 200,
    ...props
  },
  fref
) {
  const groupRef = useRef<THREE.Group | null>(null);
  const shadowCameraRef = useRef<THREE.OrthographicCamera | null>(null);

  const scene = useThree((state) => state.scene);
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);

  const invalidateRef = useRef(invalidate);
  invalidateRef.current = invalidate;

  const actualWidth = width * (Array.isArray(scale) ? scale[0] : scale || 1);
  const actualHeight = height * (Array.isArray(scale) ? scale[1] : scale || 1);
  const colorHex = useMemo(() => new THREE.Color(color).getHex(), [color]);
  const posKey = positionKeyOf(props.position);

  const resources = useMemo(
    () =>
      createBakedContactShadowResources(
        resolution,
        actualWidth,
        actualHeight,
        colorHex
      ),
    [resolution, actualWidth, actualHeight, colorHex]
  );

  useEffect(() => {
    return () => {
      disposeBakedContactShadowResources(resources);
    };
  }, [resources]);

  const throttleRef = useRef<ShadowBakeThrottle | null>(null);

  useEffect(() => {
    const throttle = new ShadowBakeThrottle({
      intervalMs: throttleMs,
      onWake: () => invalidateRef.current(),
    });
    throttleRef.current = throttle;
    invalidateRef.current();
    return () => {
      throttle.dispose();
      if (throttleRef.current === throttle) {
        throttleRef.current = null;
      }
    };
  }, [throttleMs]);

  const prevSignatureRef = useRef<string | number | undefined>(signature);
  useEffect(() => {
    if (prevSignatureRef.current === signature) return;
    prevSignatureRef.current = signature;
    throttleRef.current?.requestBake();
  }, [signature]);

  const resourcesInitializedRef = useRef(false);
  useEffect(() => {
    if (!resourcesInitializedRef.current) {
      resourcesInitializedRef.current = true;
      return;
    }
    throttleRef.current?.forceBake();
  }, [resources, blur, smooth, near, far, posKey]);

  useFrame(() => {
    const group = groupRef.current;
    const camera = shadowCameraRef.current;
    const throttle = throttleRef.current;
    if (!group || !camera || !throttle) return;
    if (!throttle.consumeFrame()) return;

    renderBakedContactShadowPass({
      gl,
      scene,
      group,
      camera,
      resources,
      blur,
      smooth,
    });
  });

  useImperativeHandle(fref, () => groupRef.current as THREE.Group, []);

  return (
    <group rotation-x={Math.PI / 2} {...props} ref={groupRef}>
      <mesh
        renderOrder={renderOrder}
        geometry={resources.planeGeometry}
        scale={[1, -1, 1]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <meshBasicMaterial
          transparent
          map={resources.renderTarget.texture}
          opacity={opacity}
          depthWrite={depthWrite}
        />
      </mesh>
      <orthographicCamera
        ref={shadowCameraRef}
        args={[
          -actualWidth / 2,
          actualWidth / 2,
          actualHeight / 2,
          -actualHeight / 2,
          near,
          far,
        ]}
      />
    </group>
  );
});
