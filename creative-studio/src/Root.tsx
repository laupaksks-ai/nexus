import "./fonts";
import React from "react";
import { CalculateMetadataFunction, Composition } from "remotion";
import { Film } from "./engine/Film";
import { FORMATS } from "./formats";
import { SAMPLE } from "./sample";
import type { FilmProps, FormatId } from "./types";

const calculateMetadata: CalculateMetadataFunction<FilmProps> = ({ props }) => {
  const f = FORMATS[props.format];
  return {
    durationInFrames: Math.max(1, props.project.durationInFrames),
    fps: props.project.fps,
    width: f.width,
    height: f.height,
  };
};

const IDS: FormatId[] = ["9x16", "16x9", "1x1"];

export const RemotionRoot: React.FC = () => (
  <>
    {IDS.map((format) => (
      <Composition
        key={format}
        id={`Film-${format}`}
        component={Film}
        durationInFrames={SAMPLE.durationInFrames}
        fps={SAMPLE.fps}
        width={FORMATS[format].width}
        height={FORMATS[format].height}
        defaultProps={{ project: SAMPLE, format }}
        calculateMetadata={calculateMetadata}
      />
    ))}
  </>
);
