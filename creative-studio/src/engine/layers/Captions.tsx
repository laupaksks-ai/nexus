import React, { useMemo } from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { StylePreset } from "../../styles/presets";
import type { CaptionWord } from "../../types";
import type { Layout } from "../layout";

interface Chunk {
  words: CaptionWord[];
  start: number;
  end: number;
}

/** Group words into short readable chunks: max 3 words, break on punctuation or pauses. */
export const chunkWords = (words: CaptionWord[], maxWords = 3): Chunk[] => {
  const chunks: Chunk[] = [];
  let cur: CaptionWord[] = [];
  const flush = () => {
    if (cur.length) chunks.push({ words: cur, start: cur[0].start, end: cur[cur.length - 1].end });
    cur = [];
  };
  words.forEach((w, i) => {
    const prev = words[i - 1];
    if (cur.length && prev && w.start - prev.end > 0.35) flush();
    cur.push(w);
    if (cur.length >= maxWords || /[.,;:!?…]$/.test(w.text)) flush();
  });
  flush();
  // Hold each chunk until the next one starts (no flicker in short gaps).
  for (let i = 0; i < chunks.length - 1; i++) {
    const gap = chunks[i + 1].start - chunks[i].end;
    if (gap < 0.6) chunks[i].end = chunks[i + 1].start;
    else chunks[i].end += 0.25;
  }
  if (chunks.length) chunks[chunks.length - 1].end += 0.4;
  return chunks;
};

const clean = (s: string) => s.replace(/[.,;:!?…]+$/, "");

export const Captions: React.FC<{ words: CaptionWord[]; style: StylePreset; layout: Layout }> = ({ words, style, layout }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const chunks = useMemo(() => chunkWords(words, style.captions === "karaoke-pop" || style.captions === "bold-block" ? 2 : 3), [words, style.captions]);
  const t = frame / fps;
  const chunk = chunks.find((c) => t >= c.start - 0.04 && t < c.end);
  if (!chunk) return null;
  const local = t - chunk.start;
  const pIn = interpolate(local, [0, 0.16], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.34, 1.4, 0.64, 1) });
  const u = layout.u;
  const y = layout.captionY * height;
  const acc = style.palette.accent;

  const wordEls = chunk.words.map((w, i) => {
    const active = t >= w.start && t < w.end + 0.05;
    const spoken = t >= w.start;
    return { w, i, active, spoken };
  });

  const common: React.CSSProperties = {
    position: "absolute",
    left: width * 0.06,
    right: width * 0.06,
    top: y,
    translate: "0 -50%",
    textAlign: "center",
  };

  switch (style.captions) {
    case "karaoke-pop":
      return (
        <AbsoluteFill>
          <div style={{ ...common, scale: String(interpolate(pIn, [0, 1], [0.7, 1])), opacity: Math.min(1, pIn * 2) }}>
            {wordEls.map(({ w, i, active }) => (
              <span key={i} style={{ fontFamily: `"${style.fonts.display}"`, fontSize: 92 * u, color: active ? style.palette.secondary : "#fff", textTransform: "uppercase", WebkitTextStroke: `${6 * u}px #000`, paintOrder: "stroke fill", margin: `0 ${12 * u}px`, display: "inline-block", scale: active ? "1.12" : "1", textShadow: `0 ${8 * u}px 0 rgba(0,0,0,0.6)` }}>
                {clean(w.text)}
              </span>
            ))}
          </div>
        </AbsoluteFill>
      );
    case "bold-block":
      return (
        <AbsoluteFill>
          <div style={{ ...common, opacity: Math.min(1, pIn * 2) }}>
            <span style={{ display: "inline-block", background: acc, padding: `${8 * u}px ${22 * u}px`, rotate: "-2deg", scale: String(interpolate(pIn, [0, 1], [1.3, 1])) }}>
              {wordEls.map(({ w, i }) => (
                <span key={i} style={{ fontFamily: `"${style.fonts.display}"`, fontSize: 84 * u, color: "#fff", textTransform: "uppercase", margin: `0 ${8 * u}px` }}>{clean(w.text)}</span>
              ))}
            </span>
          </div>
        </AbsoluteFill>
      );
    case "mono-tag":
      return (
        <AbsoluteFill>
          <div style={{ ...common, opacity: pIn, translate: `0 calc(-50% + ${(1 - pIn) * 18 * u}px)` }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 18 * u, padding: `${14 * u}px ${28 * u}px`, background: "rgba(0,0,0,0.62)", border: `1px solid rgba(255,255,255,0.14)`, borderLeft: `${4 * u}px solid ${acc}`, backdropFilter: "blur(6px)" }}>
              {wordEls.map(({ w, i, spoken, active }) => (
                <span key={i} style={{ fontFamily: `"${style.fonts.display}"`, fontWeight: 700, fontSize: 56 * u, letterSpacing: "0.02em", textTransform: "uppercase", color: active ? acc : spoken ? "#fff" : "rgba(255,255,255,0.35)", textShadow: active ? `0 0 ${18 * u}px ${acc}` : "none" }}>
                  {clean(w.text)}
                </span>
              ))}
            </span>
          </div>
        </AbsoluteFill>
      );
    case "elegant":
      return (
        <AbsoluteFill>
          <div style={{ ...common, opacity: pIn, filter: `blur(${(1 - pIn) * 6}px)` }}>
            {wordEls.map(({ w, i, spoken }) => (
              <span key={i} style={{ fontFamily: `"${style.fonts.display}"`, fontStyle: "italic", fontWeight: 500, fontSize: 64 * u, color: spoken ? style.palette.text : `${style.palette.text}55`, margin: `0 ${10 * u}px`, textShadow: "0 2px 18px rgba(0,0,0,0.8)" }}>
                {w.text}
              </span>
            ))}
          </div>
        </AbsoluteFill>
      );
    case "minimal":
    default:
      return (
        <AbsoluteFill>
          <div style={{ ...common, opacity: pIn }}>
            {wordEls.map(({ w, i, spoken }) => (
              <span key={i} style={{ fontFamily: `"${style.fonts.body}"`, fontWeight: 600, fontSize: 48 * u, color: spoken ? "#fff" : "rgba(255,255,255,0.4)", margin: `0 ${8 * u}px`, textShadow: "0 2px 14px rgba(0,0,0,0.9)" }}>
                {w.text}
              </span>
            ))}
          </div>
        </AbsoluteFill>
      );
  }
};
