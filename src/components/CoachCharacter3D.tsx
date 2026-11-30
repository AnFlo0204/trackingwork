'use client';

import {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { ContactShadows, Environment, RoundedBox, useGLTF } from '@react-three/drei';
import { Volume2 } from 'lucide-react';
import * as THREE from 'three';
import {
  DEFAULT_COACH_APPEARANCE,
  type CoachAppearance,
  type CoachMood,
} from '@/lib/healthTypes';

interface CoachCharacter3DProps {
  mood: CoachMood;
  phrase: string;
  appearance?: CoachAppearance | null;
  customGlbUrl?: string | null;
  speechTriggerKey?: number;
  darkMode?: boolean;
}

class CanvasErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: ReactNode; children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

export function speakCoachPhrase(
  text: string,
  callbacks?: {
    onStart?: () => void;
    onSyllable?: () => void;
    onEnd?: () => void;
  },
): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
    callbacks?.onEnd?.();
    return () => undefined;
  }

  let pulseTimer: ReturnType<typeof setInterval> | null = null;
  let cancelled = false;

  const stop = () => {
    cancelled = true;
    if (pulseTimer) {
      clearInterval(pulseTimer);
      pulseTimer = null;
    }
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore speech cancel errors
    }
  };

  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'vi-VN';
    utter.rate = 1.03;
    utter.pitch = 1.02;

    const voices = window.speechSynthesis.getVoices();
    const viVoice =
      voices.find((v) => v.lang.toLowerCase().startsWith('vi')) ||
      voices.find((v) => v.name.toLowerCase().includes('vietnam'));
    if (viVoice) utter.voice = viVoice;

    const wordsCount = Math.max(4, text.trim().split(/\s+/).length);
    const estDurationMs = Math.min(8000, Math.max(1500, wordsCount * 310));
    let fallbackTimeout: ReturnType<typeof setTimeout> | null = null;

    const finish = () => {
      if (pulseTimer) {
        clearInterval(pulseTimer);
        pulseTimer = null;
      }
      if (fallbackTimeout) {
        clearTimeout(fallbackTimeout);
        fallbackTimeout = null;
      }
      if (!cancelled) callbacks?.onEnd?.();
    };

    utter.onstart = () => {
      if (cancelled) return;
      callbacks?.onStart?.();
      pulseTimer = setInterval(() => {
        if (!cancelled) callbacks?.onSyllable?.();
      }, 115);
    };
    utter.onboundary = () => {
      if (!cancelled) callbacks?.onSyllable?.();
    };
    utter.onend = finish;
    utter.onerror = finish;

    // Start immediately so browsers where onstart lags still animate mouth cleanly
    callbacks?.onStart?.();
    pulseTimer = setInterval(() => {
      if (!cancelled) callbacks?.onSyllable?.();
    }, 125);
    fallbackTimeout = setTimeout(finish, estDurationMs);

    window.speechSynthesis.speak(utter);
  } catch {
    callbacks?.onEnd?.();
  }

  return stop;
}

function CustomGlbModel({
  url,
  mood,
  isSpeaking,
}: {
  url: string;
  mood: CoachMood;
  isSpeaking: boolean;
}) {
  const gltf = useGLTF(url);
  const groupRef = useRef<THREE.Group>(null);
  const cloned = useMemo(() => gltf.scene.clone(), [gltf.scene]);

  useFrame((state) => {
    if (!groupRef.current) return;
    const t = state.clock.getElapsedTime();
    const bob = mood === 'on_track' ? Math.abs(Math.sin(t * 4)) * 0.05 : Math.sin(t * 2) * 0.02;
    groupRef.current.position.y = -0.75 + bob;
    if (mood === 'over_calories') {
      groupRef.current.rotation.y = Math.sin(t * 8) * 0.22;
    } else if (isSpeaking) {
      groupRef.current.rotation.y = Math.sin(t * 3.5) * 0.08;
    } else {
      groupRef.current.rotation.y = THREE.MathUtils.lerp(groupRef.current.rotation.y, 0, 0.08);
    }
  });

  return (
    <group ref={groupRef} scale={1.15}>
      <primitive object={cloned} />
    </group>
  );
}

function SculptedTrainerMesh({
  mood,
  appearance,
  isSpeaking,
  syllablePulse,
  pointerRef,
}: {
  mood: CoachMood;
  appearance: CoachAppearance;
  isSpeaking: boolean;
  syllablePulse: number;
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const torsoRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const leftForearmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const rightForearmRef = useRef<THREE.Group>(null);
  const thumbRef = useRef<THREE.Mesh>(null);
  const leftPupilRef = useRef<THREE.Mesh>(null);
  const rightPupilRef = useRef<THREE.Mesh>(null);
  const leftLidRef = useRef<THREE.Mesh>(null);
  const rightLidRef = useRef<THREE.Mesh>(null);
  const leftBrowRef = useRef<THREE.Mesh>(null);
  const rightBrowRef = useRef<THREE.Mesh>(null);
  const jawRef = useRef<THREE.Group>(null);

  const moodAccent =
    mood === 'over_calories'
      ? '#F43F5E'
      : mood === 'weight_up'
        ? '#F59E0B'
        : mood === 'lazy_log'
          ? '#F59E0B'
          : '#10B981';

  useFrame((state, delta) => {
    const t = state.clock.getElapsedTime();
    const k = Math.min(1, delta * 9);

    // 1. Root bounce & breathing
    if (rootRef.current) {
      const targetY =
        mood === 'on_track'
          ? -0.22 + Math.abs(Math.sin(t * 4.5)) * 0.055
          : -0.24 + Math.sin(t * 2.2) * 0.015;
      rootRef.current.position.y = THREE.MathUtils.lerp(rootRef.current.position.y, targetY, k);
    }

    // 2. Head tracking + mood expressions
    if (headRef.current) {
      const ptrX = THREE.MathUtils.clamp(pointerRef.current.x, -1, 1);
      const ptrY = THREE.MathUtils.clamp(pointerRef.current.y, -1, 1);

      let targetYaw = ptrX * 0.25;
      let targetPitch = -ptrY * 0.14;
      let targetRoll = 0;

      if (mood === 'over_calories') {
        targetYaw = Math.sin(t * 9.5) * 0.24;
        targetPitch = 0.08;
      } else if (mood === 'weight_up') {
        targetRoll = -0.14;
        targetPitch = 0.12 + Math.sin(t * 1.8) * 0.03;
      } else if (mood === 'lazy_log') {
        targetYaw = ptrX * 0.18 + Math.sin(t * 2.4) * 0.08;
        targetRoll = 0.08;
      } else if (isSpeaking) {
        targetPitch += Math.sin(t * 7) * 0.04;
      }

      headRef.current.rotation.y = THREE.MathUtils.lerp(headRef.current.rotation.y, targetYaw, k);
      headRef.current.rotation.x = THREE.MathUtils.lerp(headRef.current.rotation.x, targetPitch, k);
      headRef.current.rotation.z = THREE.MathUtils.lerp(headRef.current.rotation.z, targetRoll, k);
    }

    // 3. Eye pupil tracking + natural blink every ~3.4s
    const px = THREE.MathUtils.clamp(pointerRef.current.x, -1, 1) * 0.032;
    const py = THREE.MathUtils.clamp(pointerRef.current.y, -1, 1) * 0.025;
    if (leftPupilRef.current && rightPupilRef.current) {
      leftPupilRef.current.position.x = THREE.MathUtils.lerp(leftPupilRef.current.position.x, -0.115 + px, k * 1.5);
      leftPupilRef.current.position.y = THREE.MathUtils.lerp(leftPupilRef.current.position.y, 0.04 + py, k * 1.5);
      rightPupilRef.current.position.x = THREE.MathUtils.lerp(rightPupilRef.current.position.x, 0.115 + px, k * 1.5);
      rightPupilRef.current.position.y = THREE.MathUtils.lerp(rightPupilRef.current.position.y, 0.04 + py, k * 1.5);
    }

    const blinkPhase = t % 3.4;
    const isBlinking = blinkPhase > 3.24;
    const lidScale = isBlinking ? 1 : 0.06;
    if (leftLidRef.current && rightLidRef.current) {
      leftLidRef.current.scale.y = THREE.MathUtils.lerp(leftLidRef.current.scale.y, lidScale, 0.45);
      rightLidRef.current.scale.y = THREE.MathUtils.lerp(rightLidRef.current.scale.y, lidScale, 0.45);
    }

    // 4. Dynamic Eyebrows
    if (leftBrowRef.current && rightBrowRef.current) {
      let lRot = 0;
      let rRot = 0;
      let browY = 0.145;
      if (mood === 'over_calories') {
        lRot = -0.32;
        rRot = 0.32;
        browY = 0.125;
      } else if (mood === 'weight_up') {
        lRot = 0.22;
        rRot = -0.22;
        browY = 0.148;
      } else if (mood === 'lazy_log') {
        lRot = 0.05;
        rRot = -0.2;
        browY = 0.158;
      } else {
        lRot = 0.08;
        rRot = -0.08;
        browY = 0.16;
      }
      leftBrowRef.current.rotation.z = THREE.MathUtils.lerp(leftBrowRef.current.rotation.z, lRot, k);
      rightBrowRef.current.rotation.z = THREE.MathUtils.lerp(rightBrowRef.current.rotation.z, rRot, k);
      leftBrowRef.current.position.y = THREE.MathUtils.lerp(leftBrowRef.current.position.y, browY, k);
      rightBrowRef.current.position.y = THREE.MathUtils.lerp(rightBrowRef.current.position.y, browY, k);
    }

    // 5. Real-time Lip-Sync Jaw Animation
    if (jawRef.current) {
      const openAmt = isSpeaking
        ? 0.04 + Math.abs(Math.sin(t * 17 + syllablePulse * 0.9)) * 0.11
        : mood === 'over_calories'
          ? 0.03
          : 0.015;
      jawRef.current.position.y = THREE.MathUtils.lerp(jawRef.current.position.y, -0.145 - openAmt * 0.35, 0.4);
      jawRef.current.scale.y = THREE.MathUtils.lerp(
        jawRef.current.scale.y,
        isSpeaking ? 0.8 + openAmt * 7.5 : 0.45,
        0.4,
      );
    }

    // 6. 4 Distinct Articulated Body Poses
    if (
      leftArmRef.current &&
      leftForearmRef.current &&
      rightArmRef.current &&
      rightForearmRef.current
    ) {
      let laX = 0;
      let laZ = 0.25;
      let lfX = -0.25;
      let lfZ = 0;
      let raX = 0;
      let raZ = -0.25;
      let rfX = -0.25;
      let rfZ = 0;

      if (mood === 'over_calories') {
        // Crossed angry arms across chest
        laX = -0.65;
        laZ = -0.55;
        lfX = -1.15;
        lfZ = -0.65;
        raX = -0.65;
        raZ = 0.55;
        rfX = -1.15;
        rfZ = 0.65;
      } else if (mood === 'weight_up') {
        // Hand-on-chin disappointment
        laX = -0.45;
        laZ = -0.35;
        lfX = -0.9;
        lfZ = -0.55;
        raX = -1.15;
        raZ = 0.25;
        rfX = -1.55;
        rfZ = 0.45;
      } else if (mood === 'lazy_log') {
        // Left hand on hip, right arm pointing impatiently forward
        laX = 0.1;
        laZ = 0.55;
        lfX = -0.2;
        lfZ = -0.95;
        raX = -1.35 + Math.sin(t * 5) * 0.09;
        raZ = -0.12;
        rfX = -0.15;
        rfZ = 0;
      } else {
        // Celebratory thumbs-up bounce
        laX = 0.1;
        laZ = 0.32;
        lfX = -0.35;
        lfZ = 0;
        raX = -0.95 + Math.sin(t * 4.5) * 0.08;
        raZ = -0.45;
        rfX = -0.85;
        rfZ = 0.15;
      }

      leftArmRef.current.rotation.x = THREE.MathUtils.lerp(leftArmRef.current.rotation.x, laX, k);
      leftArmRef.current.rotation.z = THREE.MathUtils.lerp(leftArmRef.current.rotation.z, laZ, k);
      leftForearmRef.current.rotation.x = THREE.MathUtils.lerp(leftForearmRef.current.rotation.x, lfX, k);
      leftForearmRef.current.rotation.z = THREE.MathUtils.lerp(leftForearmRef.current.rotation.z, lfZ, k);

      rightArmRef.current.rotation.x = THREE.MathUtils.lerp(rightArmRef.current.rotation.x, raX, k);
      rightArmRef.current.rotation.z = THREE.MathUtils.lerp(rightArmRef.current.rotation.z, raZ, k);
      rightForearmRef.current.rotation.x = THREE.MathUtils.lerp(rightForearmRef.current.rotation.x, rfX, k);
      rightForearmRef.current.rotation.z = THREE.MathUtils.lerp(rightForearmRef.current.rotation.z, rfZ, k);
    }

    if (thumbRef.current) {
      const showThumb = mood === 'on_track' ? 1 : 0.01;
      thumbRef.current.scale.setScalar(THREE.MathUtils.lerp(thumbRef.current.scale.x, showThumb, k));
    }
  });

  return (
    <group ref={rootRef} position={[0, -0.22, 0]}>
      {/* Athletic Torso */}
      <group ref={torsoRef} position={[0, 0.15, 0]}>
        <RoundedBox args={[0.72, 0.82, 0.44]} radius={0.18} smoothness={4}>
          <meshStandardMaterial color={appearance.outfitColor} roughness={0.42} metalness={0.08} />
        </RoundedBox>
        {/* Collar / Chest Accent */}
        <mesh position={[0, 0.38, 0.03]}>
          <torusGeometry args={[0.16, 0.045, 12, 24]} />
          <meshStandardMaterial color="#FFFFFF" roughness={0.35} />
        </mesh>
        {/* Semantic Mood Chest Badge */}
        <mesh position={[0.17, 0.16, 0.225]}>
          <boxGeometry args={[0.12, 0.06, 0.02]} />
          <meshStandardMaterial color={moodAccent} roughness={0.3} emissive={moodAccent} emissiveIntensity={0.25} />
        </mesh>

        {/* Optional Whistle Accessory */}
        {appearance.accessory === 'whistle' && (
          <group position={[0, 0.12, 0.24]}>
            <mesh>
              <cylinderGeometry args={[0.035, 0.035, 0.09, 14]} />
              <meshStandardMaterial color="#E4E4E7" metalness={0.85} roughness={0.2} />
            </mesh>
            <mesh position={[0, 0.15, -0.02]}>
              <torusGeometry args={[0.16, 0.012, 8, 24]} />
              <meshStandardMaterial color="#18181B" roughness={0.7} />
            </mesh>
          </group>
        )}

        {/* Shorts & Legs */}
        <group position={[0, -0.5, 0]}>
          <RoundedBox args={[0.66, 0.26, 0.4]} radius={0.1} smoothness={3}>
            <meshStandardMaterial color="#18181B" roughness={0.6} />
          </RoundedBox>
          {[-0.17, 0.17].map((lx, idx) => (
            <group key={idx} position={[lx, -0.28, 0]}>
              <mesh>
                <capsuleGeometry args={[0.1, 0.26, 8, 12]} />
                <meshStandardMaterial color={appearance.skinTone} roughness={0.55} />
              </mesh>
              <RoundedBox args={[0.18, 0.11, 0.28]} radius={0.04} position={[0, -0.22, 0.04]}>
                <meshStandardMaterial color="#FFFFFF" roughness={0.4} />
              </RoundedBox>
            </group>
          ))}
        </group>

        {/* Neck & Articulated Head */}
        <mesh position={[0, 0.45, 0]}>
          <cylinderGeometry args={[0.11, 0.13, 0.14, 16]} />
          <meshStandardMaterial color={appearance.skinTone} roughness={0.55} />
        </mesh>

        <group ref={headRef} position={[0, 0.78, 0]}>
          {/* Head sphere/rounded box */}
          <RoundedBox args={[0.62, 0.58, 0.56]} radius={0.24} smoothness={5}>
            <meshStandardMaterial color={appearance.skinTone} roughness={0.52} />
          </RoundedBox>

          {/* Ears */}
          {[-0.32, 0.32].map((ex, i) => (
            <mesh key={i} position={[ex, -0.02, 0]}>
              <sphereGeometry args={[0.075, 12, 12]} />
              <meshStandardMaterial color={appearance.skinTone} roughness={0.55} />
            </mesh>
          ))}

          {/* Hair Cap + Top Volume */}
          <group position={[0, 0.16, -0.02]}>
            <RoundedBox args={[0.65, 0.32, 0.58]} radius={0.15} smoothness={4}>
              <meshStandardMaterial color={appearance.hairColor} roughness={0.65} />
            </RoundedBox>
            <RoundedBox
              args={[0.42, 0.16, 0.34]}
              radius={0.07}
              position={[0.04, 0.16, 0.12]}
              rotation={[-0.18, 0, -0.08]}
            >
              <meshStandardMaterial color={appearance.hairColor} roughness={0.6} />
            </RoundedBox>
          </group>

          {/* Optional Headband */}
          {appearance.accessory === 'headband' && (
            <RoundedBox args={[0.66, 0.09, 0.6]} radius={0.04} position={[0, 0.15, 0]}>
              <meshStandardMaterial color={moodAccent} roughness={0.45} />
            </RoundedBox>
          )}

          {/* Optional Glasses */}
          {appearance.accessory === 'glasses' && (
            <group position={[0, 0.04, 0.29]}>
              {[-0.115, 0.115].map((gx, idx) => (
                <mesh key={idx} position={[gx, 0, 0]}>
                  <torusGeometry args={[0.085, 0.014, 10, 20]} />
                  <meshStandardMaterial color="#18181B" metalness={0.6} roughness={0.25} />
                </mesh>
              ))}
              <mesh position={[0, 0.01, 0]}>
                <boxGeometry args={[0.07, 0.015, 0.015]} />
                <meshStandardMaterial color="#18181B" metalness={0.6} roughness={0.25} />
              </mesh>
            </group>
          )}

          {/* 3D Eyes (Sclera + Tracking Pupils + Blinking Eyelids) */}
          {[-0.115, 0.115].map((ex, idx) => (
            <mesh key={`sclera-${idx}`} position={[ex, 0.04, 0.255]}>
              <sphereGeometry args={[0.068, 16, 16]} />
              <meshStandardMaterial color="#FFFFFF" roughness={0.2} />
            </mesh>
          ))}
          <mesh ref={leftPupilRef} position={[-0.115, 0.04, 0.305]}>
            <sphereGeometry args={[0.036, 14, 14]} />
            <meshStandardMaterial color="#111827" roughness={0.15} />
          </mesh>
          <mesh ref={rightPupilRef} position={[0.115, 0.04, 0.305]}>
            <sphereGeometry args={[0.036, 14, 14]} />
            <meshStandardMaterial color="#111827" roughness={0.15} />
          </mesh>
          <mesh ref={leftLidRef} position={[-0.115, 0.055, 0.285]} scale={[1, 0.06, 1]}>
            <boxGeometry args={[0.135, 0.12, 0.06]} />
            <meshStandardMaterial color={appearance.skinTone} roughness={0.55} />
          </mesh>
          <mesh ref={rightLidRef} position={[0.115, 0.055, 0.285]} scale={[1, 0.06, 1]}>
            <boxGeometry args={[0.135, 0.12, 0.06]} />
            <meshStandardMaterial color={appearance.skinTone} roughness={0.55} />
          </mesh>

          {/* Expressive Eyebrows */}
          <mesh ref={leftBrowRef} position={[-0.115, 0.145, 0.285]}>
            <boxGeometry args={[0.12, 0.028, 0.03]} />
            <meshStandardMaterial color={appearance.hairColor} roughness={0.6} />
          </mesh>
          <mesh ref={rightBrowRef} position={[0.115, 0.145, 0.285]}>
            <boxGeometry args={[0.12, 0.028, 0.03]} />
            <meshStandardMaterial color={appearance.hairColor} roughness={0.6} />
          </mesh>

          {/* Nose */}
          <mesh position={[0, -0.03, 0.29]}>
            <sphereGeometry args={[0.038, 12, 12]} />
            <meshStandardMaterial color={appearance.skinTone} roughness={0.55} />
          </mesh>

          {/* Articulated Mouth / Jaw for Real-Time Lip-Sync */}
          <group ref={jawRef} position={[0, -0.145, 0.275]}>
            <RoundedBox args={[0.15, 0.065, 0.045]} radius={0.022}>
              <meshStandardMaterial color="#7F1D1D" roughness={0.4} />
            </RoundedBox>
            <mesh position={[0, 0.015, 0.018]}>
              <boxGeometry args={[0.11, 0.018, 0.015]} />
              <meshStandardMaterial color="#FFFFFF" roughness={0.2} />
            </mesh>
          </group>
        </group>

        {/* Left Articulated Arm */}
        <group ref={leftArmRef} position={[-0.44, 0.25, 0]}>
          <mesh position={[0, -0.14, 0]}>
            <capsuleGeometry args={[0.085, 0.22, 8, 12]} />
            <meshStandardMaterial color={appearance.outfitColor} roughness={0.45} />
          </mesh>
          <group ref={leftForearmRef} position={[0, -0.32, 0]}>
            <mesh position={[0, -0.12, 0]}>
              <capsuleGeometry args={[0.072, 0.2, 8, 12]} />
              <meshStandardMaterial color={appearance.skinTone} roughness={0.55} />
            </mesh>
            <mesh position={[0, -0.25, 0]}>
              <sphereGeometry args={[0.085, 12, 12]} />
              <meshStandardMaterial color={appearance.skinTone} roughness={0.55} />
            </mesh>
          </group>
        </group>

        {/* Right Articulated Arm (with Thumbs-Up Pose Support) */}
        <group ref={rightArmRef} position={[0.44, 0.25, 0]}>
          <mesh position={[0, -0.14, 0]}>
            <capsuleGeometry args={[0.085, 0.22, 8, 12]} />
            <meshStandardMaterial color={appearance.outfitColor} roughness={0.45} />
          </mesh>
          <group ref={rightForearmRef} position={[0, -0.32, 0]}>
            <mesh position={[0, -0.12, 0]}>
              <capsuleGeometry args={[0.072, 0.2, 8, 12]} />
              <meshStandardMaterial color={appearance.skinTone} roughness={0.55} />
            </mesh>
            <group position={[0, -0.25, 0]}>
              <mesh>
                <sphereGeometry args={[0.088, 12, 12]} />
                <meshStandardMaterial color={appearance.skinTone} roughness={0.55} />
              </mesh>
              <mesh ref={thumbRef} position={[-0.03, 0.1, 0.04]} rotation={[0, 0, 0.2]}>
                <capsuleGeometry args={[0.028, 0.07, 6, 10]} />
                <meshStandardMaterial color={appearance.skinTone} roughness={0.55} />
              </mesh>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}

export function CoachCharacter3D({
  mood,
  phrase,
  appearance,
  customGlbUrl,
  speechTriggerKey = 0,
  darkMode = false,
}: CoachCharacter3DProps) {
  const resolvedAppearance = appearance || DEFAULT_COACH_APPEARANCE;
  const pointerRef = useRef({ x: 0, y: 0 });
  const stopSpeechRef = useRef<(() => void) | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [syllablePulse, setSyllablePulse] = useState(0);

  const handleSpeak = useCallback(
    (textToSpeak?: string) => {
      const target = (textToSpeak ?? phrase).trim();
      if (!target) return;
      stopSpeechRef.current?.();
      stopSpeechRef.current = speakCoachPhrase(target, {
        onStart: () => setIsSpeaking(true),
        onSyllable: () => setSyllablePulse((p) => p + 1),
        onEnd: () => setIsSpeaking(false),
      });
    },
    [phrase],
  );

  useEffect(() => {
    if (speechTriggerKey > 0) {
      handleSpeak();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speechTriggerKey]);

  useEffect(() => {
    return () => {
      stopSpeechRef.current?.();
    };
  }, []);

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerRef.current.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerRef.current.y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
  }

  function onPointerLeave() {
    pointerRef.current.x = 0;
    pointerRef.current.y = 0;
  }

  const moodMeta =
    mood === 'over_calories'
      ? { dot: 'bg-[#F43F5E]', label: 'Vượt calo' }
      : mood === 'weight_up'
        ? { dot: 'bg-[#F59E0B]', label: 'Cân nhích' }
        : mood === 'lazy_log'
          ? { dot: 'bg-[#F59E0B]', label: 'Nhắc ghi' }
          : { dot: 'bg-[#10B981]', label: 'Chuẩn hướng' };

  return (
    <div
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      className="relative flex flex-col justify-between h-full min-h-[250px] select-none"
    >
      {/* Top Status + Speak Pill */}
      <div className="flex items-center justify-between gap-2 z-10">
        <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-full bg-black/[0.04] dark:bg-white/[0.06] text-[10px] font-semibold uppercase tracking-wider text-[#52525B] dark:text-[#A1A1AA]">
          <span className={`w-1.5 h-1.5 rounded-full ${moodMeta.dot}`} />
          {moodMeta.label}
        </span>
        <button
          type="button"
          onClick={() => handleSpeak()}
          className={`h-7 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 transition ${
            isSpeaking
              ? 'bg-[#10B981] text-white'
              : 'bg-black/[0.06] dark:bg-white/[0.08] text-[#18181B] dark:text-[#F4F4F5] hover:bg-black/10 dark:hover:bg-white/15'
          }`}
        >
          <Volume2 className="w-3 h-3" />
          Nói
        </button>
      </div>

      {/* 3D WebGL Stage */}
      <div
        onClick={() => handleSpeak()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') handleSpeak();
        }}
        aria-label="Huấn luyện viên 3D"
        className="relative w-full h-[175px] cursor-pointer"
      >
        <CanvasErrorBoundary
          fallback={
            <div className="w-full h-full flex items-center justify-center text-xs text-[#71717A]">
              Coach 3D sẵn sàng
            </div>
          }
        >
          <Canvas
            dpr={[1, 2]}
            camera={{ position: [0, 0.35, 3.15], fov: 36 }}
            gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          >
            <ambientLight intensity={darkMode ? 0.55 : 0.75} />
            <directionalLight position={[2.5, 4, 3]} intensity={1.15} color="#FFFBEB" />
            <directionalLight position={[-3, 2, -2]} intensity={0.85} color="#38BDF8" />
            <pointLight position={[0, 1.5, -2.2]} intensity={1.3} color="#10B981" />

            <Suspense fallback={null}>
              <Environment preset="city" />
              {customGlbUrl ? (
                <CanvasErrorBoundary
                  fallback={
                    <SculptedTrainerMesh
                      mood={mood}
                      appearance={resolvedAppearance}
                      isSpeaking={isSpeaking}
                      syllablePulse={syllablePulse}
                      pointerRef={pointerRef}
                    />
                  }
                >
                  <CustomGlbModel url={customGlbUrl} mood={mood} isSpeaking={isSpeaking} />
                </CanvasErrorBoundary>
              ) : (
                <SculptedTrainerMesh
                  mood={mood}
                  appearance={resolvedAppearance}
                  isSpeaking={isSpeaking}
                  syllablePulse={syllablePulse}
                  pointerRef={pointerRef}
                />
              )}
              <ContactShadows
                position={[0, -0.78, 0]}
                opacity={darkMode ? 0.45 : 0.28}
                scale={2.6}
                blur={2.2}
                far={1.5}
              />
            </Suspense>
          </Canvas>
        </CanvasErrorBoundary>
      </div>

      {/* Crisp Speech Bubble */}
      <div
        onClick={() => handleSpeak()}
        className="rounded-xl bg-black/[0.04] dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-3 py-2 text-xs leading-snug text-[#27272A] dark:text-[#E4E4E7] cursor-pointer"
      >
        &ldquo;{phrase}&rdquo;
      </div>
    </div>
  );
}
