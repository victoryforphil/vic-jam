import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";
import { boardService } from "./cloud";
import { cloudAccess } from "./cloud-access";
import { noteCloudImage } from "./image-use";
import { localImage } from "./images";
import { parseReview, type ImageUpload } from "./sharing";
import "./board-image.css";

type Props = { asset: string; reviewId?: string; cloudId?: string; upload?: ImageUpload };

async function load(asset: string, reviewId?: string, cloudId?: string) {
  if (reviewId) {
    const grant = parseReview(location.hash);
    if (grant?.id !== reviewId) throw new Error("Invalid review link.");
    return boardService().readImage(reviewId, grant.token, asset);
  }
  // On the desktop a cloud picture must not outlive the sign-in that fetched it.
  if (cloudId && isTauri()) await noteCloudImage(asset).catch(() => {});
  try {
    return await localImage(asset);
  } catch (error) {
    if (!cloudId) throw error;
    const blob = await cloudAccess().boards.edit.readImage(cloudId, asset);
    // Undo, exports and local recovery use the same immutable image cache.
    void localImage(asset, blob).catch(() => {});
    return blob;
  }
}

export function BoardImage({ asset, reviewId, cloudId, upload }: Props) {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let url: string | undefined;
    setSrc("");
    setFailed(false);
    load(asset, reviewId, cloudId).then(blob => {
      if (active) setSrc(url = URL.createObjectURL(blob));
    }).catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [asset, reviewId, cloudId]);

  const state = upload?.id === asset ? upload.state : undefined;
  return <div className="board-image" data-state={state}>
    {failed ? <span role="status"><ImageOff />Image unavailable</span> :
      src && <img src={src} draggable={false} alt="" onError={() => setFailed(true)} />}
    {state === "uploading" && <div className="image-progress" />}
    {state === "failed" && !failed && <span><ImageOff />Upload failed</span>}
  </div>;
}
