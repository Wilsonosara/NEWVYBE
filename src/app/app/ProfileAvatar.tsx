"use client";

import { useMemo, useState } from "react";
import { createClient } from "../../../utils/supabase/client";
import ContactAvatarIcon from "./ContactAvatarIcon";

function normalizeAvatarUrl(value?: string | null) {
  const raw = value?.trim();
  if (!raw) return "";
  if (/^(?:data|blob):/i.test(raw)) return raw;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      const path = url.pathname.match(/\/storage\/v1\/object\/(?:public|sign)\/avatars\/(.+)$/)?.[1];
      if (!path) return raw;
      return createClient().storage.from("avatars").getPublicUrl(decodeURIComponent(path)).data.publicUrl;
    } catch {
      return raw;
    }
  }
  return createClient().storage.from("avatars").getPublicUrl(raw.replace(/^avatars\//, "")).data.publicUrl;
}

export default function ProfileAvatar({ src, name = "VYBE member", className = "h-10 w-10", iconClassName = "h-1/2 w-1/2" }: {
  src?: string | null;
  name?: string;
  className?: string;
  iconClassName?: string;
}) {
  const imageUrl = useMemo(() => normalizeAvatarUrl(src), [src]);
  const [failedUrl, setFailedUrl] = useState("");
  return (
    <div aria-label={`${name} profile photo`} className={`${className} flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gray-100 text-gray-500`}>
      {imageUrl && imageUrl !== failedUrl ? <img src={imageUrl} alt={`${name} profile photo`} className="h-full w-full object-cover" onError={() => setFailedUrl(imageUrl)} /> : <ContactAvatarIcon className={iconClassName} />}
    </div>
  );
}
