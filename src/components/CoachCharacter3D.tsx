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
import { ContactShadows, Environment, Lightformer, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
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
    const cloned = gltf.scene.clone(true);
    cloned.updateMatrixWorld(true);

    // Compute Box3, auto-scale to uniform 1.8 unit height, and center inside camera view
    const box = new THREE.Box3().setFromObject(cloned);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const refHeight = size.y > 0.001 ? size.y : Math.max(size.x, size.z, 0.01);
    const normScale = 1.8 / refHeight;
    cloned.scale.setScalar(normScale);
    cloned.position.set(
      -center.x * normScale,
      -center.y * normScale,
      -center.z * normScale,
    );

    const morphBindings: MorphBinding[] = [];
    let jawBone: THREE.Object3D | null = null;
    let jawBaseRotX = 0;
    let headBone: THREE.Object3D | null = null;
    let headBaseRotX = 0;
    let headBaseRotY = 0;

    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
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
      scene: cloned,
      morphBindings,
      hasMouthMorphs,
      jawBone: jawBone as THREE.Object3D | null,
      jawBaseRotX,
      headBone: headBone as THREE.Object3D | null,
      headBaseRotX,
      headBaseRotY,
    };
  }, [gltf.scene]);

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
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftPupilRef = useRef<THREE.Mesh>(null);
  const rightPupilRef = useRef<THREE.Mesh>(null);
  const leftEyeGroupRef = useRef<THREE.Group>(null);
  const rightEyeGroupRef = useRef<THREE.Group>(null);
  const leftBrowRef = useRef<THREE.Mesh>(null);
  const rightBrowRef = useRef<THREE.Mesh>(null);
  const mouthRef = useRef<THREE.Mesh>(null);

  const smoothAmpRef = useRef(0);
  const blinkStateRef = useRef({ nextBlink: 2.5, progress: 0 });

  const skinMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: appearance.skinTone,
        roughness: 0.45,
        metalness: 0.05,
      }),
    [appearance.skinTone],
  );

  const outfitMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: appearance.outfitColor,
        roughness: 0.35,
        metalness: 0.14,
      }),
    [appearance.outfitColor],
  );

  const hairMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: appearance.hairColor,
        roughness: 0.62,
        metalness: 0.08,
      }),
    [appearance.hairColor],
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
          ? Math.abs(Math.sin(t * 2.6)) * 0.055
          : Math.sin(t * 2.0) * 0.028;
      rootRef.current.position.y = -0.5 + idleY + amp * 0.025;
      rootRef.current.rotation.y = THREE.MathUtils.lerp(
        rootRef.current.rotation.y,
        pointerRef.current.x * 0.22,
        delta * 5,
      );
    }

    if (headGroupRef.current) {
      const talkNod = amp > 0.03 ? Math.sin(t * 15) * amp * 0.08 : 0;
      const targetHeadY = pointerRef.current.x * 0.42;
      const targetHeadX = -pointerRef.current.y * 0.22 + (mood === 'lazy_log' ? 0.12 : 0) + talkNod;
      const targetHeadZ = mood === 'weight_up' ? 0.12 : mood === 'over_calories' ? -0.05 : 0;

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

    const pupilX = THREE.MathUtils.clamp(pointerRef.current.x * 0.026, -0.028, 0.028);
    const pupilY = THREE.MathUtils.clamp(pointerRef.current.y * 0.018, -0.02, 0.02);
    if (leftPupilRef.current && rightPupilRef.current) {
      leftPupilRef.current.position.x = THREE.MathUtils.lerp(
        leftPupilRef.current.position.x,
        pupilX,
        delta * 12,
      );
      leftPupilRef.current.position.y = THREE.MathUtils.lerp(
        leftPupilRef.current.position.y,
        pupilY,
        delta * 12,
      );
      rightPupilRef.current.position.x = THREE.MathUtils.lerp(
        rightPupilRef.current.position.x,
        pupilX,
        delta * 12,
      );
      rightPupilRef.current.position.y = THREE.MathUtils.lerp(
        rightPupilRef.current.position.y,
        pupilY,
        delta * 12,
      );
    }

    if (t > blinkStateRef.current.nextBlink) {
      blinkStateRef.current.progress += delta * 14;
      if (blinkStateRef.current.progress >= Math.PI) {
        blinkStateRef.current.progress = 0;
        blinkStateRef.current.nextBlink = t + 2.4 + Math.random() * 2.6;
      }
    }
    const blinkScaleY = Math.max(0.08, 1 - Math.sin(blinkStateRef.current.progress) * 0.92);
    if (leftEyeGroupRef.current && rightEyeGroupRef.current) {
      leftEyeGroupRef.current.scale.y = blinkScaleY;
      rightEyeGroupRef.current.scale.y = blinkScaleY;
    }

    if (leftBrowRef.current && rightBrowRef.current) {
      let leftAngle = 0;
      let rightAngle = 0;
      let browY = 0.21;
      if (mood === 'over_calories') {
        leftAngle = -0.28;
        rightAngle = 0.28;
        browY = 0.19;
      } else if (mood === 'weight_up') {
        leftAngle = 0.16;
        rightAngle = -0.05;
        browY = 0.22;
      } else if (mood === 'on_track') {
        leftAngle = 0.08;
        rightAngle = -0.08;
        browY = 0.23;
      }
      leftBrowRef.current.rotation.z = THREE.MathUtils.lerp(
        leftBrowRef.current.rotation.z,
        leftAngle,
        delta * 6,
      );
      rightBrowRef.current.rotation.z = THREE.MathUtils.lerp(
        rightBrowRef.current.rotation.z,
        rightAngle,
        delta * 6,
      );
      leftBrowRef.current.position.y = browY;
      rightBrowRef.current.position.y = browY;
    }

    if (mouthRef.current) {
      if (amp > 0.02) {
        const openY = 0.3 + amp * 1.45;
        const openX = 0.85 + Math.sin(t * 20) * amp * 0.25;
        mouthRef.current.scale.y = THREE.MathUtils.lerp(mouthRef.current.scale.y, openY, delta * 22);
        mouthRef.current.scale.x = THREE.MathUtils.lerp(mouthRef.current.scale.x, openX, delta * 22);
      } else {
        const idleMouthY = mood === 'on_track' ? 0.55 : mood === 'over_calories' ? 0.35 : 0.26;
        const idleMouthX = mood === 'on_track' ? 1.1 : 0.85;
        mouthRef.current.scale.y = THREE.MathUtils.lerp(mouthRef.current.scale.y, idleMouthY, delta * 10);
        mouthRef.current.scale.x = THREE.MathUtils.lerp(mouthRef.current.scale.x, idleMouthX, delta * 10);
      }
    }

    if (leftArmRef.current && rightArmRef.current) {
      const talkGesture = amp > 0.03 ? Math.sin(t * 10) * amp * 0.2 : 0;
      let lZ = 0.25;
      let rZ = -0.25;
      let lX = 0;
      let rX = 0;

      if (mood === 'over_calories') {
        lZ = 0.68;
        rZ = -0.68;
        lX = 0.15 + talkGesture;
        rX = 0.15 - talkGesture;
      } else if (mood === 'on_track') {
        lZ = 0.35;
        rZ = -2.45 + Math.sin(t * 4.5) * 0.16;
        rX = -0.25;
      } else if (mood === 'weight_up') {
        lZ = 0.2;
        rZ = -1.25;
        rX = -0.95;
      } else {
        lZ = 0.45;
        rZ = -0.45;
        lX = -0.55;
        rX = -0.55 + Math.sin(t * 3) * 0.1;
      }

      leftArmRef.current.rotation.z = THREE.MathUtils.lerp(leftArmRef.current.rotation.z, lZ, delta * 5);
      rightArmRef.current.rotation.z = THREE.MathUtils.lerp(rightArmRef.current.rotation.z, rZ, delta * 5);
      leftArmRef.current.rotation.x = THREE.MathUtils.lerp(leftArmRef.current.rotation.x, lX, delta * 5);
      rightArmRef.current.rotation.x = THREE.MathUtils.lerp(rightArmRef.current.rotation.x, rX, delta * 5);
    }
  });

  return (
    <group ref={rootRef} position={[0, -0.5, 0]}>
      <mesh position={[0, 0.35, 0]} castShadow receiveShadow material={outfitMat}>
        <capsuleGeometry args={[0.31, 0.48, 12, 24]} />
      </mesh>
      <mesh position={[0, 0.65, 0.22]} rotation={[0.2, 0, 0]}>
        <torusGeometry args={[0.14, 0.025, 10, 24, Math.PI]} />
        <meshStandardMaterial color="#FAFAFA" roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.45, 0.3]} castShadow>
        <boxGeometry args={[0.16, 0.055, 0.04]} />
        <meshStandardMaterial color="#FAFAFA" roughness={0.25} metalness={0.3} />
      </mesh>
      <mesh position={[0, 0.78, 0]} material={skinMat} castShadow>
        <cylinderGeometry args={[0.1, 0.12, 0.18, 18]} />
      </mesh>

      <group ref={headGroupRef} position={[0, 1.15, 0]}>
        <mesh castShadow receiveShadow material={skinMat}>
          <sphereGeometry args={[0.38, 32, 32]} />
        </mesh>
        <mesh position={[-0.37, -0.02, 0]} material={skinMat}>
          <sphereGeometry args={[0.075, 16, 16]} />
        </mesh>
        <mesh position={[0.37, -0.02, 0]} material={skinMat}>
          <sphereGeometry args={[0.075, 16, 16]} />
        </mesh>

        <mesh position={[0, 0.12, -0.04]} material={hairMat} castShadow>
          <sphereGeometry args={[0.39, 28, 24, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
        </mesh>
        <mesh position={[-0.12, 0.36, 0.14]} rotation={[0.25, 0, 0.22]} material={hairMat} castShadow>
          <capsuleGeometry args={[0.09, 0.18, 8, 16]} />
        </mesh>
        <mesh position={[0.12, 0.37, 0.12]} rotation={[0.2, 0, -0.2]} material={hairMat} castShadow>
          <capsuleGeometry args={[0.085, 0.16, 8, 16]} />
        </mesh>

        {appearance.accessory === 'headband' && (
          <mesh position={[0, 0.16, 0.01]} rotation={[0.12, 0, 0]} castShadow>
            <torusGeometry args={[0.382, 0.042, 12, 36]} />
            <meshStandardMaterial color={appearance.outfitColor} roughness={0.4} metalness={0.1} />
          </mesh>
        )}

        {appearance.accessory === 'glasses' && (
          <group position={[0, 0.05, 0.36]}>
            <mesh position={[-0.13, 0, 0]}>
              <torusGeometry args={[0.085, 0.014, 10, 24]} />
              <meshStandardMaterial color="#18181B" roughness={0.2} metalness={0.7} />
            </mesh>
            <mesh position={[0.13, 0, 0]}>
              <torusGeometry args={[0.085, 0.014, 10, 24]} />
              <meshStandardMaterial color="#18181B" roughness={0.2} metalness={0.7} />
            </mesh>
            <mesh position={[0, 0.01, 0]}>
              <boxGeometry args={[0.09, 0.016, 0.016]} />
              <meshStandardMaterial color="#18181B" roughness={0.2} metalness={0.7} />
            </mesh>
          </group>
        )}

        <group ref={leftEyeGroupRef} position={[-0.13, 0.05, 0.33]}>
          <mesh>
            <sphereGeometry args={[0.068, 18, 18]} />
            <meshStandardMaterial color="#FFFFFF" roughness={0.15} />
          </mesh>
          <mesh ref={leftPupilRef} position={[0, 0, 0.052]}>
            <sphereGeometry args={[0.036, 16, 16]} />
            <meshStandardMaterial color="#111827" roughness={0.1} metalness={0.2} />
          </mesh>
        </group>

        <group ref={rightEyeGroupRef} position={[0.13, 0.05, 0.33]}>
          <mesh>
            <sphereGeometry args={[0.068, 18, 18]} />
            <meshStandardMaterial color="#FFFFFF" roughness={0.15} />
          </mesh>
          <mesh ref={rightPupilRef} position={[0, 0, 0.052]}>
            <sphereGeometry args={[0.036, 16, 16]} />
            <meshStandardMaterial color="#111827" roughness={0.1} metalness={0.2} />
          </mesh>
        </group>

        <mesh ref={leftBrowRef} position={[-0.13, 0.21, 0.34]} material={hairMat}>
          <capsuleGeometry args={[0.018, 0.085, 6, 10]} />
        </mesh>
        <mesh ref={rightBrowRef} position={[0.13, 0.21, 0.34]} material={hairMat}>
          <capsuleGeometry args={[0.018, 0.085, 6, 10]} />
        </mesh>

        <mesh position={[0, -0.02, 0.37]} material={skinMat}>
          <sphereGeometry args={[0.036, 14, 14]} />
        </mesh>

        <mesh position={[-0.22, -0.06, 0.31]}>
          <sphereGeometry args={[0.045, 12, 12]} />
          <meshStandardMaterial color="#FB7185" transparent opacity={0.25} roughness={0.8} />
        </mesh>
        <mesh position={[0.22, -0.06, 0.31]}>
          <sphereGeometry args={[0.045, 12, 12]} />
          <meshStandardMaterial color="#FB7185" transparent opacity={0.25} roughness={0.8} />
        </mesh>

        <mesh ref={mouthRef} position={[0, -0.15, 0.345]} scale={[0.9, 0.4, 0.5]}>
          <sphereGeometry args={[0.075, 18, 14]} />
          <meshStandardMaterial color="#9F1239" roughness={0.35} />
        </mesh>
      </group>

      {appearance.accessory === 'whistle' && (
        <group position={[0, 0.52, 0.33]}>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.035, 0.035, 0.11, 16]} />
            <meshStandardMaterial color="#E4E4E7" roughness={0.15} metalness={0.9} />
          </mesh>
        </group>
      )}

      <group ref={leftArmRef} position={[-0.36, 0.62, 0]}>
        <mesh position={[-0.08, -0.22, 0]} material={outfitMat} castShadow>
          <capsuleGeometry args={[0.095, 0.22, 8, 16]} />
        </mesh>
        <mesh position={[-0.08, -0.44, 0]} material={skinMat} castShadow>
          <sphereGeometry args={[0.09, 16, 16]} />
        </mesh>
      </group>

      <group ref={rightArmRef} position={[0.36, 0.62, 0]}>
        <mesh position={[0.08, -0.22, 0]} material={outfitMat} castShadow>
          <capsuleGeometry args={[0.095, 0.22, 8, 16]} />
        </mesh>
        <mesh position={[0.08, -0.44, 0]} material={skinMat} castShadow>
          <sphereGeometry args={[0.09, 16, 16]} />
        </mesh>
      </group>

      <mesh position={[-0.14, -0.15, 0]} castShadow>
        <capsuleGeometry args={[0.105, 0.28, 8, 16]} />
        <meshStandardMaterial color="#18181B" roughness={0.55} />
      </mesh>
      <mesh position={[0.14, -0.15, 0]} castShadow>
        <capsuleGeometry args={[0.105, 0.28, 8, 16]} />
        <meshStandardMaterial color="#18181B" roughness={0.55} />
      </mesh>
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
