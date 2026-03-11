/**
 * CoachBrain.ts
 * 3-tier AI coaching chain:
 *   1. Gemini Nano (window.ai) — fully on-device, zero latency, no key needed
 *   2. Gemini API (gemini-2.0-flash) — cloud fallback using VITE_GEMINI_API_KEY
 *   3. Rule-based heuristics — always works, no network needed
 */

import type { TKDMetrics } from './tkd-math';
import { metricsToPromptString } from './tkd-math';

// ─── Gemini Nano type augmentation ────────────────────────────────────────

interface LanguageModelSession {
  prompt(text: string): Promise<string>;
  destroy(): void;
}

interface LanguageModelFactory {
  create(options: {
    systemPrompt: string;
    temperature?: number;
    topK?: number;
  }): Promise<LanguageModelSession>;
  capabilities(): Promise<{ available: 'readily' | 'after-download' | 'no' }>;
}

declare global {
  interface Window {
    ai?: { languageModel?: LanguageModelFactory };
  }
}

// ─── Constants ────────────────────────────────────────────────────────────

const GRANDMASTER_SYSTEM_PROMPT = `You are a 9th Dan Taekwondo Grandmaster and biomechanics expert.
You are watching a student perform kicks via a live pose estimation system.
You will receive raw biomechanical metrics — NOT video.
Your job: Provide ONE short, technical correction (max 2 sentences) based on the data.
Focus on the most critical flaw. Use precise Taekwondo terminology. Be Socratic — ask the student to feel the correction.
Do not mention confidence scores or raw numbers in your response unless absolutely necessary.`;

// Read the API key from Vite's build-time env injection
const GEMINI_API_KEY = import.meta.env.VITE_GEMINI_API_KEY as string | undefined;
const GEMINI_API_URL =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent';

// ─── Nano session cache ───────────────────────────────────────────────────

let nanoSession: LanguageModelSession | null = null;
let nanoSessionCreating = false;

async function getNanoSession(): Promise<LanguageModelSession | null> {
  if (nanoSession) return nanoSession;
  if (nanoSessionCreating) return null;
  try {
    if (!window.ai?.languageModel) return null;
    const caps = await window.ai.languageModel.capabilities();
    if (caps.available === 'no') return null;
    nanoSessionCreating = true;
    nanoSession = await window.ai.languageModel.create({
      systemPrompt: GRANDMASTER_SYSTEM_PROMPT,
      temperature: 0.7,
      topK: 5,
    });
    return nanoSession;
  } catch (err) {
    console.warn('[CoachBrain] Gemini Nano session failed:', err);
    return null;
  } finally {
    nanoSessionCreating = false;
  }
}

// ─── Tier 1: Gemini Nano ──────────────────────────────────────────────────

async function askNano(promptData: string): Promise<string | null> {
  try {
    const session = await getNanoSession();
    if (!session) return null;
    const result = await session.prompt(
      `Analyze this kick:\n${promptData}\n\nGive your single technical correction:`
    );
    console.log('[CoachBrain] Using: Gemini Nano (on-device)');
    return result.trim();
  } catch (err) {
    console.warn('[CoachBrain] Nano inference error — resetting session:', err);
    nanoSession?.destroy();
    nanoSession = null;
    return null;
  }
}

// ─── Tier 2: Gemini API (cloud) ───────────────────────────────────────────

async function askGeminiAPI(promptData: string): Promise<string | null> {
  if (!GEMINI_API_KEY) return null;
  try {
    const body = {
      system_instruction: { parts: [{ text: GRANDMASTER_SYSTEM_PROMPT }] },
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Analyze this kick:\n${promptData}\n\nGive your single technical correction:`,
            },
          ],
        },
      ],
      generationConfig: { temperature: 0.7, maxOutputTokens: 150 },
    };

    const res = await fetch(`${GEMINI_API_URL}?key=${GEMINI_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      console.warn('[CoachBrain] Gemini API error:', res.status, await res.text());
      return null;
    }

    const data = await res.json();
    const text: string = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    if (!text) return null;
    console.log('[CoachBrain] Using: Gemini API (cloud)');
    return text.trim();
  } catch (err) {
    console.warn('[CoachBrain] Gemini API fetch failed:', err);
    return null;
  }
}

// ─── Public API ───────────────────────────────────────────────────────────

/**
 * Returns true if at least one AI tier is available.
 */
export async function isAIAvailable(): Promise<boolean> {
  if (GEMINI_API_KEY) return true;
  try {
    if (!window.ai?.languageModel) return false;
    const caps = await window.ai.languageModel.capabilities();
    return caps.available !== 'no';
  } catch {
    return false;
  }
}

/**
 * Runs the coaching chain: Nano → Gemini API → rule-based fallback.
 */
export async function getGrandmastersVerdict(metrics: TKDMetrics): Promise<string> {
  const promptData = metricsToPromptString(metrics);

  // Tier 1: Gemini Nano (on-device)
  const nanoResult = await askNano(promptData);
  if (nanoResult) return nanoResult;

  // Tier 2: Gemini API (cloud, your API key)
  const apiResult = await askGeminiAPI(promptData);
  if (apiResult) return apiResult;

  // Tier 3: rule-based heuristics
  console.log('[CoachBrain] Using: Rule-based fallback');
  return getRuleBasedFeedback(metrics);
}

/**
 * Destroys Nano session on component unmount to free resources.
 */
export function destroyCoachSession(): void {
  nanoSession?.destroy();
  nanoSession = null;
}

// ─── Rule-based fallback ──────────────────────────────────────────────────

function getRuleBasedFeedback(m: TKDMetrics): string {
  if (m.confidence < 0.4) {
    return '⚠️ Pose detection is weak — ensure full body is visible and the room is well-lit.';
  }
  if (m.chamberHeight < 0.85) {
    return `Chamber too low! Your ${m.kickLeg} knee must rise above the hip before extending. Practice slow chambers against a wall to build the muscle memory.`;
  }
  if (m.pivotAngle < 40) {
    return `Insufficient pivot — your standing foot must rotate on the ball of the foot. Feel the hip driving the kick. Try turning your heel outward as you chamber.`;
  }
  if (m.extensionSnap < 0.005) {
    return `Your snap (채기) needs work. Rapid retraction after extension is what scores points. Drill "chamber-extend-retract" at 50% speed and build up.`;
  }
  return `Good structure! Focus on your guard — are your shoulders staying level throughout the kick?`;
}

// ─── Comparative Analysis ─────────────────────────────────────────────────

const ANALYST_SYSTEM_PROMPT = `You are a Senior Taekwondo Analyst for TKD AI Coach.
You will receive biomechanical performance scores (0–100) for two athletes.
Your task: Compare their technical profiles, identify the primary biomechanical gap between them,
and recommend 2–3 specific drills to close that gap.
Be analytical, precise, and use World Taekwondo technical terminology.
Keep your response to 3–4 sentences maximum.`;

function buildComparisonPrompt(
  p1: { name: string; chamber: number; pivot: number; snap: number; accuracy: number },
  p2: { name: string; chamber: number; pivot: number; snap: number; accuracy: number },
): string {
  return [
    `Athlete 1: ${p1.name}`,
    `  Chamber: ${p1.chamber}/100, Pivot: ${p1.pivot}/100, Snap: ${p1.snap}/100, Accuracy: ${p1.accuracy}/100`,
    `Athlete 2: ${p2.name}`,
    `  Chamber: ${p2.chamber}/100, Pivot: ${p2.pivot}/100, Snap: ${p2.snap}/100, Accuracy: ${p2.accuracy}/100`,
    ``,
    `Identify the primary technical gap and recommend specific drills:`,
  ].join('\n');
}

/**
 * Generates a comparative biomechanical scout report for two athletes.
 * Uses the same 3-tier chain: Nano → Gemini API → rule-based.
 */
export async function getComparativeAnalysis(
  p1: { name: string; chamber: number; pivot: number; snap: number; accuracy: number },
  p2: { name: string; chamber: number; pivot: number; snap: number; accuracy: number },
): Promise<string> {
  const promptData = buildComparisonPrompt(p1, p2);

  // Tier 1: Gemini Nano
  try {
    const session = await getNanoSession();
    if (session) {
      const result = await session.prompt(
        `${ANALYST_SYSTEM_PROMPT}\n\n${promptData}`
      );
      return result.trim();
    }
  } catch (err) {
    console.warn('[CoachBrain] Nano comparative analysis failed:', err);
    nanoSession?.destroy();
    nanoSession = null;
  }

  // Tier 2: Gemini API
  if (GEMINI_API_KEY) {
    try {
      const body = {
        system_instruction: { parts: [{ text: ANALYST_SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: promptData }] }],
        generationConfig: { temperature: 0.7, maxOutputTokens: 250 },
      };
      const res = await fetch(`${GEMINI_API_URL}?key=${GEMINI_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const data = await res.json();
        const text: string = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        if (text) return text.trim();
      }
    } catch (err) {
      console.warn('[CoachBrain] Gemini API comparative analysis failed:', err);
    }
  }

  // Tier 3: Rule-based
  const gaps: string[] = [];
  const metrics = [
    { key: 'chamber', label: 'Chamber Height' },
    { key: 'pivot',   label: 'Pivot Angle'   },
    { key: 'snap',    label: 'Extension Snap' },
  ] as const;

  const biggestGap = metrics.reduce<{ key: keyof typeof p1; label: string; diff: number }>((best, m) => {
    // Only compare numerical metrics that exist on the player object
    const diff = Math.abs((p1[m.key as keyof typeof p1] as number) - (p2[m.key as keyof typeof p2] as number));
    return diff > best.diff ? { ...m, diff } : best;
  }, { key: 'chamber', label: 'Chamber Height', diff: 0 });

  const leader = (p1[biggestGap.key] as number) > (p2[biggestGap.key] as number) ? p1.name : p2.name;
  const lagger = leader === p1.name ? p2.name : p1.name;

  gaps.push(`The primary technical gap is ${biggestGap.label}: ${leader} leads by ${biggestGap.diff} points.`);
  gaps.push(`${lagger} should focus on dedicated ${biggestGap.label.toLowerCase()} drills — slow-motion repetitions against a mirror, then pad work at increasing speed.`);

  return gaps.join(' ');
}

// ─── Corner Advice (Multimodal Vision) ────────────────────────────────────

/**
 * Sends 3 base64 JPEG frames from the `<canvas>` to Gemini API for live tactical analysis.
 */
export async function getCornerAdvice(base64Frames: string[], myCorner: 'red' | 'blue' = 'blue'): Promise<string> {
  if (!GEMINI_API_KEY || base64Frames.length === 0) return '';

  const me = myCorner === 'red' ? 'RED' : 'BLUE';
  const opp = myCorner === 'red' ? 'BLUE' : 'RED';

  const CORNER_SYSTEM_PROMPT = `You are a World Taekwondo Olympic Coach in the corner for ${me}.
Observe the 3-frame sequence of the current sparring match between RED and BLUE.
Analyze the opponent's (${opp}) weakness. Is ${opp} dropping their guard? Are they slow to retract? 
Give ${me} a single, actionable winning tip.
Keep your response under 3 sentences. Be tactical and urgent.`;

  try {
    const parts: any[] = [{ text: `Analyze ${opp}'s movement across these 3 frames and give ${me} advice.` }];
    
    for (const dataUri of base64Frames) {
      // data:image/jpeg;base64,... -> strip prefix
      const b64 = dataUri.split(',')[1];
      if (b64) {
        parts.push({
          inlineData: { mimeType: 'image/jpeg', data: b64 }
        });
      }
    }

    const body = {
      system_instruction: { parts: [{ text: CORNER_SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts }],
      generationConfig: { temperature: 0.8, maxOutputTokens: 150 },
    };

    const res = await fetch(`${GEMINI_API_URL}?key=${GEMINI_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (res.ok) {
      const data = await res.json();
      const text: string = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      return text.trim();
    } else {
      console.warn('[CoachBrain] Corner Advice Vision API error:', res.status, await res.text());
    }
  } catch (err) {
    console.warn('[CoachBrain] Corner Advice fetch failed:', err);
  }
  return '';
}

