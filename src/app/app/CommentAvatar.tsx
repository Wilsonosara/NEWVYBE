"use client";

import { useState } from "react";
import ProfileAvatar from "./ProfileAvatar";

export default function CommentAvatar({ src, name }: { src?: string | null; name: string }) {
  const [failedSrc, setFailedSrc] = useState("");
  const showImage = Boolean(src && src !== failedSrc);

  return <ProfileAvatar src={showImage ? src : null} name={name} className="h-8 w-8" iconClassName="h-4 w-4" />;
}
