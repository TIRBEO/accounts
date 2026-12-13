import React, { useCallback, useEffect, useState } from "react";
import Cropper, { type Area } from "react-easy-crop";
import { RotateCcw, RotateCw, SfExclamationmarkCircleFill, SfPhoto } from '@tirbeo/design-tokens';
import { IconButton, Sheet, SheetActions, Spinner } from "./ui/ig-ui";

interface ImageCropEditorProps {
  imageUrl: string;
  onCrop: (croppedImageUrl: string) => void;
  onCancel: () => void;
  outputSize?: number;
  maxFileSizeKB?: number;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const OUTPUT_QUALITY = 0.95;

function estimatedKB(dataUrl: string): number {
  const comma = dataUrl.indexOf(",");
  const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  return Math.ceil((base64.length * 3) / 4 / 1024);
}

export const ImageCropEditor: React.FC<ImageCropEditorProps> = ({
  imageUrl,
  onCrop,
  onCancel,
  outputSize = 512,
  maxFileSizeKB = 500,
}) => {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [cropArea, setCropArea] = useState<Area | null>(null);
  const [mediaLoading, setMediaLoading] = useState(true);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    const image = new Image();
    image.onload = () => {
      setMediaLoading(false);
      setMediaError(null);
    };
    image.onerror = () => {
      setMediaLoading(false);
      setMediaError("This image can't be read. Please try another one.");
    };
    image.src = imageUrl;
  }, [imageUrl]);

  /** Rotate + crop the source and return a square JPEG data URL (scaled to outputSize when larger). */
  const getCroppedImg = useCallback(
    async (src: string, area: Area, rotDeg: number): Promise<string> => {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("load_failed"));
        img.src = src;
      });

      const rotRad = (rotDeg * Math.PI) / 180;
      const cos = Math.abs(Math.cos(rotRad));
      const sin = Math.abs(Math.sin(rotRad));
      const bBoxW = Math.round(image.naturalWidth * cos + image.naturalHeight * sin);
      const bBoxH = Math.round(image.naturalHeight * cos + image.naturalWidth * sin);

      const rotated = document.createElement("canvas");
      rotated.width = bBoxW;
      rotated.height = bBoxH;
      const rotatedCtx = rotated.getContext("2d");
      if (!rotatedCtx) throw new Error("canvas_unavailable");
      rotatedCtx.translate(bBoxW / 2, bBoxH / 2);
      rotatedCtx.rotate(rotRad);
      rotatedCtx.translate(-image.naturalWidth / 2, -image.naturalHeight / 2);
      rotatedCtx.drawImage(image, 0, 0);

      const data = rotatedCtx.getImageData(
        Math.round(area.x),
        Math.round(area.y),
        Math.round(area.width),
        Math.round(area.height)
      );

      const cropCanvas = document.createElement("canvas");
      cropCanvas.width = Math.round(area.width);
      cropCanvas.height = Math.round(area.height);
      const cropCtx = cropCanvas.getContext("2d");
      if (!cropCtx) throw new Error("canvas_unavailable");
      cropCtx.putImageData(data, 0, 0);

      let square =
        area.width > outputSize || area.height > outputSize
          ? (() => {
              const scaled = document.createElement("canvas");
              scaled.width = outputSize;
              scaled.height = outputSize;
              const scaledCtx = scaled.getContext("2d");
              if (!scaledCtx) throw new Error("canvas_unavailable");
              scaledCtx.drawImage(cropCanvas, 0, 0, outputSize, outputSize);
              return scaled;
            })()
          : cropCanvas;

      return square.toDataURL("image/jpeg", OUTPUT_QUALITY);
    },
    [outputSize]
  );

  /** Re-encode at lower quality until the result is under maxFileSizeKB. */
  const compressImage = useCallback(async (dataUrl: string): Promise<string> => {
    return new Promise((resolve) => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext("2d");
        ctx?.drawImage(image, 0, 0);

        let quality = 0.9;
        let result = canvas.toDataURL("image/jpeg", quality);
        while (estimatedKB(result) > maxFileSizeKB && quality > 0.1) {
          quality -= 0.05;
          result = canvas.toDataURL("image/jpeg", quality);
        }
        resolve(result);
      };
      image.onerror = () => resolve(dataUrl);
      image.src = dataUrl;
    });
  }, [maxFileSizeKB]);

  const handleSave = async () => {
    if (!cropArea || isProcessing) return;
    setIsProcessing(true);
    try {
      let dataUrl = await getCroppedImg(imageUrl, cropArea, rotation);
      if (estimatedKB(dataUrl) > maxFileSizeKB) {
        dataUrl = await compressImage(dataUrl);
      }
      onCrop(dataUrl);
    } catch {
      setMediaError("Couldn't process this image. Please try a different file.");
      setIsProcessing(false);
    }
  };

  return (
    <Sheet
      title="Adjust your photo"
      description="Drag to move · slide to zoom · turn to straighten."
      onClose={onCancel}
      footer={
        <SheetActions
          cancelLabel="Cancel"
          onCancel={onCancel}
          confirmLabel="Use this photo"
          onConfirm={handleSave}
          disabled={mediaLoading || !!mediaError || !cropArea}
          loading={isProcessing}
        />
      }
    >
      <div className="-mx-4 px-4 pt-1 pb-5 sm:-mx-5 sm:px-5">
        <div
          className="image-crop-editor-stage relative mx-auto aspect-square w-full max-w-[320px] touch-none overflow-hidden rounded-full border border-divider select-none"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {mediaLoading && !mediaError && (
            <div className="ic-veil absolute inset-0 z-10 grid place-items-center">
              <span className="sr-only">Loading photo…</span>
              <Spinner size={24} />
            </div>
          )}
          {mediaError ? (
            <div className="ic-veil absolute inset-0 flex flex-col items-center justify-center gap-3 p-8 text-center">
              <SfPhoto scale={1.5} className="text-text-3" />
              <span className="text-small">{mediaError}</span>
              <button
                type="button"
                onClick={onCancel}
                className="btn btn-quiet btn-sm mt-1 cursor-pointer"
              >
                Close
              </button>
            </div>
          ) : (
            <Cropper
              image={imageUrl}
              crop={crop}
              zoom={zoom}
              rotation={rotation}
              aspect={1}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onRotationChange={setRotation}
              onCropComplete={(_croppedArea, areaPixels) => setCropArea(areaPixels)}
              showGrid
              classes={{
                containerClassName: "ic-cropper",
                mediaClassName: "ic-cropper-media",
                cropAreaClassName: "ic-crop-area" }}
            />
          )}
        </div>

        <div className="mt-5 flex items-center gap-3">
          <span className="tb-label mb-0">Zoom</span>
          <input
            type="range"
            aria-label="Zoom"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="h-7 flex-1 cursor-pointer appearance-none"
            style={{ accentColor: 'var(--accent)' }}
          />
        </div>

        <div className="mt-4 flex items-center gap-2">
          <IconButton
            label="Rotate left"
            onClick={() => setRotation((r) => (r + 270) % 360)}
            className="bg-surface-2 hover:bg-surface-3"
            icon={<RotateCcw className="size-[18px]" />}
          />
          <IconButton
            label="Rotate right"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="bg-surface-2 hover:bg-surface-3"
            icon={<RotateCw className="size-[18px]" />}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm ml-auto cursor-pointer"
            onClick={() => {
              setZoom(1);
              setRotation(0);
              setCrop({ x: 0, y: 0 });
            }}
          >
            Reset
          </button>
        </div>

        {mediaError && (
          <div className="mt-4 flex items-center gap-2 text-small text-danger-text">
            <SfExclamationmarkCircleFill className="shrink-0" />
            {mediaError}
          </div>
        )}
      </div>
    </Sheet>
  );
};


export default ImageCropEditor;
