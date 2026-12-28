import { Button } from "@/components/ui/button";
import {
  cameraPresets,
  orbit,
  sameAngle,
  projectionSizes,
  type Point,
  type ProjectionSize,
} from "@openhealth/imaging/dicom";
import { tr } from "@/i18n";
import { BookmarkPlus, Box, RotateCw, X } from "lucide-react";

const labels: Record<keyof typeof cameraPresets, string> = {
  oblique: "사선",
  front: "앞",
  back: "뒤",
  left: "좌",
  right: "우",
  top: "위",
  bottom: "아래",
};
export type CameraSettings = { quality: ProjectionSize; angles: Point[] };
export type CameraControlsProps = {
  camera: Point;
  spin: boolean;
  setSpin: (value: boolean) => void;
  rotate: (value: Point) => void;
  settings: CameraSettings;
  configure: (value: CameraSettings) => void;
};
export function CameraControls({
  camera,
  spin,
  setSpin,
  rotate,
  settings,
  configure,
}: CameraControlsProps) {
  const { angles, quality } = settings;
  const matches = (angle: Point) => sameAngle(camera, angle);
  return (
    <>
      <h2>
        <Box />
        {tr("3D 시점")}
        <Button variant="ghost" data-native-control
          aria-pressed={spin}
          title={tr("자동 회전")}
          onClick={() => setSpin(!spin)}
        >
          <RotateCw />
        </Button>
      </h2>
      <div className="iv-views">
        {(Object.keys(labels) as (keyof typeof labels)[]).map((id) => (
          <Button variant="ghost" data-native-control
            key={id}
            aria-pressed={matches(cameraPresets[id])}
            onClick={() => rotate(cameraPresets[id])}
          >
            {tr(labels[id])}
          </Button>
        ))}
      </div>
      <div className="ws-quality">
        <label>
          {tr("3D 해상도")}
          <select
            value={quality}
            aria-label={tr("3D 해상도")}
            onChange={(e) =>
              configure({
                ...settings,
                quality: projectionSizes[e.target.selectedIndex],
              })
            }
          >
            {projectionSizes.map((size) => (
              <option key={size} value={size}>
                {size}²
              </option>
            ))}
          </select>
        </label>
        <Button variant="ghost" data-native-control
          disabled={angles.some(matches) || angles.length >= 8}
          onClick={() =>
            configure({ ...settings, angles: [...angles, orbit(camera, 0)] })
          }
          title={tr("현재 각도 저장")}
        >
          <BookmarkPlus />
          {tr("시점 저장")}
        </Button>
      </div>
      {angles.map(([yaw, pitch], i) => (
        <div className="ws-angle" key={yaw + "," + pitch}>
          <Button variant="ghost" data-native-control
            aria-pressed={matches(angles[i])}
            onClick={() => rotate(angles[i])}
          >
            {tr("저장한 시점")} {i + 1} · {Math.round(yaw)}° /{" "}
            {Math.round(pitch)}°
          </Button>
          <Button variant="ghost" data-native-control
            aria-label={tr("시점 삭제") + " " + (i + 1)}
            onClick={() =>
              configure({
                ...settings,
                angles: angles.filter((_, j) => i !== j),
              })
            }
          >
            <X />
          </Button>
        </div>
      ))}
    </>
  );
}
