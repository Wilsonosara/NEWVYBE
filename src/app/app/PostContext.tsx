
"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { type Post, type PostMedia } from "../lib/posts";
import { createClient } from "../../../utils/supabase/client";
import { ensureProfileForUser } from "../../../utils/supabase/ensure-profile";

type PostContextType = {
  posts: Post[];
  postComments: Record<number, PostComment[]>;
  uploadStatus: PostUploadStatus | null;
  uploadFilesWithProgress: (assets: UploadAsset[], title: string) => Promise<void>;
  completeUploadProgress: () => void;
  failUploadProgress: (message: string, title?: string) => void;
  addPost: (
    content: string,
    world: string,
    mediaFile?: File | File[],
    clubSlug?: string,
    videoThumbnail?: File
  ) => Promise<number | null>;
  deletePost: (postId: number) => Promise<void>;
  likePost: (postId: number) => Promise<void>;
  unlikePost: (postId: number) => Promise<void>;
  recordVideoView: (postId: number) => Promise<number>;
  ensurePostLoaded: (postId: number) => Promise<void>;
  addComment: (
    postId: number,
    comment: string,
    audioFile?: File,
    parentCommentId?: number | null
  ) => Promise<void>;
  toggleCommentLike: (postId: number, commentId: number) => Promise<void>;
  deleteComment: (postId: number, commentId: number) => Promise<void>;
};

type PostUploadStatus = {
  title?: string;
  percent: number;
  currentFile: string;
  completedFiles: number;
  totalFiles: number;
  phase: "uploading" | "saving" | "complete" | "error";
  message?: string;
};

type UploadAsset = {
  path: string;
  blob: Blob;
  fileName: string;
  contentType?: string;
};

export type PostComment = {
  id: number;
  userId: string | null;
  avatarUrl?: string | null;
  author: string;
  username: string;
  content: string;
  audioUrl?: string;
  parentCommentId: number | null;
  createdAt: string;
  likes: number;
  likedByMe: boolean;
};

type DatabasePost = {
  id: number;
  user_id: string;
  author: string;
  username: string;
  content: string;
  world: string;
  likes: number;
  comments: number;
  video_views?: number | null;
  media_path: string | null;
  media_type: "image" | "video" | null;
  media_name: string | null;
  media_items?: PostMedia[] | null;
  club_slug: string | null;
  created_at: string;
};

type DatabaseComment = {
  id: number;
  post_id: number;
  user_id: string | null;
  content: string;
  author: string;
  username: string;
  created_at: string;
  parent_comment_id: number | null;
};

type CommentProfile = {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
};

function resolveCommentAvatarUrl(supabase: ReturnType<typeof createClient>, value: string | null) {
  if (!value) return null;
  const raw = value.trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      const storagePath = parsed.pathname.match(/\/storage\/v1\/object\/(?:public|sign)\/avatars\/(.+)$/)?.[1];
      if (storagePath) {
        const normalizedPath = decodeURIComponent(storagePath);
        return supabase.storage.from("avatars").getPublicUrl(normalizedPath).data.publicUrl;
      }
      return raw;
    } catch {
      return raw;
    }
  }
  return supabase.storage.from("avatars").getPublicUrl(raw.replace(/^avatars\//, "")).data.publicUrl;
}

type DatabaseLike = {
  post_id: number;
};

type DatabaseCommentLike = {
  comment_id: number;
  user_id: string;
};

type BlockRelationship = {
  blocker_id: string;
  blocked_id: string;
};

type UploadedMedia = {
  storagePath: string;
  media: PostMedia;
};

const PostContext = createContext<PostContextType | null>(null);
const VOICE_COMMENT_PREFIX = "__VYBE_AUDIO__:";

function uploadPostFileWithProgress(
  path: string,
  blob: Blob,
  fileName: string,
  contentType: string,
  accessToken: string,
  onProgress: (loadedBytes: number) => void
) {
  return new Promise<void>((resolve, reject) => {
    const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const apiKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!baseUrl || !apiKey) {
      reject(new Error("Upload configuration is missing."));
      return;
    }

    const formData = new FormData();
    formData.append("cacheControl", "3600");
    const fileBody = blob.type === contentType
      ? blob
      : new Blob([blob], { type: contentType });
    formData.append("", fileBody, fileName);

    const encodedPath = path.split("/").map(encodeURIComponent).join("/");
    const request = new XMLHttpRequest();
    request.open("POST", `${baseUrl.replace(/\/$/, "")}/storage/v1/object/post-media/${encodedPath}`);
    request.setRequestHeader("apikey", apiKey);
    request.setRequestHeader("Authorization", `Bearer ${accessToken}`);
    request.setRequestHeader("x-upsert", "false");
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.min(event.loaded, blob.size));
    };
    request.onerror = () => reject(new Error(`Could not upload ${fileName}. Check your connection and try again.`));
    request.onabort = () => reject(new Error(`Upload of ${fileName} was cancelled.`));
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        onProgress(blob.size);
        resolve();
        return;
      }

      let message = `Could not upload ${fileName}.`;
      try {
        const payload = JSON.parse(request.responseText) as { message?: string; error?: string; statusCode?: string };
        message = payload.message || payload.error || message;
      } catch {
        // Keep the fallback message when Storage returns a non-JSON response.
      }
      reject(new Error(message));
    };
    request.send(formData);
  });
}

function isVideoUpload(file: File) {
  return file.type.startsWith("video/") || /\.(mp4|m4v|mov|webm|avi|mpeg|mpeg1|mpeg2|mpg|mpe|mpv|m1v|m2v|vob|ogv|wmv|3gp)$/i.test(file.name);
}

function getUploadContentType(file: File) {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (["mpeg", "mpeg1", "mpeg2", "mpg", "mpe", "mpv", "m1v", "m2v", "vob"].includes(extension || "")) return "video/mpeg";
  if (file.type && file.type !== "application/octet-stream") return file.type;
  if (["mp4", "m4v"].includes(extension || "")) return "video/mp4";
  if (extension === "mov") return "video/quicktime";
  if (extension === "webm") return "video/webm";
  if (extension === "avi") return "video/x-msvideo";
  if (extension === "ogv") return "video/ogg";
  if (extension === "wmv") return "video/x-ms-wmv";
  if (extension === "3gp") return "video/3gpp";
  return "application/octet-stream";
}

function parseVoiceComment(content: string) {
  if (!content.startsWith(VOICE_COMMENT_PREFIX)) {
    return { content, storagePath: undefined };
  }

  const lineBreak = content.indexOf("\n");
  const storagePath = content
    .slice(VOICE_COMMENT_PREFIX.length, lineBreak < 0 ? undefined : lineBreak)
    .trim();
  const text = lineBreak < 0 ? "" : content.slice(lineBreak + 1).trim();

  return { content: text, storagePath: storagePath || undefined };
}

function formatPostTime(dateString: string) {
  const date = new Date(dateString);

  if (Number.isNaN(date.getTime())) return "";

  const seconds = Math.max(
    0,
    Math.floor((Date.now() - date.getTime()) / 1000)
  );

  if (seconds < 60) return "Just now";

  const minutes = Math.floor(seconds / 60);

  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);

  if (hours < 24) {
    return `${hours} hr${hours === 1 ? "" : "s"} ago`;
  }

  const days = Math.floor(hours / 24);

  if (days < 7) {
    return `${days} day${days === 1 ? "" : "s"} ago`;
  }

  return date.toLocaleDateString();
}

function isValidPostMedia(value: unknown): value is PostMedia {
  if (!value || typeof value !== "object") return false;

  const media = value as Partial<PostMedia>;

  return (
    typeof media.mediaId === "string" &&
    (media.mediaType === "image" || media.mediaType === "video") &&
    typeof media.mediaName === "string" &&
    (media.thumbnailId === undefined || typeof media.thumbnailId === "string")
  );
}

function mapDatabasePost(row: DatabasePost): Post {
  const storedMediaItems = Array.isArray(row.media_items)
    ? row.media_items.filter(isValidPostMedia)
    : [];

  const mediaItems: PostMedia[] =
    storedMediaItems.length > 0
      ? storedMediaItems
      : row.media_path
        ? [
            {
              mediaId: row.media_path,
              mediaType: row.media_type ?? "image",
              mediaName: row.media_name ?? "Post media",
            },
          ]
        : [];

  const firstMedia = mediaItems[0];

  return {
    id: Number(row.id),
    author: row.author,
    username: row.username,
    authorId: row.user_id,
    content: row.content,
    world: row.world,
    likes: Number(row.likes ?? 0),
    comments: Number(row.comments ?? 0),
    views: Number(row.video_views ?? 0),
    time: formatPostTime(row.created_at),
    createdAt: row.created_at,
    ...(row.club_slug ? { clubSlug: row.club_slug } : {}),
    ...(firstMedia
      ? {
          mediaId: firstMedia.mediaId,
          mediaType: firstMedia.mediaType,
          mediaName: firstMedia.mediaName,
        }
      : {}),
    ...(mediaItems.length > 0 ? { mediaItems } : {}),
  };
}

function countLikes(rows: DatabaseLike[]) {
  const counts: Record<number, number> = {};

  for (const row of rows) {
    const postId = Number(row.post_id);
    counts[postId] = (counts[postId] ?? 0) + 1;
  }

  return counts;
}

function getStoragePath(mediaId: string | null | undefined) {
  if (!mediaId) return null;

  const prefix = "post-media/";

  if (!mediaId.startsWith(prefix)) return null;

  return mediaId.slice(prefix.length);
}

export function PostProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [postComments, setPostComments] = useState<
    Record<number, PostComment[]>
  >({});
  const [isLoaded, setIsLoaded] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<PostUploadStatus | null>(null);

  const postsRef = useRef<Post[]>([]);
  const voiceObjectUrlsRef = useRef<string[]>([]);
  const uploadStatusTimeoutRef = useRef<number | null>(null);

  const ensurePostLoaded = useCallback(async (postId: number) => {
    if (postsRef.current.some((post) => post.id === postId)) return;
    const supabase = createClient();
    const { data: row, error: postError } = await supabase
      .from("posts")
      .select("id, user_id, author, username, content, world, likes, comments, video_views, media_path, media_type, media_name, media_items, club_slug, created_at")
      .eq("id", postId)
      .maybeSingle();
    if (postError) throw postError;
    if (!row) throw new Error("This post could not be found.");

    const { data: commentRows, error: commentError } = await supabase
      .from("post_comments")
      .select("id, post_id, user_id, content, author, username, created_at, parent_comment_id")
      .eq("post_id", postId)
      .order("created_at", { ascending: true });
    if (commentError) throw commentError;

    const comments = (commentRows ?? []) as DatabaseComment[];
    const commentIds = comments.map((comment) => comment.id);
    const commentUserIds = [...new Set(comments.map((comment) => comment.user_id).filter((id): id is string => Boolean(id)))];
    const [{ data: currentUserResult }, commentLikeResult, commentProfileResult] = await Promise.all([
      supabase.auth.getUser(),
      commentIds.length
        ? supabase.from("post_comment_likes").select("comment_id, user_id").in("comment_id", commentIds)
        : Promise.resolve({ data: [], error: null }),
      commentUserIds.length
        ? supabase.from("profiles").select("id, display_name, username, avatar_url").in("id", commentUserIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (commentLikeResult.error) throw commentLikeResult.error;

    const commentLikes = new Map<number, { count: number; likedByMe: boolean }>();
    for (const like of (commentLikeResult.data ?? []) as DatabaseCommentLike[]) {
      const current = commentLikes.get(like.comment_id) ?? { count: 0, likedByMe: false };
      current.count += 1;
      if (like.user_id === currentUserResult.user?.id) current.likedByMe = true;
      commentLikes.set(like.comment_id, current);
    }
    const commentProfiles = new Map((commentProfileResult.data ?? []).map((profile) => [profile.id, profile]));
    const mappedComments: PostComment[] = await Promise.all(comments.map(async (comment) => {
      const parsed = parseVoiceComment(comment.content);
      let audioUrl: string | undefined;
      if (parsed.storagePath) {
        const { data: audioFile } = await supabase.storage.from("post-media").download(parsed.storagePath);
        if (audioFile) {
          audioUrl = URL.createObjectURL(audioFile);
          voiceObjectUrlsRef.current.push(audioUrl);
        } else {
          audioUrl = supabase.storage.from("post-media").getPublicUrl(parsed.storagePath).data.publicUrl;
        }
      }
      const profile = comment.user_id ? commentProfiles.get(comment.user_id) : undefined;
      const profileUsername = profile?.username?.trim();
      const likes = commentLikes.get(comment.id);
      return {
        id: comment.id,
        userId: comment.user_id,
        avatarUrl: resolveCommentAvatarUrl(supabase, profile?.avatar_url ?? null),
        author: profile?.display_name?.trim() || profileUsername?.replace(/^@/, "") || comment.author?.trim() || "VYBE user",
        username: profileUsername ? `@${profileUsername.replace(/^@/, "")}` : comment.username?.trim() || "",
        content: parsed.content,
        audioUrl,
        parentCommentId: comment.parent_comment_id,
        createdAt: formatPostTime(comment.created_at),
        likes: likes?.count ?? 0,
        likedByMe: likes?.likedByMe ?? false,
      };
    }));

    const post = { ...mapDatabasePost(row as DatabasePost), comments: mappedComments.length };
    setPosts((current) => {
      const merged = current.some((item) => item.id === postId)
        ? current
        : [...current, post].sort((left, right) => new Date(right.createdAt || 0).getTime() - new Date(left.createdAt || 0).getTime());
      postsRef.current = merged;
      return merged;
    });
    setPostComments((current) => ({ ...current, [postId]: mappedComments }));
  }, []);

  const completeUploadProgress = useCallback(() => {
    setUploadStatus((current) => current ? { ...current, percent: 100, currentFile: "", phase: "complete" } : null);
    if (uploadStatusTimeoutRef.current !== null) window.clearTimeout(uploadStatusTimeoutRef.current);
    uploadStatusTimeoutRef.current = window.setTimeout(() => setUploadStatus(null), 5000);
  }, []);

  const failUploadProgress = useCallback((message: string, title = "post") => {
    setUploadStatus((current) => ({ ...(current ?? { percent: 0, completedFiles: 0, totalFiles: 0 }), title, currentFile: "", phase: "error", message }));
    if (uploadStatusTimeoutRef.current !== null) window.clearTimeout(uploadStatusTimeoutRef.current);
    uploadStatusTimeoutRef.current = window.setTimeout(() => setUploadStatus(null), 8000);
  }, []);

  const uploadFilesWithProgress = useCallback(async (assets: UploadAsset[], title: string) => {
    if (!assets.length) return;
    const supabase = createClient();
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (!session?.access_token) throw new Error("Please log in before uploading media.");

    if (uploadStatusTimeoutRef.current !== null) window.clearTimeout(uploadStatusTimeoutRef.current);
    const totalBytes = assets.reduce((total, asset) => total + asset.blob.size, 0);
    let uploadedBytes = 0;
    let completedFiles = 0;
    setUploadStatus({ title, percent: 0, currentFile: assets[0].fileName, completedFiles: 0, totalFiles: assets.length, phase: "uploading" });

    try {
      for (const asset of assets) {
        const contentType = asset.contentType || asset.blob.type || "application/octet-stream";
        await uploadPostFileWithProgress(asset.path, asset.blob, asset.fileName, contentType, session.access_token, (loaded) => {
          const percent = totalBytes ? Math.min(99, Math.round(((uploadedBytes + loaded) / totalBytes) * 100)) : 99;
          setUploadStatus({ title, percent, currentFile: asset.fileName, completedFiles, totalFiles: assets.length, phase: "uploading" });
        });
        uploadedBytes += asset.blob.size;
        completedFiles += 1;
      }
      setUploadStatus({ title, percent: 100, currentFile: "", completedFiles: assets.length, totalFiles: assets.length, phase: "saving" });
    } catch (error) {
      failUploadProgress(error instanceof Error ? error.message : "Upload failed. Please try again.");
      throw error;
    }
  }, [failUploadProgress]);

  useEffect(() => {
    postsRef.current = posts;
  }, [posts]);

  useEffect(() => {
    let active = true;

    async function loadPosts() {
      let feedLoaded = false;
      try {
        const supabase = createClient();

        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError) throw authError;

        if (!user) {
          if (active) {
            postsRef.current = [];
            setPosts([]);
            setPostComments({});
          }

          return;
        }

        try {
          await ensureProfileForUser(supabase, user);
        } catch (profileError) {
          console.error("Unable to repair signed-in profile name:", profileError);
        }

        const { data: blockRows, error: blockError } = await supabase
          .from("blocked_users")
          .select("blocker_id, blocked_id")
          .or(`blocker_id.eq.${user.id},blocked_id.eq.${user.id}`);

        if (blockError) throw blockError;
        if (!active) return;

        const blockedAccountIds = new Set<string>();

        for (const relationship of (blockRows ??
          []) as BlockRelationship[]) {
          if (relationship.blocker_id === user.id) {
            blockedAccountIds.add(relationship.blocked_id);
          }

          if (relationship.blocked_id === user.id) {
            blockedAccountIds.add(relationship.blocker_id);
          }
        }

        const { data, error } = await supabase
          .from("posts")
          .select(
            "id, user_id, author, username, content, world, likes, comments, video_views, media_path, media_type, media_name, media_items, club_slug, created_at"
          )
          .order("created_at", { ascending: false })
          .limit(100);

        if (error) throw error;
        if (!active) return;

        const allRows = (data ?? []) as DatabasePost[];

        const rows = allRows.filter(
          (row) => !blockedAccountIds.has(row.user_id)
        );

        const postIds = rows.map((row) => Number(row.id));

        let likeCounts: Record<number, number> = {};

        if (postIds.length > 0) {
          const { data: likeRows, error: likeError } = await supabase
            .from("post_likes")
            .select("post_id")
            .in("post_id", postIds);

          if (likeError) throw likeError;

          likeCounts = countLikes((likeRows ?? []) as DatabaseLike[]);
        }

        if (!active) return;

        const loadedPosts = rows.map((row) => ({
          ...mapDatabasePost(row),
          likes: likeCounts[Number(row.id)] ?? 0,
        }));

        postsRef.current = loadedPosts;
        setPosts(loadedPosts);
        feedLoaded = true;
        if (active) setIsLoaded(true);

        if (postIds.length === 0) {
          setPostComments({});
          return;
        }

        const { data: commentRows, error: commentError } =
          await supabase
            .from("post_comments")
            .select(
              "id, post_id, user_id, content, author, username, created_at, parent_comment_id"
            )
            .in("post_id", postIds)
            .order("created_at", { ascending: true });

        if (commentError) throw commentError;
        if (!active) return;

        const commentIds = ((commentRows ?? []) as DatabaseComment[]).map(
          (comment) => comment.id
        );
        const { data: commentLikeRows, error: commentLikesError } =
          commentIds.length > 0
            ? await supabase
                .from("post_comment_likes")
                .select("comment_id, user_id")
                .in("comment_id", commentIds)
            : { data: [], error: null };

        if (commentLikesError) throw commentLikesError;

        const commentLikeCounts: Record<number, number> = {};
        const likedCommentIds = new Set<number>();
        for (const like of (commentLikeRows ?? []) as DatabaseCommentLike[]) {
          commentLikeCounts[like.comment_id] =
            (commentLikeCounts[like.comment_id] ?? 0) + 1;
          if (like.user_id === user.id) likedCommentIds.add(like.comment_id);
        }

        const commentUserIds = Array.from(
          new Set(
            ((commentRows ?? []) as DatabaseComment[])
              .map((comment) => comment.user_id)
              .filter((userId): userId is string => Boolean(userId))
          )
        );
        const commentProfiles = new Map<string, CommentProfile>();

        if (commentUserIds.length > 0) {
          const { data: profileRows, error: profilesError } = await supabase
            .from("profiles")
            .select("id, display_name, username, avatar_url")
            .in("id", commentUserIds);

          if (profilesError) {
            console.error("Could not load comment profiles:", profilesError);
          } else {
            for (const profile of (profileRows ?? []) as CommentProfile[]) {
              commentProfiles.set(profile.id, profile);
            }
          }
        }

        const parsedCommentContents = new Map<
          number,
          { content: string; audioUrl?: string }
        >();

        await Promise.all(
          ((commentRows ?? []) as DatabaseComment[]).map(async (comment) => {
            const parsed = parseVoiceComment(comment.content);

            if (!parsed.storagePath) {
              parsedCommentContents.set(comment.id, { content: parsed.content });
              return;
            }

            const { data: audioFile, error: audioError } = await supabase.storage
              .from("post-media")
              .download(parsed.storagePath);

            let audioUrl: string;

            if (audioFile && !audioError) {
              audioUrl = URL.createObjectURL(audioFile);
              voiceObjectUrlsRef.current.push(audioUrl);
            } else {
              const { data } = supabase.storage
                .from("post-media")
                .getPublicUrl(parsed.storagePath);
              audioUrl = data.publicUrl;
              if (audioError) {
                console.error("Could not load saved voice comment:", audioError);
              }
            }

            parsedCommentContents.set(comment.id, {
              content: parsed.content,
              audioUrl,
            });
          })
        );

        if (!active) return;

        const grouped: Record<number, PostComment[]> = {};
        const commentCounts: Record<number, number> = {};

        for (const comment of (commentRows ??
          []) as DatabaseComment[]) {
          const postId = Number(comment.post_id);
          const commentTime = formatPostTime(comment.created_at);
          const profile = comment.user_id
            ? commentProfiles.get(comment.user_id)
            : undefined;
          const profileUsername = profile?.username?.trim();
          const parsedContent = parsedCommentContents.get(comment.id) ?? {
            content: comment.content,
          };
          commentCounts[postId] = (commentCounts[postId] ?? 0) + 1;

          if (!grouped[postId]) {
            grouped[postId] = [];
          }

          grouped[postId].push({
            id: comment.id,
            userId: comment.user_id,
            avatarUrl: resolveCommentAvatarUrl(supabase, profile?.avatar_url ?? null),
            author:
              profile?.display_name?.trim() ||
              profileUsername?.replace(/^@/, "") ||
              comment.author?.trim() ||
              comment.username?.trim().replace(/^@/, "") ||
              "VYBE user",
            username: profileUsername
              ? `@${profileUsername.replace(/^@/, "")}`
              : comment.username?.trim() || "",
            content: parsedContent.content,
            audioUrl: parsedContent.audioUrl,
            parentCommentId: comment.parent_comment_id,
            createdAt: commentTime,
            likes: commentLikeCounts[comment.id] ?? 0,
            likedByMe: likedCommentIds.has(comment.id),
          });
        }

        setPostComments(grouped);
        setPosts((current) => {
          const updatedPosts = current.map((post) => ({
            ...post,
            comments: commentCounts[post.id] ?? 0,
          }));

          postsRef.current = updatedPosts;

          return updatedPosts;
        });
      } catch (error) {
        console.error("Could not load online posts:", error);

        if (active && !feedLoaded) {
          postsRef.current = [];
          setPosts([]);
          setPostComments({});
        }
      } finally {
        if (active) setIsLoaded(true);
      }
    }

    void loadPosts();

    return () => {
      active = false;
      voiceObjectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      voiceObjectUrlsRef.current = [];
    };
  }, []);

  const refreshLikeCounts = useCallback(async () => {
    const supabase = createClient();
    const postIds = postsRef.current.map((post) => post.id);

    if (postIds.length === 0) return;

    const { data, error } = await supabase
      .from("post_likes")
      .select("post_id")
      .in("post_id", postIds);

    if (error) {
      console.error("Could not refresh like counts:", error);
      return;
    }

    const counts = countLikes((data ?? []) as DatabaseLike[]);

    setPosts((current) => {
      const updatedPosts = current.map((post) => ({
        ...post,
        likes: counts[post.id] ?? 0,
      }));

      postsRef.current = updatedPosts;

      return updatedPosts;
    });
  }, []);

  useEffect(() => {
    if (!isLoaded || posts.length === 0) return;

    let active = true;
    let refreshing = false;

    const refresh = async () => {
      if (refreshing || !active) return;

      refreshing = true;

      try {
        await refreshLikeCounts();
      } finally {
        refreshing = false;
      }
    };

    const interval = window.setInterval(() => {
      void refresh();
    }, 5000);

    const handleFocus = () => {
      void refresh();
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener(
        "visibilitychange",
        handleVisibility
      );
    };
  }, [isLoaded, posts.length, refreshLikeCounts]);

  async function addPost(
    content: string,
    world: string,
    mediaFile?: File | File[],
    clubSlug?: string,
    videoThumbnail?: File
  ): Promise<number | null> {
    const cleanContent = content.trim();

    const mediaFiles = mediaFile
      ? Array.isArray(mediaFile)
        ? mediaFile
        : [mediaFile]
      : [];

    if (!cleanContent && mediaFiles.length === 0) return null;

    if (mediaFiles.length > 10) throw new Error("A post can contain up to 10 media items.");

    for (const file of mediaFiles) {
      const isImage = file.type.startsWith("image/");
      const isVideo = isVideoUpload(file);

      if (!isImage && !isVideo) {
        throw new Error("Please choose valid image or video files.");
      }

      if (file.size > 50 * 1024 * 1024) {
        throw new Error(
          `"${file.name}" is larger than 50 MB. Please choose a smaller file.`
        );
      }
    }

    const supabase = createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError) throw authError;

    if (!user) {
      throw new Error("Please log in before publishing a post.");
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("display_name, username")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) throw profileError;

    const rawUsername =
      profile?.username?.trim() ||
      user.email?.split("@")[0] ||
      "user";

    const username = `@${rawUsername.replace(/^@/, "")}`;
    const author =
      profile?.display_name?.trim() ||
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      profile?.username?.trim() ||
      user.email?.split("@")[0] ||
      "VYBE user";

    const uploadedMedia: UploadedMedia[] = [];
    const uploadedStoragePaths: string[] = [];

    try {
      const uploadItemsCount = mediaFiles.length + (videoThumbnail && mediaFiles.some(isVideoUpload) ? 1 : 0);
      const totalUploadBytes = mediaFiles.reduce((total, file) => total + file.size, 0) +
        (videoThumbnail && mediaFiles.some(isVideoUpload) ? videoThumbnail.size : 0);
      let uploadedBytes = 0;
      let completedFiles = 0;
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session?.access_token) throw new Error("Please log in before publishing a post.");

      if (uploadItemsCount > 0) {
        if (uploadStatusTimeoutRef.current !== null) window.clearTimeout(uploadStatusTimeoutRef.current);
        setUploadStatus({ title: "post", percent: 0, currentFile: mediaFiles[0]?.name || "Media", completedFiles: 0, totalFiles: uploadItemsCount, phase: "uploading" });
      }

      const reportProgress = (fileName: string, loadedBytes: number) => {
        if (uploadItemsCount === 0 || totalUploadBytes === 0) return;
        const percent = Math.min(99, Math.round(((uploadedBytes + loadedBytes) / totalUploadBytes) * 100));
        setUploadStatus({ title: "post", percent, currentFile: fileName, completedFiles, totalFiles: uploadItemsCount, phase: "uploading" });
      };

      for (let index = 0; index < mediaFiles.length; index += 1) {
        const file = mediaFiles[index];
        const isVideo = isVideoUpload(file);

        const safeName = file.name.replace(
          /[^a-zA-Z0-9._-]/g,
          "_"
        );

        const storagePath = `${user.id}/${Date.now()}-${index}-${safeName}`;

        await uploadPostFileWithProgress(storagePath, file, file.name, getUploadContentType(file), session.access_token, (loaded) => reportProgress(file.name, loaded));
        uploadedStoragePaths.push(storagePath);
        uploadedBytes += file.size;
        completedFiles += 1;

        let thumbnailId: string | undefined;
        if (isVideo && videoThumbnail) {
          const thumbnailPath = `${user.id}/${Date.now()}-${index}-cover.jpg`;
          await uploadPostFileWithProgress(thumbnailPath, videoThumbnail, videoThumbnail.name, "image/jpeg", session.access_token, (loaded) => reportProgress("Video cover", loaded));
          thumbnailId = `post-media/${thumbnailPath}`;
          uploadedStoragePaths.push(thumbnailPath);
          uploadedBytes += videoThumbnail.size;
          completedFiles += 1;
        }

        uploadedMedia.push({
          storagePath,
          media: {
            mediaId: `post-media/${storagePath}`,
            mediaType: isVideo ? "video" : "image",
            mediaName: file.name,
            ...(thumbnailId ? { thumbnailId } : {}),
          },
        });
      }

      const mediaItems = uploadedMedia.map((item) => item.media);
      const firstMedia = mediaItems[0];
      if (uploadItemsCount > 0) {
        setUploadStatus({ title: "post", percent: 100, currentFile: "", completedFiles: uploadItemsCount, totalFiles: uploadItemsCount, phase: "saving" });
      }

      const normalizedClubSlug = clubSlug?.trim() || null;

      const { data, error } = await supabase
        .from("posts")
        .insert({
          user_id: user.id,
          author,
          username,
          content: cleanContent,
          world,
          media_path: firstMedia?.mediaId ?? null,
          media_type: firstMedia?.mediaType ?? null,
          media_name: firstMedia?.mediaName ?? null,
          media_items: mediaItems,
          club_slug: normalizedClubSlug,
        })
        .select(
          "id, user_id, author, username, content, world, likes, comments, video_views, media_path, media_type, media_name, media_items, club_slug, created_at"
        )
        .single();

      if (error) throw error;

      const newPost = mapDatabasePost(data as DatabasePost);

      setPosts((current) => {
        const updatedPosts = [
          { ...newPost, likes: 0 },
          ...current.filter((post) => post.id !== newPost.id),
        ];

        postsRef.current = updatedPosts;

        return updatedPosts;
      });
      if (uploadItemsCount > 0) {
        completeUploadProgress();
      }
      return newPost.id;
    } catch (error) {
      if (uploadedStoragePaths.length > 0) {
        const { error: cleanupError } = await supabase.storage
          .from("post-media")
          .remove(uploadedStoragePaths);

        if (cleanupError) {
          console.error(
            "Could not clean up uploaded post media:",
            cleanupError
          );
        }
      }

      if (mediaFiles.length > 0) {
        const message = error instanceof Error ? error.message : "Post upload failed. Please try again.";
        failUploadProgress(message, "post");
      }

      throw error;
    }
  }

  async function deletePost(postId: number) {
    const supabase = createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError) throw authError;

    if (!user) {
      throw new Error("Please log in before deleting a post.");
    }

    // Retrieve the post only if the signed-in user owns it.
    const { data: postData, error: fetchError } = await supabase
      .from("posts")
      .select("id, user_id, media_path, media_items")
      .eq("id", postId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (fetchError) {
      console.error("Could not verify post ownership:", fetchError);
      throw fetchError;
    }

    if (!postData) {
      throw new Error(
        "You can only delete a post that belongs to your account."
      );
    }

    // Delete the database post first. The posts table's RLS policy
    // must also restrict deletion to the post owner.
    const { data: deletedRows, error: deleteError } = await supabase
      .from("posts")
      .delete()
      .eq("id", postId)
      .eq("user_id", user.id)
      .select("id");

    if (deleteError) {
      console.error("Could not delete post:", deleteError);
      throw deleteError;
    }

    if (!deletedRows || deletedRows.length === 0) {
      throw new Error(
        "The post was not deleted. Please check your database permissions."
      );
    }

    // Remove it from the UI immediately after Supabase confirms deletion.
    setPosts((current) => {
      const updatedPosts = current.filter((post) => post.id !== postId);
      postsRef.current = updatedPosts;
      return updatedPosts;
    });

    setPostComments((current) => {
      const updatedComments = { ...current };
      delete updatedComments[postId];
      return updatedComments;
    });

    // Clean up uploaded images/videos where possible. A storage cleanup
    // failure must not undo the successful database deletion.
    const mediaPaths = new Set<string>();

    const legacyPath = getStoragePath(postData.media_path);

    if (legacyPath) {
      mediaPaths.add(legacyPath);
    }

    const mediaItems = Array.isArray(postData.media_items)
      ? postData.media_items.filter(isValidPostMedia)
      : [];

    for (const item of mediaItems) {
      const path = getStoragePath(item.mediaId);
      if (path) mediaPaths.add(path);
      const thumbnailPath = getStoragePath(item.thumbnailId);
      if (thumbnailPath) mediaPaths.add(thumbnailPath);
    }

    if (mediaPaths.size > 0) {
      const { error: storageError } = await supabase.storage
        .from("post-media")
        .remove(Array.from(mediaPaths));

      if (storageError) {
        console.error(
          "Post deleted, but its media files could not be cleaned up:",
          storageError
        );
      }
    }

    window.dispatchEvent(new Event("project-one-posts-updated"));
  }

  async function likePost(postId: number) {
    const supabase = createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError) throw authError;

    if (!user) {
      throw new Error("Please log in to like a post.");
    }

    const { error } = await supabase.from("post_likes").insert({
      post_id: postId,
      user_id: user.id,
    });

    if (error && error.code !== "23505") {
      console.error("Could not like post:", error);
      throw error;
    }

    await refreshLikeCounts();

    window.dispatchEvent(new Event("project-one-likes-updated"));
  }

  async function unlikePost(postId: number) {
    const supabase = createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError) throw authError;

    if (!user) {
      throw new Error("Please log in to unlike a post.");
    }

    const { error } = await supabase
      .from("post_likes")
      .delete()
      .eq("post_id", postId)
      .eq("user_id", user.id);

    if (error) {
      console.error("Could not unlike post:", error);
      throw error;
    }

    await refreshLikeCounts();

    window.dispatchEvent(new Event("project-one-likes-updated"));
  }

  async function recordVideoView(postId: number) {
    const { data, error } = await createClient().rpc("record_post_video_view", { p_post_id: postId });
    if (error) throw error;
    const views = Number(data ?? 0);
    setPosts((current) => {
      const updatedPosts = current.map((post) => post.id === postId ? { ...post, views } : post);
      postsRef.current = updatedPosts;
      return updatedPosts;
    });
    window.dispatchEvent(new CustomEvent("project-one-video-views-updated", { detail: { postId, views } }));
    return views;
  }

  async function addComment(
    postId: number,
    comment: string,
    audioFile?: File,
    parentCommentId?: number | null
  ) {
    const cleanComment = comment.trim();

    if (!cleanComment && !audioFile) return;

    const supabase = createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError) throw authError;
    if (!user) return;

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("display_name, username")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error("Could not load comment profile:", profileError);
      throw profileError;
    }

    const rawUsername =
      profile?.username?.trim() ||
      user.email?.split("@")[0] ||
      "user";

    const username = `@${rawUsername.replace(/^@/, "")}`;
    const author =
      profile?.display_name?.trim() ||
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      profile?.username?.trim() ||
      user.email?.split("@")[0] ||
      "VYBE user";

    let audioPath: string | undefined;

    if (audioFile) {
      const extension = audioFile.type.includes("mp4") ? "m4a" : "webm";
      audioPath = `${user.id}/comments/${Date.now()}-${crypto.randomUUID()}.${extension}`;

      const { error: uploadError } = await supabase.storage
        .from("post-media")
        .upload(audioPath, audioFile, {
          upsert: false,
          contentType: audioFile.type || "audio/webm",
        });

      if (uploadError) throw uploadError;
    }

    const storedContent = audioPath
      ? `${VOICE_COMMENT_PREFIX}${audioPath}\n${cleanComment}`
      : cleanComment;

    const { data: insertedComment, error: insertError } =
      await supabase
        .from("post_comments")
        .insert({
          post_id: postId,
          user_id: user.id,
          author,
          username,
          content: storedContent,
          parent_comment_id: parentCommentId ?? null,
        })
        .select("id, created_at, parent_comment_id")
        .single();

    if (insertError) {
      if (audioPath) {
        await supabase.storage.from("post-media").remove([audioPath]);
      }
      console.error("Could not add comment:", insertError);
      throw insertError;
    }

    const { count, error: countError } = await supabase
      .from("post_comments")
      .select("id", { count: "exact", head: true })
      .eq("post_id", postId);

    if (countError) {
      console.error("Could not count comments:", countError);
      throw countError;
    }

    const commentTime = insertedComment?.created_at
      ? formatPostTime(insertedComment.created_at)
      : "Just now";
    const audioUrl = audioPath
      ? supabase.storage.from("post-media").getPublicUrl(audioPath).data.publicUrl
      : undefined;

    setPostComments((current) => ({
      ...current,
      [postId]: [
        ...(current[postId] || []),
        {
          id: insertedComment.id,
          userId: user.id,
          author,
          username,
          content: cleanComment,
          audioUrl,
          parentCommentId: insertedComment.parent_comment_id,
          createdAt: commentTime,
          likes: 0,
          likedByMe: false,
        },
      ],
    }));

    setPosts((current) => {
      const updatedPosts = current.map((post) =>
        post.id === postId
          ? { ...post, comments: count ?? post.comments + 1 }
          : post
      );

      postsRef.current = updatedPosts;

      return updatedPosts;
    });
  }

  async function toggleCommentLike(postId: number, commentId: number) {
    const supabase = createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError) throw authError;
    if (!user) throw new Error("Please log in to like a comment.");

    const comment = (postComments[postId] ?? []).find(
      (item) => item.id === commentId
    );
    if (!comment) return;

    if (comment.likedByMe) {
      const { error } = await supabase
        .from("post_comment_likes")
        .delete()
        .eq("comment_id", commentId)
        .eq("user_id", user.id);
      if (error) throw error;
    } else {
      const { error } = await supabase.from("post_comment_likes").insert({
        comment_id: commentId,
        user_id: user.id,
      });
      if (error) throw error;
    }

    setPostComments((current) => ({
      ...current,
      [postId]: (current[postId] ?? []).map((item) =>
        item.id === commentId
          ? {
              ...item,
              likes: Math.max(0, item.likes + (item.likedByMe ? -1 : 1)),
              likedByMe: !item.likedByMe,
            }
          : item
      ),
    }));
  }

  async function deleteComment(postId: number, commentId: number) {
    const supabase = createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError) throw authError;
    if (!user) throw new Error("Please log in before deleting a comment.");

    const { data: comment, error: lookupError } = await supabase
      .from("post_comments")
      .select("id, post_id, user_id, content")
      .eq("id", commentId)
      .eq("post_id", postId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (lookupError) throw lookupError;
    if (!comment) throw new Error("You can only delete your own comments.");

    const { data: deletedRows, error: deleteError } = await supabase
      .from("post_comments")
      .delete()
      .eq("id", commentId)
      .eq("post_id", postId)
      .eq("user_id", user.id)
      .select("id");

    if (deleteError) throw deleteError;
    if (!deletedRows?.length) {
      throw new Error("The comment was not deleted. Check your database permissions.");
    }

    const parsedComment = parseVoiceComment(comment.content);
    if (parsedComment.storagePath) {
      const { error: storageError } = await supabase.storage
        .from("post-media")
        .remove([parsedComment.storagePath]);
      if (storageError) {
        console.error("Could not remove comment voice recording:", storageError);
      }
    }

    setPostComments((current) => ({
      ...current,
      [postId]: (current[postId] ?? [])
        .filter((item) => item.id !== commentId)
        .map((item) =>
          item.parentCommentId === commentId
            ? { ...item, parentCommentId: null }
            : item
        ),
    }));

    const { count, error: countError } = await supabase
      .from("post_comments")
      .select("id", { count: "exact", head: true })
      .eq("post_id", postId);

    if (countError) {
      console.error("Could not refresh comment count:", countError);
    }

    setPosts((current) => {
      const updatedPosts = current.map((post) =>
        post.id === postId
          ? {
              ...post,
              comments:
                count ?? Math.max(0, post.comments - 1),
            }
          : post
      );
      postsRef.current = updatedPosts;
      return updatedPosts;
    });
  }

  if (!isLoaded) {
    return (
      <div
        className="min-h-screen bg-white"
        aria-label="Loading posts"
      />
    );
  }

  return (
    <PostContext.Provider
      value={{
        posts,
        postComments,
        uploadStatus,
        uploadFilesWithProgress,
        completeUploadProgress,
        failUploadProgress,
        addPost,
        deletePost,
        likePost,
        unlikePost,
        recordVideoView,
        ensurePostLoaded,
        addComment,
        toggleCommentLike,
        deleteComment,
      }}
    >
      {children}
      {uploadStatus && (
        <div className="pointer-events-none fixed bottom-24 right-4 z-[80] w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-gray-200 bg-white/95 p-4 text-gray-800 shadow-xl backdrop-blur-sm sm:bottom-5" role="status" aria-live="polite">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold">
                {uploadStatus.phase === "uploading" ? `Uploading ${uploadStatus.title || "post media"}` : uploadStatus.phase === "saving" ? `Finishing your ${uploadStatus.title || "post"}` : uploadStatus.phase === "complete" ? `${(uploadStatus.title || "Post").replace(/^./, (letter) => letter.toUpperCase())} published` : `${(uploadStatus.title || "Upload").replace(/^./, (letter) => letter.toUpperCase())} upload failed`}
              </p>
              {uploadStatus.phase === "uploading" && <p className="mt-1 truncate text-xs text-gray-500">{uploadStatus.currentFile}</p>}
              {uploadStatus.phase === "saving" && <p className="mt-1 text-xs text-gray-500">Saving your {uploadStatus.title || "post"} details…</p>}
              {uploadStatus.phase === "complete" && <p className="mt-1 text-xs text-gray-500">Your {uploadStatus.title || "post"} is ready.</p>}
              {uploadStatus.phase === "error" && <p className="mt-1 text-xs text-red-600">{uploadStatus.message}</p>}
            </div>
            {(uploadStatus.phase === "uploading" || uploadStatus.phase === "saving") && <span className="shrink-0 text-sm font-semibold tabular-nums">{uploadStatus.percent}%</span>}
          </div>
          {(uploadStatus.phase === "uploading" || uploadStatus.phase === "saving" || uploadStatus.phase === "complete") && <div className="mt-3 h-2 overflow-hidden rounded-full bg-gray-100"><div className={`h-full rounded-full bg-[#7d80e8] transition-[width] duration-200 ${uploadStatus.phase === "saving" ? "animate-pulse" : ""}`} style={{ width: `${uploadStatus.percent}%` }} /></div>}
          {uploadStatus.phase === "uploading" && <p className="mt-2 text-right text-[11px] text-gray-400">You can keep using VYBE while this uploads.</p>}
        </div>
      )}
    </PostContext.Provider>
  );
}

export function usePosts() {
  const context = useContext(PostContext);

  if (context === null) {
    throw new Error("usePosts must be used inside PostProvider");
  }

  return context;
}
