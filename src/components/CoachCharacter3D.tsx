'use client';

import React, {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, useAnimations, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { Loader2, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { coachVoiceEngine } from '@/lib/coachVoicePlayer';
import {
  DEFAULT_COACH_APPEARANCE,
  DEFAULT_COACH_PHRASES,
  type CoachAppearance,
  type CoachMood,
  type CoachPhraseEntry,
  type CoachPhrases,
  type CoachVoiceGender,
  type GlobalCoachConfig,
} from '@/lib/healthTypes';

const DRACO_DECODER_PATH = 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/';

export interface CoachCharacter3DProps {
  mood: CoachMood;
  appearance?: CoachAppearance | null;
  phrases?: CoachPhrases | null;
  voiceGender?: CoachVoiceGender;
  globalCoach?: GlobalCoachConfig | null;
  customGlbUrl?: string | null;
  overrideScale?: number | null;
  overrideYOffset?: number | null;
  compact?: boolean;
  darkMode?: boolean;
  onResetDefaultModel?: () => Promise<void> | void;
}

const MOOD_META: Record<CoachMood, { label: string; dotColor: string; rimColor: string }> = {
  over_calories: {
    label: 'Vượt ngưỡng calo',
    dotColor: '#F43F5E',
    rimColor: '#F43F5E',
  },
  weight_up: {
    label: 'Cân nặng nhích lên',
    dotColor: '#F59E0B',
    rimColor: '#F59E0B',
  },
  lazy_log: {
    label: 'Chưa ghi món',
    dotColor: '#F59E0B',
    rimColor: '#F59E0B',
  },
  on_track: {
    label: 'Đúng mục tiêu',
    dotColor: '#10B981',
    rimColor: '#10B981',
  },
};

interface MorphBinding {
  mesh: THREE.Mesh;
  index: number;
  kind: 'mouth' | 'blink';
  weight: number;
}

interface CustomGlbProps {
  url: string;
  mood: CoachMood;
  modelScale: number;
  modelYOffset: number;
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
}

function CustomGlbModel({
  url,
  mood,
  modelScale,
  modelYOffset,
  pointerRef,
}: CustomGlbProps) {
  // Pass official Google Draco decoder path so Draco-compressed .glb files load cleanly
  const gltf = useGLTF(url, DRACO_DECODER_PATH);
  const rootRef = useRef<THREE.Group>(null);
  const smoothAmpRef = useRef(0);
  const blinkRef = useRef({ nextBlink: 2.2, progress: 0 });

  const rig = useMemo(() => {
    // Use SkeletonUtils.clone so rigged SkinnedMesh .glb models keep valid bone bindings!
    const cloned = SkeletonUtils.clone(gltf.scene);
    cloned.updateMatrixWorld(true);

    // Disable frustum culling on SkinnedMeshes (prevents animated models from disappearing)
    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.frustumCulled = false;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });

    // Compute true world-space bounds (properly skinning SkinnedMeshes after skeleton.update())
    const box = new THREE.Box3();
    const tmpVec = new THREE.Vector3();
    cloned.traverse((obj) => {
      const skinned = obj as THREE.SkinnedMesh;
      if (skinned.isSkinnedMesh && skinned.skeleton) {
        skinned.skeleton.update();
        const pos = skinned.geometry?.attributes?.position;
        if (pos && pos.count > 0 && typeof skinned.getVertexPosition === 'function') {
          const step = Math.max(1, Math.floor(pos.count / 1200));
          for (let i = 0; i < pos.count; i += step) {
            skinned.getVertexPosition(i, tmpVec);
            tmpVec.applyMatrix4(skinned.matrixWorld);
            if (Number.isFinite(tmpVec.x) && Number.isFinite(tmpVec.y) && Number.isFinite(tmpVec.z)) {
              box.expandByPoint(tmpVec);
            }
          }
        }
      } else if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.computeBoundingBox();
        if (mesh.geometry?.boundingBox) {
          box.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
        }
      }
    });

    if (box.isEmpty()) {
      cloned.traverse((obj) => {
        if ((obj as THREE.Bone).isBone) {
          obj.getWorldPosition(tmpVec);
          if (Number.isFinite(tmpVec.x) && Number.isFinite(tmpVec.y) && Number.isFinite(tmpVec.z)) {
            box.expandByPoint(tmpVec);
          }
        }
      });
    }
    if (box.isEmpty()) {
      box.setFromObject(cloned);
    }

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxDim = Math.max(size.y, size.x, size.z);
    const normScale =
      Number.isFinite(maxDim) && maxDim > 0.0001
        ? THREE.MathUtils.clamp(1.85 / (size.y > 0.001 ? size.y : maxDim), 0.0005, 500)
        : 1.0;

    const wrapper = new THREE.Group();
    cloned.scale.setScalar(normScale);
    if (Number.isFinite(center.x) && Number.isFinite(center.y) && Number.isFinite(center.z)) {
      cloned.position.set(
        -center.x * normScale,
        -center.y * normScale,
        -center.z * normScale,
      );
    }
    wrapper.add(cloned);

    const morphBindings: MorphBinding[] = [];
    let jawBone: THREE.Object3D | null = null;
    let jawBaseRotX = 0;
    let headBone: THREE.Object3D | null = null;
    let headBaseRotX = 0;
    let headBaseRotY = 0;

    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        if (mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
          for (const [name, idx] of Object.entries(mesh.morphTargetDictionary)) {
            const lower = name.toLowerCase();
            if (
              lower.includes('jawopen') ||
              lower.includes('mouthopen') ||
              lower.includes('viseme_aa') ||
              lower.includes('viseme_oh') ||
              lower.includes('viseme_o') ||
              lower.includes('mouth_open') ||
              lower === 'aa' ||
              lower === 'oh'
            ) {
              morphBindings.push({
                mesh,
                index: idx,
                kind: 'mouth',
                weight: lower.includes('jaw') || lower.includes('mouthopen') ? 0.9 : 0.65,
              });
            } else if (
              lower.includes('eyeblink') ||
              lower.includes('blink_l') ||
              lower.includes('blink_r') ||
              lower === 'blink'
            ) {
              morphBindings.push({
                mesh,
                index: idx,
                kind: 'blink',
                weight: 1.0,
              });
            }
          }
        }
      }

      if ((obj as THREE.Bone).isBone || obj.type === 'Bone' || obj.name) {
        const lower = obj.name.toLowerCase();
        if (!jawBone && (lower.includes('jaw') || lower.includes('chin'))) {
          jawBone = obj;
          jawBaseRotX = obj.rotation.x;
        } else if (
          !headBone &&
          (lower === 'head' || lower.endsWith('_head') || lower.includes('mixamorighead'))
        ) {
          headBone = obj;
          headBaseRotX = obj.rotation.x;
          headBaseRotY = obj.rotation.y;
        }
      }
    });

    const hasMouthMorphs = morphBindings.some((b) => b.kind === 'mouth');

    return {
      scene: wrapper,
      clonedRoot: cloned,
      morphBindings,
      hasMouthMorphs,
      jawBone: jawBone as THREE.Object3D | null,
      jawBaseRotX,
      headBone: headBone as THREE.Object3D | null,
      headBaseRotX,
      headBaseRotY,
    };
  }, [gltf.scene]);

  // Automatically play built-in .glb animations (e.g. idle/running clips) when present
  const { actions, names } = useAnimations(gltf.animations, rig.clonedRoot);
  useEffect(() => {
    if (!names || names.length === 0) return;
    const first = actions[names[0]];
    if (first) {
      first.reset().fadeIn(0.25).play();
    }
    return () => {
      first?.fadeOut(0.2);
    };
  }, [actions, names]);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const rawAmp = coachVoiceEngine.getLiveRms();
    const smoothFactor = Math.min(1, delta * 18);
    smoothAmpRef.current = THREE.MathUtils.lerp(smoothAmpRef.current, rawAmp, smoothFactor);
    const amp = smoothAmpRef.current;

    if (t > blinkRef.current.nextBlink) {
      blinkRef.current.progress += delta * 14;
      if (blinkRef.current.progress >= Math.PI) {
        blinkRef.current.progress = 0;
        blinkRef.current.nextBlink = t + 2.4 + Math.random() * 2.8;
      }
    }
    const blinkVal = Math.sin(blinkRef.current.progress);

    for (let i = 0; i < rig.morphBindings.length; i++) {
      const b = rig.morphBindings[i];
      const influences = b.mesh.morphTargetInfluences;
      if (!influences) continue;
      if (b.kind === 'mouth') {
        const target = Math.min(1, amp * b.weight);
        influences[b.index] = THREE.MathUtils.lerp(influences[b.index] || 0, target, smoothFactor);
      } else if (b.kind === 'blink') {
        influences[b.index] = blinkVal;
      }
    }

    if (rig.jawBone) {
      const jawFactor = rig.hasMouthMorphs ? 0.14 : 0.38;
      rig.jawBone.rotation.x = THREE.MathUtils.lerp(
        rig.jawBone.rotation.x,
        rig.jawBaseRotX + amp * jawFactor,
        smoothFactor,
      );
    }

    if (rig.headBone) {
      const talkNod = amp > 0.03 ? Math.sin(t * 16) * amp * 0.12 : 0;
      const targetHeadY = rig.headBaseRotY + pointerRef.current.x * 0.28;
      const targetHeadX = rig.headBaseRotX - pointerRef.current.y * 0.14 + talkNod;
      rig.headBone.rotation.y = THREE.MathUtils.lerp(rig.headBone.rotation.y, targetHeadY, delta * 6);
      rig.headBone.rotation.x = THREE.MathUtils.lerp(rig.headBone.rotation.x, targetHeadX, delta * 10);
    }

    if (rootRef.current) {
      const baseBounce =
        mood === 'on_track' ? Math.sin(t * 2.8) * 0.04 : Math.sin(t * 1.9) * 0.022;
      const talkBounce =
        !rig.hasMouthMorphs && amp > 0.02
          ? Math.abs(Math.sin(t * 15)) * amp * 0.075
          : amp * 0.025;
      const talkTiltX = !rig.hasMouthMorphs && amp > 0.02 ? Math.sin(t * 13) * amp * 0.09 : 0;
      const talkTiltZ = !rig.hasMouthMorphs && amp > 0.02 ? Math.cos(t * 11) * amp * 0.05 : 0;

      rootRef.current.position.y = modelYOffset + baseBounce + talkBounce;
      rootRef.current.rotation.y = THREE.MathUtils.lerp(
        rootRef.current.rotation.y,
        pointerRef.current.x * 0.34,
        delta * 5,
      );
      rootRef.current.rotation.x = THREE.MathUtils.lerp(
        rootRef.current.rotation.x,
        talkTiltX,
        delta * 10,
      );
      rootRef.current.rotation.z = THREE.MathUtils.lerp(
        rootRef.current.rotation.z,
        talkTiltZ,
        delta * 10,
      );

      const pulse = !rig.hasMouthMorphs ? 1 + amp * 0.035 : 1;
      rootRef.current.scale.set(
        modelScale * (1 - (pulse - 1) * 0.35),
        modelScale * pulse,
        modelScale * (1 - (pulse - 1) * 0.35),
      );
    }
  });

  return (
    <group ref={rootRef} position={[0, modelYOffset, 0]} scale={modelScale}>
      <primitive object={rig.scene} />
    </group>
  );
}

interface SculptedTrainerProps {
  mood: CoachMood;
  appearance: CoachAppearance;
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
}

function SculptedTrainerMesh({ mood, appearance, pointerRef }: SculptedTrainerProps) {
  const rootRef = useRef<THREE.Group>(null);
  const headGroupRef = useRef<THREE.Group>(null);
  const ponytailRef = useRef<THREE.Group>(null);
  const ahogeRef = useRef<THREE.Mesh>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftPupilRef = useRef<THREE.Group>(null);
  const rightPupilRef = useRef<THREE.Group>(null);
  const leftEyeGroupRef = useRef<THREE.Group>(null);
  const rightEyeGroupRef = useRef<THREE.Group>(null);
  const leftBrowRef = useRef<THREE.Mesh>(null);
  const rightBrowRef = useRef<THREE.Mesh>(null);
  const mouthRef = useRef<THREE.Mesh>(null);

  const smoothAmpRef = useRef(0);
  const blinkStateRef = useRef({ nextBlink: 2.3, progress: 0 });

  // Soft anime porcelain skin
  const skinMat = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: appearance.skinTone === '#F1C27D' ? '#FDE4D2' : appearance.skinTone,
        roughness: 0.42,
        metalness: 0.02,
        sheen: 0.35,
        sheenColor: new THREE.Color('#FFC4B4'),
      }),
    [appearance.skinTone],
  );

  // Satin-matte anime techwear jacket
  const outfitMat = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: appearance.outfitColor,
        roughness: 0.32,
        metalness: 0.12,
        clearcoat: 0.25,
      }),
    [appearance.outfitColor],
  );

  // Glossy anime hair with silky sheen
  const hairMat = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: appearance.hairColor,
        roughness: 0.36,
        metalness: 0.12,
        clearcoat: 0.45,
        clearcoatRoughness: 0.25,
      }),
    [appearance.hairColor],
  );

  // Luminous anime iris matching outfit accent
  const irisMat = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: appearance.outfitColor,
        emissive: new THREE.Color(appearance.outfitColor),
        emissiveIntensity: 0.28,
        roughness: 0.08,
        clearcoat: 1.0,
      }),
    [appearance.outfitColor],
  );

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const rawAmp = coachVoiceEngine.getLiveRms();
    smoothAmpRef.current = THREE.MathUtils.lerp(
      smoothAmpRef.current,
      rawAmp,
      Math.min(1, delta * 20),
    );
    const amp = smoothAmpRef.current;

    if (rootRef.current) {
      const idleY =
        mood === 'on_track'
          ? Math.abs(Math.sin(t * 2.8)) * 0.055
          : Math.sin(t * 2.1) * 0.028;
      rootRef.current.position.y = -0.58 + idleY + amp * 0.03;
      rootRef.current.rotation.y = THREE.MathUtils.lerp(
        rootRef.current.rotation.y,
        pointerRef.current.x * 0.2,
        delta * 5,
      );
    }

    if (headGroupRef.current) {
      const talkNod = amp > 0.03 ? Math.sin(t * 15) * amp * 0.085 : 0;
      const targetHeadY = pointerRef.current.x * 0.44;
      const targetHeadX =
        -pointerRef.current.y * 0.2 + (mood === 'lazy_log' ? 0.1 : 0) + talkNod;
      const targetHeadZ =
        mood === 'weight_up'
          ? 0.13
          : mood === 'over_calories'
            ? -0.06
            : Math.sin(t * 1.4) * 0.03;

      headGroupRef.current.rotation.y = THREE.MathUtils.lerp(
        headGroupRef.current.rotation.y,
        targetHeadY,
        delta * 7,
      );
      headGroupRef.current.rotation.x = THREE.MathUtils.lerp(
        headGroupRef.current.rotation.x,
        targetHeadX,
        delta * 9,
      );
      headGroupRef.current.rotation.z = THREE.MathUtils.lerp(
        headGroupRef.current.rotation.z,
        targetHeadZ,
        delta * 5,
      );
    }

    // Secondary hair physics: lively ponytail & ahoge sway
    if (ponytailRef.current) {
      const targetSwayZ =
        -pointerRef.current.x * 0.28 + Math.sin(t * 2.6) * 0.07 + amp * Math.sin(t * 14) * 0.08;
      const targetSwayX = 0.25 + Math.cos(t * 2.1) * 0.05 + amp * 0.14;
      ponytailRef.current.rotation.z = THREE.MathUtils.lerp(
        ponytailRef.current.rotation.z,
        targetSwayZ,
        delta * 6,
      );
      ponytailRef.current.rotation.x = THREE.MathUtils.lerp(
        ponytailRef.current.rotation.x,
        targetSwayX,
        delta * 6,
      );
    }

    if (ahogeRef.current) {
      ahogeRef.current.rotation.z = 0.18 + Math.sin(t * 4.2) * 0.08 + amp * 0.25;
    }

    // Expressive anime iris tracking
    const pupilX = THREE.MathUtils.clamp(pointerRef.current.x * 0.022, -0.024, 0.024);
    const pupilY = THREE.MathUtils.clamp(pointerRef.current.y * 0.016, -0.018, 0.018);
    if (leftPupilRef.current && rightPupilRef.current) {
      leftPupilRef.current.position.x = THREE.MathUtils.lerp(
        leftPupilRef.current.position.x,
        pupilX,
        delta * 14,
      );
      leftPupilRef.current.position.y = THREE.MathUtils.lerp(
        leftPupilRef.current.position.y,
        pupilY,
        delta * 14,
      );
      rightPupilRef.current.position.x = THREE.MathUtils.lerp(
        rightPupilRef.current.position.x,
        pupilX,
        delta * 14,
      );
      rightPupilRef.current.position.y = THREE.MathUtils.lerp(
        rightPupilRef.current.position.y,
        pupilY,
        delta * 14,
      );
    }

    // Crisp natural anime blink
    if (t > blinkStateRef.current.nextBlink) {
      blinkStateRef.current.progress += delta * 16;
      if (blinkStateRef.current.progress >= Math.PI) {
        blinkStateRef.current.progress = 0;
        blinkStateRef.current.nextBlink = t + 2.2 + Math.random() * 2.6;
      }
    }
    const blinkScaleY = Math.max(0.06, 1 - Math.sin(blinkStateRef.current.progress) * 0.94);
    if (leftEyeGroupRef.current && rightEyeGroupRef.current) {
      leftEyeGroupRef.current.scale.y = blinkScaleY;
      rightEyeGroupRef.current.scale.y = blinkScaleY;
    }

    // Expressive anime brows
    if (leftBrowRef.current && rightBrowRef.current) {
      let leftAngle = 0.06;
      let rightAngle = -0.06;
      let browY = 0.21;
      if (mood === 'over_calories') {
        leftAngle = -0.32;
        rightAngle = 0.32;
        browY = 0.19;
      } else if (mood === 'weight_up') {
        leftAngle = 0.2;
        rightAngle = -0.06;
        browY = 0.22;
      } else if (mood === 'on_track') {
        leftAngle = 0.12;
        rightAngle = -0.12;
        browY = 0.23;
      }
      leftBrowRef.current.rotation.z = THREE.MathUtils.lerp(
        leftBrowRef.current.rotation.z,
        leftAngle,
        delta * 7,
      );
      rightBrowRef.current.rotation.z = THREE.MathUtils.lerp(
        rightBrowRef.current.rotation.z,
        rightAngle,
        delta * 7,
      );
      leftBrowRef.current.position.y = browY;
      rightBrowRef.current.position.y = browY;
    }

    // Real-time Web Audio RMS anime lip-sync
    if (mouthRef.current) {
      if (amp > 0.02) {
        const openY = 0.28 + amp * 1.55;
        const openX = 0.78 + Math.sin(t * 20) * amp * 0.28;
        mouthRef.current.scale.y = THREE.MathUtils.lerp(mouthRef.current.scale.y, openY, delta * 24);
        mouthRef.current.scale.x = THREE.MathUtils.lerp(mouthRef.current.scale.x, openX, delta * 24);
      } else {
        const idleMouthY = mood === 'on_track' ? 0.52 : mood === 'over_calories' ? 0.34 : 0.24;
        const idleMouthX = mood === 'on_track' ? 1.05 : 0.78;
        mouthRef.current.scale.y = THREE.MathUtils.lerp(mouthRef.current.scale.y, idleMouthY, delta * 10);
        mouthRef.current.scale.x = THREE.MathUtils.lerp(mouthRef.current.scale.x, idleMouthX, delta * 10);
      }
    }

    // Expressive anime body poses
    if (leftArmRef.current && rightArmRef.current) {
      const talkGesture = amp > 0.03 ? Math.sin(t * 11) * amp * 0.22 : 0;
      let lZ = 0.22;
      let rZ = -0.22;
      let lX = 0;
      let rX = 0;

      if (mood === 'over_calories') {
        lZ = 0.72;
        rZ = -0.72;
        lX = 0.16 + talkGesture;
        rX = 0.16 - talkGesture;
      } else if (mood === 'on_track') {
        lZ = 0.32;
        rZ = -2.55 + Math.sin(t * 4.8) * 0.18;
        rX = -0.24;
      } else if (mood === 'weight_up') {
        lZ = 0.18;
        rZ = -1.2;
        rX = -0.95;
      } else {
        lZ = 0.38;
        rZ = -2.1 + Math.sin(t * 4.2) * 0.25;
        lX = -0.35;
        rX = -0.35;
      }

      leftArmRef.current.rotation.z = THREE.MathUtils.lerp(leftArmRef.current.rotation.z, lZ, delta * 6);
      rightArmRef.current.rotation.z = THREE.MathUtils.lerp(rightArmRef.current.rotation.z, rZ, delta * 6);
      leftArmRef.current.rotation.x = THREE.MathUtils.lerp(leftArmRef.current.rotation.x, lX, delta * 6);
      rightArmRef.current.rotation.x = THREE.MathUtils.lerp(rightArmRef.current.rotation.x, rX, delta * 6);
    }
  });

  return (
    <group ref={rootRef} position={[0, -0.58, 0]}>
      {/* === ANIME TORSO & CROPPED TECHWEAR JACKET === */}
      <mesh position={[0, 0.44, 0]} castShadow receiveShadow material={outfitMat}>
        <cylinderGeometry args={[0.21, 0.18, 0.44, 24]} />
      </mesh>
      {/* White inner athletic top & collar */}
      <mesh position={[0, 0.46, 0.14]} castShadow>
        <boxGeometry args={[0.14, 0.36, 0.11]} />
        <meshStandardMaterial color="#F8FAFC" roughness={0.35} />
      </mesh>
      <mesh position={[0, 0.67, 0.02]} rotation={[0.15, 0, 0]} material={outfitMat}>
        <torusGeometry args={[0.14, 0.045, 12, 24]} />
      </mesh>
      {/* Luminous chest emblem */}
      <mesh position={[0.11, 0.54, 0.18]}>
        <circleGeometry args={[0.032, 16]} />
        <meshStandardMaterial
          color="#38BDF8"
          emissive="#38BDF8"
          emissiveIntensity={0.8}
        />
      </mesh>

      {/* Sporty pleated skirt / shorts */}
      <mesh position={[0, 0.15, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.19, 0.29, 0.22, 24]} />
        <meshStandardMaterial color="#18181B" roughness={0.45} />
      </mesh>
      {/* Accent stripe along hem */}
      <mesh position={[0, 0.055, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.285, 0.012, 8, 32]} />
        <meshStandardMaterial color={appearance.outfitColor} emissive={appearance.outfitColor} emissiveIntensity={0.3} />
      </mesh>

      {/* Slender anime neck */}
      <mesh position={[0, 0.74, 0]} material={skinMat} castShadow>
        <cylinderGeometry args={[0.072, 0.088, 0.16, 18]} />
      </mesh>

      {/* === ANIME HEAD & EXPRESSIVE FACE === */}
      <group ref={headGroupRef} position={[0, 1.15, 0]}>
        {/* Sculpted anime face (slightly fuller cheeks + soft chin taper) */}
        <mesh scale={[1.0, 1.04, 0.96]} castShadow receiveShadow material={skinMat}>
          <sphereGeometry args={[0.38, 36, 36]} />
        </mesh>
        <mesh position={[0, -0.17, 0.05]} scale={[0.72, 0.65, 0.76]} material={skinMat}>
          <sphereGeometry args={[0.24, 24, 24]} />
        </mesh>

        {/* Delicate anime ears */}
        <mesh position={[-0.36, -0.02, -0.02]} scale={[0.7, 1.0, 0.6]} material={skinMat}>
          <sphereGeometry args={[0.068, 14, 14]} />
        </mesh>
        <mesh position={[0.36, -0.02, -0.02]} scale={[0.7, 1.0, 0.6]} material={skinMat}>
          <sphereGeometry args={[0.068, 14, 14]} />
        </mesh>

        {/* === LAYERED STYLIZED ANIME HAIR === */}
        {/* Crown & volumetric back hair */}
        <mesh position={[0, 0.08, -0.04]} scale={[1.06, 1.05, 1.06]} material={hairMat} castShadow>
          <sphereGeometry args={[0.395, 32, 28, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
        </mesh>
        <mesh position={[0, -0.05, -0.14]} scale={[1.02, 1.05, 0.85]} material={hairMat} castShadow>
          <sphereGeometry args={[0.37, 24, 24]} />
        </mesh>

        {/* Signature glossy anime hair highlight halo */}
        <mesh position={[0, 0.24, 0.04]} rotation={[1.38, 0, 0]}>
          <torusGeometry args={[0.355, 0.016, 8, 36, Math.PI]} />
          <meshStandardMaterial color="#FFFFFF" transparent opacity={0.32} roughness={0.1} />
        </mesh>

        {/* 5 Sculpted Anime Front Bangs framing forehead */}
        <mesh position={[0, 0.24, 0.34]} rotation={[0.25, 0, 0]} material={hairMat} castShadow>
          <coneGeometry args={[0.095, 0.28, 12]} />
        </mesh>
        <mesh position={[-0.13, 0.25, 0.32]} rotation={[0.22, -0.15, 0.22]} material={hairMat} castShadow>
          <coneGeometry args={[0.09, 0.29, 12]} />
        </mesh>
        <mesh position={[0.13, 0.25, 0.32]} rotation={[0.22, 0.15, -0.22]} material={hairMat} castShadow>
          <coneGeometry args={[0.09, 0.29, 12]} />
        </mesh>
        <mesh position={[-0.26, 0.18, 0.24]} rotation={[0.15, -0.45, 0.38]} material={hairMat} castShadow>
          <coneGeometry args={[0.085, 0.32, 12]} />
        </mesh>
        <mesh position={[0.26, 0.18, 0.24]} rotation={[0.15, 0.45, -0.38]} material={hairMat} castShadow>
          <coneGeometry args={[0.085, 0.32, 12]} />
        </mesh>

        {/* Long cheek-framing anime side locks */}
        <mesh position={[-0.33, -0.14, 0.15]} rotation={[0.08, 0, 0.14]} material={hairMat} castShadow>
          <capsuleGeometry args={[0.055, 0.34, 8, 14]} />
        </mesh>
        <mesh position={[0.33, -0.14, 0.15]} rotation={[0.08, 0, -0.14]} material={hairMat} castShadow>
          <capsuleGeometry args={[0.055, 0.34, 8, 14]} />
        </mesh>

        {/* Cute bouncing anime Ahoge (top hair tuft) */}
        <mesh ref={ahogeRef} position={[0.04, 0.49, 0.04]} rotation={[0.1, 0, 0.25]} material={hairMat}>
          <coneGeometry args={[0.042, 0.2, 10]} />
        </mesh>

        {/* Dynamic High Anime Ponytail with outfit scrunchie */}
        <group ref={ponytailRef} position={[0, 0.28, -0.36]} rotation={[0.25, 0, 0]}>
          {/* Scrunchie */}
          <mesh rotation={[Math.PI / 2, 0, 0]} material={outfitMat}>
            <torusGeometry args={[0.085, 0.032, 10, 20]} />
          </mesh>
          {/* Flowing layered ponytail */}
          <mesh position={[0, -0.26, -0.12]} rotation={[0.32, 0, 0]} material={hairMat} castShadow>
            <capsuleGeometry args={[0.115, 0.42, 10, 18]} />
          </mesh>
          <mesh position={[0, -0.52, -0.22]} rotation={[0.15, 0, 0]} material={hairMat} castShadow>
            <coneGeometry args={[0.11, 0.32, 14]} />
          </mesh>
        </group>

        {/* Optional Accessories */}
        {appearance.accessory === 'headband' && (
          <mesh position={[0, 0.2, 0.02]} rotation={[0.16, 0, 0]} castShadow>
            <torusGeometry args={[0.395, 0.036, 12, 36]} />
            <meshStandardMaterial color={appearance.outfitColor} roughness={0.35} />
          </mesh>
        )}

        {appearance.accessory === 'glasses' && (
          <group position={[0, 0.02, 0.37]}>
            <mesh position={[-0.14, 0, 0]}>
              <torusGeometry args={[0.095, 0.012, 10, 28]} />
              <meshStandardMaterial color="#18181B" roughness={0.2} metalness={0.75} />
            </mesh>
            <mesh position={[0.14, 0, 0]}>
              <torusGeometry args={[0.095, 0.012, 10, 28]} />
              <meshStandardMaterial color="#18181B" roughness={0.2} metalness={0.75} />
            </mesh>
            <mesh position={[0, 0.01, 0]}>
              <boxGeometry args={[0.09, 0.014, 0.014]} />
              <meshStandardMaterial color="#18181B" roughness={0.2} metalness={0.75} />
            </mesh>
          </group>
        )}

        {/* === LARGE GLOSSY ANIME EYES (LEFT & RIGHT) === */}
        {/* Left Eye */}
        <group ref={leftEyeGroupRef} position={[-0.135, 0.015, 0.335]}>
          {/* Oval sclera */}
          <mesh scale={[1.0, 1.18, 0.55]}>
            <sphereGeometry args={[0.086, 22, 22]} />
            <meshStandardMaterial color="#FFFFFF" roughness={0.12} />
          </mesh>
          {/* Upper dark curved eyelash */}
          <mesh position={[0, 0.03, 0.044]} rotation={[0.12, 0, 0.08]}>
            <torusGeometry args={[0.082, 0.015, 8, 24, Math.PI]} />
            <meshStandardMaterial color="#0F172A" roughness={0.25} />
          </mesh>
          {/* Iris + Pupil + Twin Starry Catchlights */}
          <group ref={leftPupilRef} position={[0, 0, 0.045]}>
            <mesh scale={[0.92, 1.12, 0.35]} material={irisMat}>
              <sphereGeometry args={[0.062, 20, 20]} />
            </mesh>
            <mesh position={[0, 0.006, 0.018]} scale={[0.85, 1.05, 0.3]}>
              <sphereGeometry args={[0.036, 16, 16]} />
              <meshStandardMaterial color="#090D16" roughness={0.05} />
            </mesh>
            {/* Large upper-left sparkle */}
            <mesh position={[-0.022, 0.028, 0.028]}>
              <sphereGeometry args={[0.019, 12, 12]} />
              <meshStandardMaterial color="#FFFFFF" emissive="#FFFFFF" emissiveIntensity={0.9} />
            </mesh>
            {/* Tiny lower-right sparkle */}
            <mesh position={[0.022, -0.024, 0.026]}>
              <sphereGeometry args={[0.01, 10, 10]} />
              <meshStandardMaterial color="#FFFFFF" emissive="#FFFFFF" emissiveIntensity={0.9} />
            </mesh>
          </group>
        </group>

        {/* Right Eye */}
        <group ref={rightEyeGroupRef} position={[0.135, 0.015, 0.335]}>
          <mesh scale={[1.0, 1.18, 0.55]}>
            <sphereGeometry args={[0.086, 22, 22]} />
            <meshStandardMaterial color="#FFFFFF" roughness={0.12} />
          </mesh>
          <mesh position={[0, 0.03, 0.044]} rotation={[0.12, 0, -0.08]}>
            <torusGeometry args={[0.082, 0.015, 8, 24, Math.PI]} />
            <meshStandardMaterial color="#0F172A" roughness={0.25} />
          </mesh>
          <group ref={rightPupilRef} position={[0, 0, 0.045]}>
            <mesh scale={[0.92, 1.12, 0.35]} material={irisMat}>
              <sphereGeometry args={[0.062, 20, 20]} />
            </mesh>
            <mesh position={[0, 0.006, 0.018]} scale={[0.85, 1.05, 0.3]}>
              <sphereGeometry args={[0.036, 16, 16]} />
              <meshStandardMaterial color="#090D16" roughness={0.05} />
            </mesh>
            <mesh position={[-0.022, 0.028, 0.028]}>
              <sphereGeometry args={[0.019, 12, 12]} />
              <meshStandardMaterial color="#FFFFFF" emissive="#FFFFFF" emissiveIntensity={0.9} />
            </mesh>
            <mesh position={[0.022, -0.024, 0.026]}>
              <sphereGeometry args={[0.01, 10, 10]} />
              <meshStandardMaterial color="#FFFFFF" emissive="#FFFFFF" emissiveIntensity={0.9} />
            </mesh>
          </group>
        </group>

        {/* Delicate anime eyebrows */}
        <mesh ref={leftBrowRef} position={[-0.135, 0.21, 0.355]} rotation={[0, 0, Math.PI / 2]} material={hairMat}>
          <capsuleGeometry args={[0.011, 0.085, 6, 10]} />
        </mesh>
        <mesh ref={rightBrowRef} position={[0.135, 0.21, 0.355]} rotation={[0, 0, Math.PI / 2]} material={hairMat}>
          <capsuleGeometry args={[0.011, 0.085, 6, 10]} />
        </mesh>

        {/* Tiny cute anime nose */}
        <mesh position={[0, -0.045, 0.378]} material={skinMat}>
          <sphereGeometry args={[0.018, 12, 12]} />
        </mesh>

        {/* Soft rosy anime cheek blush ovals */}
        <mesh position={[-0.22, -0.09, 0.32]} scale={[1.4, 0.7, 0.4]}>
          <sphereGeometry args={[0.045, 12, 12]} />
          <meshStandardMaterial color="#FB7185" transparent opacity={0.32} roughness={0.8} />
        </mesh>
        <mesh position={[0.22, -0.09, 0.32]} scale={[1.4, 0.7, 0.4]}>
          <sphereGeometry args={[0.045, 12, 12]} />
          <meshStandardMaterial color="#FB7185" transparent opacity={0.32} roughness={0.8} />
        </mesh>

        {/* Expressive anime mouth (lip-synced to Web Audio RMS) */}
        <mesh ref={mouthRef} position={[0, -0.165, 0.348]} scale={[0.85, 0.4, 0.45]}>
          <sphereGeometry args={[0.062, 18, 14]} />
          <meshStandardMaterial color="#E11D48" roughness={0.3} />
        </mesh>
      </group>

      {appearance.accessory === 'whistle' && (
        <group position={[0, 0.56, 0.24]}>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.028, 0.028, 0.095, 16]} />
            <meshStandardMaterial color="#E4E4E7" roughness={0.15} metalness={0.9} />
          </mesh>
        </group>
      )}

      {/* === ANIME ARMS WITH ATHLETIC WRISTBANDS === */}
      <group ref={leftArmRef} position={[-0.24, 0.58, 0]}>
        <mesh position={[-0.06, -0.18, 0]} material={outfitMat} castShadow>
          <capsuleGeometry args={[0.064, 0.22, 8, 16]} />
        </mesh>
        <mesh position={[-0.06, -0.32, 0]} material={skinMat} castShadow>
          <capsuleGeometry args={[0.052, 0.12, 8, 14]} />
        </mesh>
        <mesh position={[-0.06, -0.36, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.054, 0.015, 8, 18]} />
          <meshStandardMaterial color="#F8FAFC" roughness={0.3} />
        </mesh>
        <mesh position={[-0.06, -0.43, 0]} material={skinMat} castShadow>
          <sphereGeometry args={[0.062, 16, 16]} />
        </mesh>
      </group>

      <group ref={rightArmRef} position={[0.24, 0.58, 0]}>
        <mesh position={[0.06, -0.18, 0]} material={outfitMat} castShadow>
          <capsuleGeometry args={[0.064, 0.22, 8, 16]} />
        </mesh>
        <mesh position={[0.06, -0.32, 0]} material={skinMat} castShadow>
          <capsuleGeometry args={[0.052, 0.12, 8, 14]} />
        </mesh>
        <mesh position={[0.06, -0.36, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.054, 0.015, 8, 18]} />
          <meshStandardMaterial color="#F8FAFC" roughness={0.3} />
        </mesh>
        <mesh position={[0.06, -0.43, 0]} material={skinMat} castShadow>
          <sphereGeometry args={[0.062, 16, 16]} />
        </mesh>
      </group>

      {/* === SLENDER ANIME LEGS, KNEE SOCKS & FUTURISTIC SNEAKERS === */}
      {[-0.1, 0.1].map((xPos, idx) => (
        <group key={idx} position={[xPos, -0.08, 0]}>
          {/* Upper leg */}
          <mesh position={[0, 0.02, 0]} material={skinMat} castShadow>
            <capsuleGeometry args={[0.062, 0.16, 8, 16]} />
          </mesh>
          {/* Knee-high white sock */}
          <mesh position={[0, -0.14, 0]} castShadow>
            <capsuleGeometry args={[0.058, 0.16, 8, 16]} />
            <meshStandardMaterial color="#F8FAFC" roughness={0.45} />
          </mesh>
          {/* Futuristic anime sneaker */}
          <mesh position={[0, -0.26, 0.04]} scale={[1.0, 0.72, 1.45]} material={outfitMat} castShadow>
            <sphereGeometry args={[0.082, 18, 16]} />
          </mesh>
          {/* Glowing cyan-white sole */}
          <mesh position={[0, -0.305, 0.04]} scale={[1.05, 0.28, 1.52]}>
            <sphereGeometry args={[0.082, 16, 12]} />
            <meshStandardMaterial
              color="#FFFFFF"
              emissive="#38BDF8"
              emissiveIntensity={0.25}
              roughness={0.2}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

interface ErrorBoundaryProps {
  resetKey: string;
  darkMode: boolean;
  onResetDefault: () => void;
  children: React.ReactNode;
}

class CanvasErrorBoundary extends Component<
  ErrorBoundaryProps,
  { hasError: boolean; errorMessage: string }
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Không thể tải tệp mô hình 3D (.glb).',
    };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2.5 px-4 text-center">
          <p className="text-xs font-semibold text-rose-500">Lỗi tải Model 3D</p>
          <p
            className={`max-w-[260px] break-words text-[11px] leading-relaxed ${
              this.props.darkMode ? 'text-zinc-400' : 'text-zinc-600'
            }`}
          >
            {this.state.errorMessage}
          </p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, errorMessage: '' });
              this.props.onResetDefault();
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-600 active:scale-95"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Đặt lại model mặc định
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function CoachCharacter3D({
  mood,
  appearance,
  phrases,
  voiceGender = 'female',
  globalCoach,
  customGlbUrl,
  overrideScale,
  overrideYOffset,
  compact = false,
  darkMode = true,
  onResetDefaultModel,
}: CoachCharacter3DProps) {
  const safeAppearance = appearance || DEFAULT_COACH_APPEARANCE;
  const safePhrases = phrases || DEFAULT_COACH_PHRASES;
  const meta = MOOD_META[mood];

  const [phraseIndex, setPhraseIndex] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isLoadingVoice, setIsLoadingVoice] = useState(false);
  const [muted, setMuted] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [forceDefaultModel, setForceDefaultModel] = useState(false);
  const pointerRef = useRef({ x: 0, y: 0 });

  const moodPhrases: CoachPhraseEntry[] = useMemo(() => {
    const list = safePhrases[mood];
    return Array.isArray(list) && list.length > 0 ? list : DEFAULT_COACH_PHRASES[mood];
  }, [safePhrases, mood]);

  const currentEntry = moodPhrases[phraseIndex % moodPhrases.length] || moodPhrases[0];

  const rawGlbUrl = globalCoach?.glb_url || customGlbUrl || null;
  const activeGlbUrl = forceDefaultModel ? null : rawGlbUrl;
  const activeScale =
    overrideScale !== null && overrideScale !== undefined
      ? overrideScale
      : globalCoach?.glb_url
        ? globalCoach.model_scale
        : 1.0;
  const activeYOffset =
    overrideYOffset !== null && overrideYOffset !== undefined
      ? overrideYOffset
      : globalCoach?.glb_url
        ? globalCoach.model_y_offset
        : 0.0;

  useEffect(() => {
    setForceDefaultModel(false);
  }, [rawGlbUrl]);

  useEffect(() => {
    setPhraseIndex(0);
  }, [mood]);

  useEffect(() => {
    return () => {
      coachVoiceEngine.stop();
    };
  }, []);

  const handleToggleMute = () => {
    if (!muted) {
      coachVoiceEngine.stop();
      setIsSpeaking(false);
      setIsLoadingVoice(false);
    }
    setMuted((m) => !m);
  };

  const speakPhrase = useCallback(
    async (entry: CoachPhraseEntry) => {
      setVoiceError(null);
      if (muted) return;
      setIsLoadingVoice(true);
      await coachVoiceEngine.speak({
        text: entry.text,
        audioUrl: entry.audioUrl || null,
        voiceGender,
        onStart: () => {
          setIsLoadingVoice(false);
          setIsSpeaking(true);
        },
        onEnd: () => {
          setIsLoadingVoice(false);
          setIsSpeaking(false);
        },
        onError: (msg) => {
          setIsLoadingVoice(false);
          setIsSpeaking(false);
          setVoiceError(msg);
        },
      });
    },
    [muted, voiceGender],
  );

  const handleTriggerSpeak = () => {
    if (isSpeaking || isLoadingVoice) {
      coachVoiceEngine.stop();
      setIsSpeaking(false);
      setIsLoadingVoice(false);
      return;
    }
    const nextIdx = (phraseIndex + 1) % moodPhrases.length;
    setPhraseIndex(nextIdx);
    const chosen = moodPhrases[nextIdx] || currentEntry;
    if (chosen) {
      void speakPhrase(chosen);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    pointerRef.current.x = THREE.MathUtils.clamp(nx, -1, 1);
    pointerRef.current.y = THREE.MathUtils.clamp(ny, -1, 1);
  };

  const handlePointerLeave = () => {
    pointerRef.current.x = 0;
    pointerRef.current.y = 0;
  };

  const handleResetDefault = () => {
    setForceDefaultModel(true);
    if (onResetDefaultModel) {
      void onResetDefaultModel();
    }
  };

  return (
    <div
      className={`glass-card relative flex flex-col justify-between overflow-hidden ${
        compact ? 'h-[256px] p-4' : 'h-full min-h-[340px] p-5'
      }`}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      {/* Top VisionOS glass status + audio controls */}
      <div className="relative z-10 flex items-center justify-between gap-2">
        <span className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold">
          <span
            className={`h-2 w-2 rounded-full shadow-sm ${isSpeaking ? 'animate-ping' : ''}`}
            style={{
              backgroundColor: meta.dotColor,
              boxShadow: `0 0 10px ${meta.dotColor}`,
            }}
          />
          {meta.label}
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? 'Bật tiếng Coach' : 'Tắt tiếng Coach'}
            className="glass-pill flex h-8 w-8 items-center justify-center rounded-full transition hover:scale-105 active:scale-95"
          >
            {muted ? <VolumeX className="h-3.5 w-3.5 text-rose-500" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={handleTriggerSpeak}
            disabled={muted}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition active:scale-95 disabled:opacity-40 ${
              isSpeaking
                ? 'btn-luminous'
                : 'glass-pill hover:scale-105'
            }`}
          >
            {isLoadingVoice ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
            {isLoadingVoice ? '...' : isSpeaking ? 'Dừng' : 'Nói'}
          </button>
        </div>
      </div>

      {/* Volumetric Studio-Lit Spatial Pedestal */}
      <div
        onClick={handleTriggerSpeak}
        className={`relative w-full flex-1 cursor-pointer select-none ${
          compact ? 'min-h-[145px]' : 'min-h-[205px]'
        }`}
        title="Chạm để nghe Coach nhắc nhở"
      >
        <div
          className="pointer-events-none absolute inset-x-8 top-4 bottom-6 rounded-full opacity-30 blur-3xl transition-colors duration-700"
          style={{
            background: `radial-gradient(circle, ${meta.rimColor} 0%, transparent 72%)`,
          }}
        />
        <div className="pointer-events-none absolute inset-x-12 bottom-2 h-6 rounded-full bg-cyan-400/15 blur-xl" />

        <CanvasErrorBoundary
          resetKey={activeGlbUrl || 'default'}
          darkMode={darkMode}
          onResetDefault={handleResetDefault}
        >
          <Canvas
            dpr={[1, 1.5]}
            camera={{ position: [0, 0.15, 2.95], fov: 36 }}
            gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          >
            <ambientLight intensity={0.85} />
            <directionalLight position={[2.5, 4, 3]} intensity={1.4} castShadow />
            <directionalLight position={[-2.5, 2, -2]} intensity={0.85} color={meta.rimColor} />
            <Suspense
              fallback={
                <SculptedTrainerMesh
                  mood={mood}
                  appearance={safeAppearance}
                  pointerRef={pointerRef}
                />
              }
            >
              <Environment resolution={256}>
                <Lightformer
                  form="rect"
                  intensity={2.2}
                  position={[0, 4, 4]}
                  scale={[6, 3, 1]}
                  color="#ffffff"
                />
                <Lightformer
                  form="circle"
                  intensity={1.5}
                  position={[-4, 2, 2]}
                  scale={4}
                  color="#a7f3d0"
                />
                <Lightformer
                  form="circle"
                  intensity={1.5}
                  position={[4, 2, -2]}
                  scale={4}
                  color="#bae6fd"
                />
                <Lightformer
                  form="rect"
                  intensity={0.9}
                  position={[0, -3, 2]}
                  scale={[6, 2, 1]}
                  color="#e2e8f0"
                />
              </Environment>
              {activeGlbUrl ? (
                <CustomGlbModel
                  key={activeGlbUrl}
                  url={activeGlbUrl}
                  mood={mood}
                  modelScale={activeScale}
                  modelYOffset={activeYOffset}
                  pointerRef={pointerRef}
                />
              ) : (
                <SculptedTrainerMesh
                  mood={mood}
                  appearance={safeAppearance}
                  pointerRef={pointerRef}
                />
              )}
            </Suspense>
            <ContactShadows position={[0, -0.95, 0]} opacity={0.35} scale={3.0} blur={2.4} />
          </Canvas>
        </CanvasErrorBoundary>
      </div>

      {/* Floating VisionOS Liquid Glass Speech Bubble */}
      <div className="glass-card-inner relative z-10 px-4 py-2.5 text-xs leading-relaxed">
        <p className="line-clamp-2 font-medium">&ldquo;{currentEntry?.text}&rdquo;</p>
        {voiceError && (
          <p className="mt-1 text-[11px] font-medium text-rose-500">{voiceError}</p>
        )}
      </div>
    </div>
  );
}
