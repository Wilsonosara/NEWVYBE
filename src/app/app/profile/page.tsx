
"use client";

/* eslint-disable @next/next/no-img-element */

import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "../../../../utils/supabase/client";
import { ensureProfileForUser } from "../../../../utils/supabase/ensure-profile";
import { usePosts } from "../PostContext";
import ContactAvatarIcon from "../ContactAvatarIcon";
import ProfileAvatar from "../ProfileAvatar";
import type { Post, PostMedia } from "../../lib/posts";
import { getMedia } from "../../lib/mediaStorage";

const PROFILE_KEY = "project-one-profile";
const AVATAR_BUCKET = "avatars";
const MAX_AVATAR_SIZE = 5 * 1024 * 1024;

const DEFAULT_BIO =
  "Building connections, sharing ideas, and exploring every world. 🌍";

type ProfileData = {
  id: string;
  name: string;
  username: string;
  bio: string;
  avatarUrl?: string | null;
  isVerified?: boolean;
};

type VerificationAccountType = "person_creator" | "professional" | "athlete" | "organization";
type VerificationStatus = "pending" | "approved" | "declined" | "appeal_pending";
type VerificationRequest = {
  id: string;
  account_type: VerificationAccountType;
  legal_name: string;
  evidence_link: string | null;
  evidence_path: string | null;
  notes: string;
  status: VerificationStatus;
  appeal_message: string | null;
  created_at: string;
};

type FollowListUser = {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
};

type HighlightItem = {
  id: number;
  highlight_id: number;
  story_id: string;
  media_path: string | null;
  media_type: "image" | "video" | null;
  added_at: string;
};

type ProfileHighlight = {
  id: number;
  title: string;
  cover: string | null;
  items: {
    id: string;
    url: string;
    isVideo: boolean;
  }[];
};

type FeaturedMoment = { id: string; memory_date: string; caption: string; moment_media: { id: string; storage_path: string; media_type: "image" | "video" | "audio" }[] };

function normalizeUsername(value: string) {
  return value.trim().replace(/^@/, "").toLowerCase();
}

function escapeUsernamePattern(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

function formatNameFromUsername(value: string) {
  const cleaned = value.trim().replace(/^@/, "");

  return cleaned
    .replace(/[._-]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function formatUsername(value: string) {
  const cleaned = normalizeUsername(value);
  return cleaned ? `@${cleaned}` : "";
}

function Avatar({
  src,
  name,
  className,
}: {
  src?: string | null;
  name: string;
  className: string;
}) {
  return <ProfileAvatar src={src} name={name} className={className} />;
}

function ProfilePostTile({ post }: { post: Post }) {
  const router = useRouter();
  const [mediaUrl, setMediaUrl] = useState("");
  const fallbackMedia: PostMedia | undefined = post.mediaId && post.mediaType
    ? { mediaId: post.mediaId, mediaType: post.mediaType, mediaName: post.mediaName || "Post media" }
    : undefined;
  const mediaItems = post.mediaItems?.length ? post.mediaItems : fallbackMedia ? [fallbackMedia] : [];
  const media = mediaItems[0];
  const currentMediaId = media?.mediaId;

  useEffect(() => {
    if (!currentMediaId) return;
    const supabase = createClient();
    let objectUrl = "";
    let active = true;
    const loadMedia = async () => {
      if (currentMediaId.startsWith("post-media/")) {
        const { data } = supabase.storage.from("post-media").getPublicUrl(currentMediaId.slice("post-media/".length));
        if (active) setMediaUrl(data.publicUrl);
        return;
      }
      try {
        const file = await getMedia(currentMediaId);
        if (!active || !file) return;
        objectUrl = URL.createObjectURL(file);
        setMediaUrl(objectUrl);
      } catch (error) {
        console.error("Could not load profile post media:", error);
      }
    };
    void loadMedia();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [currentMediaId]);

  return (
    <button
      type="button"
      onClick={() => router.push(`/app?post=${encodeURIComponent(String(post.id))}&open=1`)}
      aria-label={`Open post by ${post.author} on Home`}
      className="group relative aspect-square overflow-hidden rounded-2xl bg-gradient-to-br from-[#ddd8ff] via-[#f2eaff] to-[#c6b6ff]"
    >
      {mediaUrl && media?.mediaType === "video" ? (
        <video src={mediaUrl} muted playsInline className="h-full w-full object-cover" />
      ) : mediaUrl ? (
        <img src={mediaUrl} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm font-medium leading-5 text-[#43396a]">
          {post.world || "VYBE post"}
        </span>
      )}
      {media?.mediaType === "video" && <span className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2 py-1 text-[10px] font-semibold text-white">◉ {new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(post.views ?? 0)} views</span>}
    </button>
  );
}

function ProfilePageContent() {
  const { posts } = usePosts();
  const router = useRouter();
  const searchParams = useSearchParams();
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [currentUserId, setCurrentUserId] = useState("");
  const [ownProfileLoading, setOwnProfileLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");

  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState(DEFAULT_BIO);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  const [editing, setEditing] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [profileMessage, setProfileMessage] = useState("");

  const [draftName, setDraftName] = useState("");
  const [draftUsername, setDraftUsername] = useState("");
  const [draftBio, setDraftBio] = useState(DEFAULT_BIO);

  const [selectedAvatarFile, setSelectedAvatarFile] = useState<File | null>(
    null
  );
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);

  const [tab, setTab] = useState("Posts");
  const [savedPostIds, setSavedPostIds] = useState<number[]>([]);
  const [likedPostIds, setLikedPostIds] = useState<number[]>([]);
  const [followingCount, setFollowingCount] = useState(0);
  const [followersCount, setFollowersCount] = useState(0);
  const [memberSince, setMemberSince] = useState("");
  const [isVerified, setIsVerified] = useState(false);
  const [verificationRequest, setVerificationRequest] = useState<VerificationRequest | null>(null);
  const [verificationDialogOpen, setVerificationDialogOpen] = useState(false);
  const [verificationAccountType, setVerificationAccountType] = useState<VerificationAccountType>("person_creator");
  const [verificationLegalName, setVerificationLegalName] = useState("");
  const [verificationEvidenceLink, setVerificationEvidenceLink] = useState("");
  const [verificationNotes, setVerificationNotes] = useState("");
  const [verificationEvidenceFile, setVerificationEvidenceFile] = useState<File | null>(null);
  const [verificationAppealText, setVerificationAppealText] = useState("");
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [verificationError, setVerificationError] = useState("");
  const [verificationMessage, setVerificationMessage] = useState("");
  const [followListType, setFollowListType] = useState<"followers" | "following" | null>(null);
  const [followListUsers, setFollowListUsers] = useState<FollowListUser[]>([]);
  const [followListLoading, setFollowListLoading] = useState(false);
  const [followListError, setFollowListError] = useState("");

  const [requestedUsername, setRequestedUsername] = useState<string | null>(
    () => {
      const requested = searchParams.get("username");
      return requested ? normalizeUsername(requested) : "";
    }
  );
  const [requestedProfileId, setRequestedProfileId] = useState<string | null>(
    () => searchParams.get("id")
  );
  const [publicProfile, setPublicProfile] = useState<ProfileData | null>(null);
  const [publicProfileLoading, setPublicProfileLoading] = useState(true);
  const [publicProfileNotFound, setPublicProfileNotFound] = useState(false);

  const [isFollowing, setIsFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [followError, setFollowError] = useState("");

  const [profileHighlights, setProfileHighlights] = useState<
    ProfileHighlight[]
  >([]);
  const [loadingHighlights, setLoadingHighlights] = useState(false);
  const [openedProfileHighlight, setOpenedProfileHighlight] =
    useState<ProfileHighlight | null>(null);
  const [profileHighlightIndex, setProfileHighlightIndex] = useState(0);
  const [profileMoments, setProfileMoments] = useState<FeaturedMoment[]>([]);
  const [profileMomentUrls, setProfileMomentUrls] = useState<Record<string, string>>({});

  async function openFollowList(type: "followers" | "following") {
    setFollowListType(type);
    setFollowListUsers([]);
    setFollowListError("");
    setFollowListLoading(true);

    try {
      const targetUserId = displayedProfile?.id || currentUserId;
      if (!targetUserId) throw new Error("Unable to identify this profile.");
      const supabase = createClient();
      const { data: followRows, error: followError } = await supabase
        .from("follows")
        .select("follower_id, following_id")
        .eq(type === "followers" ? "following_id" : "follower_id", targetUserId);

      if (followError) throw followError;
      const userIds = (followRows ?? []).map((row) => type === "followers" ? row.follower_id : row.following_id);
      if (!userIds.length) return;

      const { data: profileRows, error: profileError } = await supabase
        .from("profiles")
        .select("id, username, display_name, avatar_url")
        .in("id", userIds);

      if (profileError) throw profileError;
      const profilesById = new Map((profileRows ?? []).map((profile) => [profile.id, profile]));
      setFollowListUsers(userIds.flatMap((id) => {
        const profile = profilesById.get(id);
        if (!profile) return [];
        return [{
          id: profile.id,
          name: profile.display_name?.trim() || profile.username || "VYBE member",
          username: profile.username || "",
          avatarUrl: profile.avatar_url || null,
        }];
      }));
    } catch (error) {
      console.error(`Unable to load ${type}:`, error);
      setFollowListError(`Could not load ${type}. Please try again.`);
    } finally {
      setFollowListLoading(false);
    }
  }

  useEffect(() => {
    const requested = searchParams.get("username");
    const requestedId = searchParams.get("id");

    const updateProfileRequest = window.setTimeout(() => {
      setRequestedUsername(requested ? normalizeUsername(requested) : "");
      setRequestedProfileId(requestedId);
    }, 0);

    return () => window.clearTimeout(updateProfileRequest);
  }, [searchParams]);

  useEffect(() => {
    if (!selectedAvatarFile) {
      const clearPreview = window.setTimeout(
        () => setAvatarPreview(null),
        0
      );

      return () => window.clearTimeout(clearPreview);
    }

    const objectUrl = URL.createObjectURL(selectedAvatarFile);
    const updatePreview = window.setTimeout(
      () => setAvatarPreview(objectUrl),
      0
    );

    return () => {
      window.clearTimeout(updatePreview);
      URL.revokeObjectURL(objectUrl);
    };
  }, [selectedAvatarFile]);

  async function handleLogout() {
    setLoggingOut(true);
    setLogoutError("");

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signOut();

      if (error) {
        setLogoutError("Unable to log out. Please try again.");
        return;
      }

      router.replace("/login");
      router.refresh();
    } catch {
      setLogoutError(
        "Unable to log out. Please check your connection and try again."
      );
    } finally {
      setLoggingOut(false);
    }
  }

  function handleAvatarSelection(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];

    if (!file) return;

    setProfileError("");
    setProfileMessage("");

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif",
    ];

    if (!allowedTypes.includes(file.type)) {
      setProfileError("Choose a JPG, PNG, WEBP, or GIF image.");
      event.target.value = "";
      return;
    }

    if (file.size > MAX_AVATAR_SIZE) {
      setProfileError("Your profile picture must be 5 MB or smaller.");
      event.target.value = "";
      return;
    }

    setSelectedAvatarFile(file);
  }

  function startVerificationRequest() {
    setVerificationAccountType("person_creator");
    setVerificationLegalName(name);
    setVerificationEvidenceLink("");
    setVerificationNotes("");
    setVerificationEvidenceFile(null);
    setVerificationError("");
    setVerificationMessage("");
    setVerificationDialogOpen(true);
  }

  async function submitVerificationRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (verificationBusy) return;
    setVerificationBusy(true);
    setVerificationError("");
    setVerificationMessage("");
    let uploadedEvidencePath: string | null = null;

    try {
      const supabase = createClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) throw new Error("Please sign in again to request verification.");

      const legalName = verificationLegalName.trim();
      const evidenceLink = verificationEvidenceLink.trim();
      if (!legalName) throw new Error("Enter the name associated with this account.");
      if (!evidenceLink && !verificationEvidenceFile) throw new Error("Add a public evidence link or upload a supporting document.");
      if (evidenceLink) {
        let parsedLink: URL;
        try { parsedLink = new URL(evidenceLink); } catch { throw new Error("Enter a valid evidence link starting with https://."); }
        if (parsedLink.protocol !== "https:" && parsedLink.protocol !== "http:") throw new Error("Use an http or https evidence link.");
      }

      if (verificationEvidenceFile) {
        const extensions: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
        if (!extensions[verificationEvidenceFile.type]) throw new Error("Upload a JPG, PNG, WEBP, or PDF document.");
        if (verificationEvidenceFile.size > 10 * 1024 * 1024) throw new Error("Supporting documents must be 10 MB or smaller.");
        uploadedEvidencePath = `${user.id}/${crypto.randomUUID()}.${extensions[verificationEvidenceFile.type]}`;
        const { error: uploadError } = await supabase.storage
          .from("verification-evidence")
          .upload(uploadedEvidencePath, verificationEvidenceFile, { contentType: verificationEvidenceFile.type, cacheControl: "0", upsert: false });
        if (uploadError) throw new Error(`Could not upload your evidence: ${uploadError.message}`);
      }

      const { data, error } = await supabase
        .from("verification_requests")
        .insert({
          user_id: user.id,
          account_type: verificationAccountType,
          legal_name: legalName,
          evidence_link: evidenceLink || null,
          evidence_path: uploadedEvidencePath,
          notes: verificationNotes.trim(),
          status: "pending",
        })
        .select("id, account_type, legal_name, evidence_link, evidence_path, notes, status, appeal_message, created_at")
        .single();
      if (error) throw error;

      setVerificationRequest(data as VerificationRequest);
      setVerificationDialogOpen(false);
      setVerificationMessage("Your verification request has been submitted for review.");
    } catch (error) {
      if (uploadedEvidencePath) {
        await createClient().storage.from("verification-evidence").remove([uploadedEvidencePath]).catch(() => undefined);
      }
      console.error("Unable to submit verification request:", error);
      setVerificationError(error instanceof Error ? error.message : "Unable to submit your request. Please try again.");
    } finally {
      setVerificationBusy(false);
    }
  }

  async function appealVerificationRequest() {
    if (!verificationRequest || verificationBusy) return;
    setVerificationBusy(true);
    setVerificationError("");
    setVerificationMessage("");
    try {
      const { error } = await createClient().rpc("appeal_verification_request", {
        p_request_id: verificationRequest.id,
        p_message: verificationAppealText.trim(),
      });
      if (error) throw error;
      setVerificationRequest({ ...verificationRequest, status: "appeal_pending", appeal_message: verificationAppealText.trim() });
      setVerificationMessage("Your appeal has been submitted for review.");
      setVerificationAppealText("");
    } catch (error) {
      console.error("Unable to submit verification appeal:", error);
      setVerificationError(error instanceof Error ? error.message : "Unable to submit your appeal. Please try again.");
    } finally {
      setVerificationBusy(false);
    }
  }

  async function uploadAvatar(
    supabase: ReturnType<typeof createClient>,
    userId: string,
    file: File
  ) {
    const extension = file.name.split(".").pop()?.toLowerCase() || "jpg";
    const safeExtension = /^[a-z0-9]+$/.test(extension) ? extension : "jpg";
    const filePath = `${userId}/${Date.now()}-${crypto.randomUUID()}.${safeExtension}`;

    const { error: uploadError } = await supabase.storage
      .from(AVATAR_BUCKET)
      .upload(filePath, file, {
        cacheControl: "3600",
        contentType: file.type,
        upsert: false,
      });

    if (uploadError) {
      console.error("Unable to upload profile picture:", uploadError);
      throw new Error(
        uploadError.message ||
          "Unable to upload your picture. Please try again."
      );
    }

    const { data } = supabase.storage
      .from(AVATAR_BUCKET)
      .getPublicUrl(filePath);

    if (!data?.publicUrl) {
      throw new Error("The picture uploaded, but its public URL was unavailable.");
    }

    return data.publicUrl;
  }

  useEffect(() => {
    let cancelled = false;

    async function loadOwnProfile() {
      let localProfile: Partial<ProfileData> = {};

      try {
        const stored = localStorage.getItem(PROFILE_KEY);
        if (stored) localProfile = JSON.parse(stored) as Partial<ProfileData>;
      } catch {
        localProfile = {};
      }

      try {
        const supabase = createClient();

        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (cancelled) return;

        if (userError || !user) {
          setCurrentUserId("");
          return;
        }

        setCurrentUserId(user.id);
        if (user.created_at) {
          setMemberSince(new Date(user.created_at).toLocaleDateString("en-US", { month: "short", year: "numeric" }));
        }

        const { data: loadedProfile, error: profileLoadError } = await supabase
          .from("profiles")
          .select("id, username, display_name, bio, avatar_url, is_verified")
          .eq("id", user.id)
          .maybeSingle();

        if (cancelled) return;

        if (profileLoadError) {
          console.error("Unable to load profile:", profileLoadError);
        }

        let profile = loadedProfile;

        if (!profileLoadError) {
          try {
            profile = await ensureProfileForUser(supabase, user);
          } catch (profileCreateError) {
            console.error("Unable to create or repair profile:", profileCreateError);
          }
        }

        if (profile) {
          const nextName =
            profile.display_name ||
            formatNameFromUsername(profile.username || "") ||
            user.email?.split("@")[0] ||
            "VYBE member";

          const nextUsername = formatUsername(
            profile.username || user.email?.split("@")[0] || "user"
          );

          const nextBio = profile.bio || DEFAULT_BIO;
          const nextAvatarUrl: string | null = profile.avatar_url || null;
          setIsVerified(Boolean(profile.is_verified));

          setName(nextName);
          setUsername(nextUsername);
          setBio(nextBio);
          setAvatarUrl(nextAvatarUrl);

          setDraftName(nextName);
          setDraftUsername(nextUsername);
          setDraftBio(nextBio);

          try {
            localStorage.setItem(
              PROFILE_KEY,
              JSON.stringify({
                id: user.id,
                name: nextName,
                username: nextUsername,
                bio: nextBio,
                avatarUrl: nextAvatarUrl,
              })
            );
          } catch {
            // Supabase remains the primary source of truth.
          }
        } else {
          const metadataName = user.user_metadata?.full_name;
          const nextName =
            localProfile.name ||
            (typeof metadataName === "string" ? metadataName.trim() : "") ||
            user.email?.split("@")[0] ||
            "VYBE member";
          const nextUsername = formatUsername(
            localProfile.username || user.email?.split("@")[0] || "user"
          );
          const nextBio = localProfile.bio || DEFAULT_BIO;
          const nextAvatarUrl = localProfile.avatarUrl || null;

          setName(nextName);
          setUsername(nextUsername);
          setBio(nextBio);
          setAvatarUrl(nextAvatarUrl);
          setIsVerified(false);

          setDraftName(nextName);
          setDraftUsername(nextUsername);
          setDraftBio(nextBio);
        }
      } catch (error) {
        if (!cancelled) {
          console.error("Unable to load profile:", error);

          if (localProfile.name) setName(localProfile.name);
          if (localProfile.username) {
            setUsername(formatUsername(localProfile.username));
          }
          if (localProfile.bio) setBio(localProfile.bio);
          if (localProfile.avatarUrl) setAvatarUrl(localProfile.avatarUrl);
        }
      } finally {
        if (!cancelled) setOwnProfileLoading(false);
      }
    }

    void loadOwnProfile();

    return () => {
      cancelled = true;
    };
  }, []);

  const isOwnProfile =
    (!requestedUsername && !requestedProfileId) ||
    (!!currentUserId && currentUserId === requestedProfileId) ||
    (!!username && normalizeUsername(username) === requestedUsername);

  useEffect(() => {
    if (!currentUserId || !isOwnProfile) return;
    let cancelled = false;

    async function loadVerificationRequest() {
      try {
        const { data, error } = await createClient()
          .from("verification_requests")
          .select("id, account_type, legal_name, evidence_link, evidence_path, notes, status, appeal_message, created_at")
          .eq("user_id", currentUserId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        if (!cancelled) setVerificationRequest(data as VerificationRequest | null);
      } catch (error) {
        if (!cancelled) console.error("Unable to load verification status:", error);
      }
    }

    void loadVerificationRequest();
    return () => { cancelled = true; };
  }, [currentUserId, isOwnProfile]);

  useEffect(() => {
    if (!currentUserId || !isOwnProfile) return;

    let cancelled = false;
    async function loadProfileCollections() {
      try {
        const supabase = createClient();
        const [savedResult, likedResult] = await Promise.all([
          supabase.from("saved_posts").select("post_id").eq("user_id", currentUserId),
          supabase.from("post_likes").select("post_id").eq("user_id", currentUserId),
        ]);
        if (savedResult.error) throw savedResult.error;
        if (likedResult.error) throw likedResult.error;
        if (cancelled) return;
        setSavedPostIds((savedResult.data ?? []).map((row) => Number(row.post_id)));
        setLikedPostIds((likedResult.data ?? []).map((row) => Number(row.post_id)));
      } catch (error) {
        console.error("Unable to load profile collections:", error);
      }
    }

    void loadProfileCollections();
    const refreshCollections = () => void loadProfileCollections();
    window.addEventListener("project-one-saved-posts-updated", refreshCollections);
    window.addEventListener("project-one-likes-updated", refreshCollections);
    return () => {
      cancelled = true;
      window.removeEventListener("project-one-saved-posts-updated", refreshCollections);
      window.removeEventListener("project-one-likes-updated", refreshCollections);
    };
  }, [currentUserId, isOwnProfile]);

  useEffect(() => {
    let cancelled = false;

    async function loadPublicProfile() {
      if (!requestedUsername && !requestedProfileId) {
        setPublicProfile(null);
        setPublicProfileNotFound(false);
        setPublicProfileLoading(false);
        return;
      }

      setPublicProfileLoading(true);
      setPublicProfileNotFound(false);

      try {
        const supabase = createClient();

        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (cancelled) return;

        if (
          user &&
          ((requestedProfileId && user.id === requestedProfileId) ||
            (username &&
              normalizeUsername(username) === requestedUsername))
        ) {
          setPublicProfile(null);
          setPublicProfileLoading(false);
          return;
        }

        const profileResult = requestedProfileId
          ? await supabase
              .from("profiles")
              .select("id, username, display_name, bio, avatar_url, is_verified")
              .eq("id", requestedProfileId)
              .maybeSingle()
          : await supabase
              .from("profiles")
              .select("id, username, display_name, bio, avatar_url, is_verified")
              .ilike(
                "username",
                escapeUsernamePattern(requestedUsername || "")
              )
              .maybeSingle();

        let profile = profileResult.data;
        let error = profileResult.error;

        if (!requestedProfileId && !profile && !error) {
          const escapedUsername = escapeUsernamePattern(
            requestedUsername || ""
          );
          const result = await supabase
            .from("profiles")
            .select("id, username, display_name, bio, avatar_url, is_verified")
            .ilike("username", `@${escapedUsername}`)
            .maybeSingle();

          profile = result.data;
          error = result.error;
        }

        if (cancelled) return;

        if (error || !profile) {
          setPublicProfile(null);
          setPublicProfileNotFound(true);
          return;
        }

        setPublicProfile({
          id: profile.id,
          name:
            profile.display_name ||
            formatNameFromUsername(profile.username || ""),
          username: formatUsername(profile.username || ""),
          bio: profile.bio || DEFAULT_BIO,
          avatarUrl: profile.avatar_url || null,
          isVerified: Boolean(profile.is_verified),
        });
      } catch (error) {
        if (!cancelled) {
          console.error("Unable to load public profile:", error);
          setPublicProfile(null);
          setPublicProfileNotFound(true);
        }
      } finally {
        if (!cancelled) setPublicProfileLoading(false);
      }
    }

    void loadPublicProfile();

    return () => {
      cancelled = true;
    };
  }, [requestedProfileId, requestedUsername, username]);

  const displayedProfile =
    (requestedUsername || requestedProfileId) && publicProfile
      ? publicProfile
      : null;
  const displayedName = displayedProfile?.name || name;
  const displayedIsVerified = displayedProfile ? Boolean(displayedProfile.isVerified) : isOwnProfile && isVerified;
  const displayedUsername = displayedProfile?.username || username;
  const displayedBio = displayedProfile?.bio || bio;
  const displayedAvatarUrl = displayedProfile
    ? displayedProfile.avatarUrl || null
    : isOwnProfile
      ? avatarUrl
      : null;

  const profilePosts = posts.filter((post) => {
    const postAuthor = normalizeUsername(
      String(
        (post as { username?: string }).username ||
          (post as { authorUsername?: string }).authorUsername ||
          ""
      )
    );

    const postAuthorId = String(
      (post as { user_id?: string }).user_id ||
        (post as { authorId?: string }).authorId ||
        ""
    );

    if (displayedProfile) {
      return (
        postAuthorId === displayedProfile.id ||
        (!!postAuthor &&
          postAuthor === normalizeUsername(displayedProfile.username))
      );
    }

    return (
      postAuthorId === currentUserId ||
      (!!postAuthor && postAuthor === normalizeUsername(username))
    );
  });

  const savedPosts = posts.filter((post) => savedPostIds.includes(post.id));
  const likedPosts = posts.filter((post) => likedPostIds.includes(post.id));
  const profileTabs = isOwnProfile
    ? ["Posts", "Stories", "Moments", "Saved", "Liked"]
    : ["Posts", "Stories", "Moments"];

  useEffect(() => {
    let cancelled = false;
    const targetId = displayedProfile?.id || currentUserId;
    if (!targetId) return;
    async function loadProfileMoments() {
      const supabase = createClient();
      const { data } = await supabase.from("moments")
        .select("id,memory_date,caption,moment_media(id,storage_path,media_type)")
        .eq("user_id", targetId).eq("visibility", "public").eq("profile_featured", true)
        .order("memory_date", { ascending: false }).limit(12);
      const rows = (data ?? []) as unknown as FeaturedMoment[];
      if (cancelled) return;
      setProfileMoments(rows);
      const signed = await Promise.all(rows.flatMap((row) => row.moment_media).map(async (media) => {
        const { data: result } = await supabase.storage.from("vybe-moments").createSignedUrl(media.storage_path, 3600);
        return [media.id, result?.signedUrl ?? ""] as const;
      }));
      if (!cancelled) setProfileMomentUrls(Object.fromEntries(signed));
    }
    void loadProfileMoments();
    return () => { cancelled = true; };
  }, [currentUserId, displayedProfile?.id]);

  useEffect(() => {
    let cancelled = false;

    async function loadFollowCounts() {
      const targetUserId = displayedProfile?.id || currentUserId;

      if (!targetUserId) {
        setFollowersCount(0);
        setFollowingCount(0);
        return;
      }

      try {
        const supabase = createClient();

        const [
          { count: followers, error: followersError },
          { count: following, error: followingError },
        ] = await Promise.all([
          supabase
            .from("follows")
            .select("*", { count: "exact", head: true })
            .eq("following_id", targetUserId),
          supabase
            .from("follows")
            .select("*", { count: "exact", head: true })
            .eq("follower_id", targetUserId),
        ]);

        if (cancelled) return;

        if (followersError) {
          console.error("Unable to load followers count:", followersError);
        }

        if (followingError) {
          console.error("Unable to load following count:", followingError);
        }

        setFollowersCount(followers || 0);
        setFollowingCount(following || 0);
      } catch (error) {
        if (!cancelled) {
          console.error("Unable to load follow counts:", error);
        }
      }
    }

    void loadFollowCounts();

    return () => {
      cancelled = true;
    };
  }, [currentUserId, displayedProfile?.id]);

  useEffect(() => {
    let cancelled = false;

    async function checkFollowing() {
      if (
        !currentUserId ||
        !displayedProfile?.id ||
        currentUserId === displayedProfile.id
      ) {
        setIsFollowing(false);
        return;
      }

      try {
        const supabase = createClient();

        const { data, error } = await supabase
          .from("follows")
          .select("follower_id")
          .eq("follower_id", currentUserId)
          .eq("following_id", displayedProfile.id)
          .maybeSingle();

        if (cancelled) return;

        if (error) {
          console.error("Unable to check follow status:", error);
          return;
        }

        setIsFollowing(!!data);
      } catch (error) {
        if (!cancelled) {
          console.error("Unable to check follow status:", error);
        }
      }
    }

    void checkFollowing();

    return () => {
      cancelled = true;
    };
  }, [currentUserId, displayedProfile?.id]);

  async function handleFollow() {
    if (!currentUserId || !displayedProfile?.id || followBusy) return;

    setFollowBusy(true);
    setFollowError("");

    try {
      const supabase = createClient();

      if (isFollowing) {
        const { error } = await supabase
          .from("follows")
          .delete()
          .eq("follower_id", currentUserId)
          .eq("following_id", displayedProfile.id);

        if (error) throw error;

        setIsFollowing(false);
        setFollowersCount((count) => Math.max(0, count - 1));
      } else {
        const { error } = await supabase.from("follows").insert({
          follower_id: currentUserId,
          following_id: displayedProfile.id,
        });

        if (error) throw error;

        setIsFollowing(true);
        setFollowersCount((count) => count + 1);

        const { error: notificationError } = await supabase
          .from("notifications")
          .insert({
            user_id: displayedProfile.id,
            actor_id: currentUserId,
            type: "follow",
            message: "started following you",
          });

        if (notificationError) {
          console.error(
            "Follow succeeded, but notification could not be created:",
            notificationError
          );
        }
      }
    } catch (error) {
      console.error("Unable to update follow status:", error);
      setFollowError("Unable to update follow status. Please try again.");
    } finally {
      setFollowBusy(false);
    }
  }

  useEffect(() => {
    let cancelled = false;

    async function loadHighlights() {
      const targetUserId = displayedProfile?.id || currentUserId;

      if (!targetUserId) {
        setProfileHighlights([]);
        return;
      }

      setLoadingHighlights(true);

      try {
        const supabase = createClient();

        const { data: activeStories, error: activeStoriesError } = await supabase
          .from("stories")
          .select("id, media_path, media_type, expires_at")
          .eq("user_id", targetUserId)
          .gt("expires_at", new Date().toISOString())
          .order("created_at", { ascending: true });

        if (activeStoriesError) {
          console.error("Unable to load active profile stories:", activeStoriesError);
        }

        const activeStoryItems = (activeStories ?? [])
          .filter((story: { media_path: string | null }) => !!story.media_path)
          .map((story: { id: string; media_path: string; media_type: string }) => {
            const { data } = supabase.storage
              .from("post-media")
              .getPublicUrl(story.media_path);
            return {
              id: story.id,
              url: data.publicUrl,
              isVideo: story.media_type === "video",
            };
          });
        const activeStoryCard: ProfileHighlight | null = activeStoryItems.length
          ? {
              id: -1,
              title: "Recent stories",
              cover: activeStoryItems[activeStoryItems.length - 1].url,
              items: activeStoryItems,
            }
          : null;

        const { data: highlights, error } = await supabase
          .from("story_highlights")
          .select("*")
          .eq("user_id", targetUserId)
          .order("created_at", { ascending: false });

        if (error) {
          if (
            !error.message.toLowerCase().includes("does not exist") &&
            !error.message.toLowerCase().includes("schema cache")
          ) {
            console.error("Unable to load story highlights:", error);
          }

          if (!cancelled) setProfileHighlights(activeStoryCard ? [activeStoryCard] : []);
          return;
        }

        if (!highlights?.length) {
          if (!cancelled) setProfileHighlights(activeStoryCard ? [activeStoryCard] : []);
          return;
        }

        const highlightIds = highlights.map(
          (highlight: { id: number }) => highlight.id
        );

        const { data: items, error: itemsError } = await supabase
          .from("story_highlight_items")
          .select("*")
          .in("highlight_id", highlightIds)
          .order("added_at", { ascending: true });

        if (itemsError) {
          console.error("Unable to load highlight items:", itemsError);
          if (!cancelled) setProfileHighlights(activeStoryCard ? [activeStoryCard] : []);
          return;
        }

        const groupedItems = new Map<number, HighlightItem[]>();

        for (const item of (items || []) as HighlightItem[]) {
          const existing = groupedItems.get(item.highlight_id) || [];
          existing.push(item);
          groupedItems.set(item.highlight_id, existing);
        }

        const mediaPaths = Array.from(
          new Set(
            (items || [])
              .map((item: HighlightItem) => item.media_path)
              .filter((path): path is string => !!path)
          )
        );

        const mediaUrls = new Map<string, string>();

        for (const path of mediaPaths) {
          const { data } = supabase.storage
            .from("post-media")
            .getPublicUrl(path);

          if (data?.publicUrl) mediaUrls.set(path, data.publicUrl);
        }

        const result: ProfileHighlight[] = highlights.map(
          (highlight: {
            id: number;
            title: string | null;
            cover: string | null;
          }) => {
            const highlightItems = groupedItems.get(highlight.id) || [];

            const mappedItems = highlightItems
              .map((item) => {
                const url = item.media_path
                  ? mediaUrls.get(item.media_path)
                  : undefined;

                if (!url) return null;

                return {
                  id: String(item.id),
                  url,
                  isVideo: item.media_type === "video",
                };
              })
              .filter(
                (
                  item
                ): item is {
                  id: string;
                  url: string;
                  isVideo: boolean;
                } => item !== null
              );

            return {
              id: highlight.id,
              title: highlight.title || "Highlights",
              cover: highlight.cover
                ? mediaUrls.get(highlight.cover) || highlight.cover
                : mappedItems[0]?.url || null,
              items: mappedItems,
            };
          }
        );

        if (!cancelled) {
          setProfileHighlights(
            [...(activeStoryCard ? [activeStoryCard] : []), ...result].filter((highlight) => highlight.items.length > 0)
          );
        }
      } catch (error) {
        if (!cancelled) {
          console.error("Unable to load story highlights:", error);
          setProfileHighlights([]);
        }
      } finally {
        if (!cancelled) setLoadingHighlights(false);
      }
    }

    void loadHighlights();

    return () => {
      cancelled = true;
    };
  }, [currentUserId, displayedProfile?.id]);

  const saveProfile = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();

      if (savingProfile) return;

      setSavingProfile(true);
      setProfileError("");
      setProfileMessage("");

      const cleanedName = draftName.trim();
      const cleanedUsername = normalizeUsername(draftUsername);
      const cleanedBio = draftBio.trim();

      if (!cleanedName) {
        setProfileError("Please enter your display name.");
        setSavingProfile(false);
        return;
      }

      if (!cleanedUsername) {
        setProfileError("Please enter a username.");
        setSavingProfile(false);
        return;
      }

      if (!/^[a-z0-9._-]+$/.test(cleanedUsername)) {
        setProfileError(
          "Usernames can contain lowercase letters, numbers, dots, underscores, and hyphens."
        );
        setSavingProfile(false);
        return;
      }

      try {
        const supabase = createClient();

        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (userError || !user) {
          setProfileError("Please log in again to update your profile.");
          return;
        }

        let nextAvatarUrl = avatarUrl;

        if (selectedAvatarFile) {
          try {
            nextAvatarUrl = await uploadAvatar(
              supabase,
              user.id,
              selectedAvatarFile
            );
          } catch (error) {
            console.error("Profile picture upload failed:", error);
            setProfileError(
              error instanceof Error
                ? `Profile picture upload failed: ${error.message}`
                : "Profile picture upload failed. Please try again."
            );
            return;
          }
        }

        const { error } = await supabase.from("profiles").upsert(
          {
            id: user.id,
            username: cleanedUsername,
            display_name: cleanedName,
            bio: cleanedBio,
            avatar_url: nextAvatarUrl,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" }
        );

        if (error) {
          if (error.code === "23505") {
            setProfileError(
              "That username is already taken. Please choose another."
            );
          } else if (error.code === "42501") {
            setProfileError(
              "You do not have permission to update this profile. Please check your profile table policies."
            );
          } else {
            console.error("Unable to save profile:", error);
            setProfileError("Unable to save your profile. Please try again.");
          }

          return;
        }

        const nextUsername = formatUsername(cleanedUsername);
        const normalizedBio = cleanedBio || DEFAULT_BIO;

        setName(cleanedName);
        setUsername(nextUsername);
        setBio(normalizedBio);
        setAvatarUrl(nextAvatarUrl);

        setDraftName(cleanedName);
        setDraftUsername(nextUsername);
        setDraftBio(cleanedBio);

        setSelectedAvatarFile(null);
        if (avatarInputRef.current) avatarInputRef.current.value = "";

        setEditing(false);
        setProfileMessage("Profile updated successfully.");

        try {
          localStorage.setItem(
            PROFILE_KEY,
            JSON.stringify({
              id: user.id,
              name: cleanedName,
              username: nextUsername,
              bio: normalizedBio,
              avatarUrl: nextAvatarUrl,
            })
          );
        } catch {
          // Supabase remains the primary source of truth.
        }

        router.refresh();
      } catch (error) {
        console.error("Unable to save profile:", error);
        setProfileError("Unable to save your profile. Please try again.");
      } finally {
        setSavingProfile(false);
      }
    },
    [
      avatarUrl,
      draftBio,
      draftName,
      draftUsername,
      router,
      savingProfile,
      selectedAvatarFile,
    ]
  );

  if (
    ownProfileLoading ||
    (publicProfileLoading && (requestedUsername || requestedProfileId))
  ) {
    return (
      <main className="mx-auto min-h-screen w-full max-w-2xl bg-white px-4 py-8 text-gray-900">
        <div className="animate-pulse space-y-4">
          <div className="h-6 w-32 rounded-lg bg-gray-100" />
          <div className="rounded-2xl border border-gray-100 p-4">
            <div className="flex items-center gap-3">
              <div className="h-16 w-16 rounded-full bg-gray-100" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-36 rounded bg-gray-100" />
                <div className="h-3 w-24 rounded bg-gray-100" />
              </div>
            </div>
            <div className="mt-4 h-3 w-full rounded bg-gray-100" />
            <div className="mt-2 h-3 w-2/3 rounded bg-gray-100" />
          </div>
        </div>
      </main>
    );
  }

  if (
    (requestedUsername || requestedProfileId) &&
    publicProfileNotFound &&
    !publicProfile
  ) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col items-center justify-center bg-white px-5 py-12 text-center text-gray-900">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-gray-100 text-gray-500">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            className="h-8 w-8"
            aria-hidden="true"
          >
            <circle cx="12" cy="8" r="3.5" />
            <path
              d="M5 20c.7-4 3-6 7-6s6.3 2 7 6"
              strokeLinecap="round"
            />
          </svg>
        </div>

        <h1 className="mt-4 text-xl font-semibold">Profile not found</h1>

        <p className="mt-2 max-w-sm text-sm leading-6 text-gray-500">
          This profile may have been removed or the username may be incorrect.
        </p>

        <Link
          href="/app"
          className="mt-5 inline-flex items-center justify-center rounded-xl border border-gray-200 bg-[#f3f3f1] px-5 py-2.5 text-sm font-semibold text-gray-800 transition hover:bg-[#eaeae7]"
        >
          Back to Feed
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-2xl bg-white px-3 pb-24 text-gray-900 sm:px-5">
      <header className="flex items-center justify-between border-b border-gray-100 py-1.5">
        <Link href="/app" className="text-base font-extrabold tracking-tight text-black">
          VYBE<span className="text-[#7d22ef]">.</span>
        </Link>

        <div className="flex items-center gap-2">
          {isOwnProfile && (
            <>
              <Link
                href="/app/settings"
                aria-label="Settings"
                title="Settings"
                className="flex h-12 w-12 items-center justify-center rounded-full text-gray-900 transition hover:bg-purple-50"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6" aria-hidden="true">
                  <circle cx="12" cy="12" r="3" />
                  <path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a7.8 7.8 0 0 1-1.7 1l-.3 1.8h-2.8l-.3-1.8a7.8 7.8 0 0 1-1.7-1l-1.7.7-1.4-2.4 1.4-1.1a7.4 7.4 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.7a7.8 7.8 0 0 1 1.7-1l.3-1.8h2.8l.3 1.8a7.8 7.8 0 0 1 1.7 1l1.7-.7 1.4 2.4-1.4 1.1a7.4 7.4 0 0 1 0 2Z" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Link>
              <details className="relative">
                <summary className="flex h-7 w-7 cursor-pointer list-none items-center justify-center rounded-full text-base text-gray-700 hover:bg-purple-50" aria-label="More profile actions">⋮</summary>
                <button type="button" onClick={handleLogout} disabled={loggingOut} className="absolute right-0 top-6 z-20 whitespace-nowrap rounded-xl border border-gray-100 bg-white px-3 py-1.5 text-xs font-medium shadow-lg disabled:opacity-60">
                  {loggingOut ? "Logging out..." : "Log out"}
                </button>
              </details>
            </>
          )}
        </div>
      </header>

      {logoutError && (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {logoutError}
        </p>
      )}

      {profileMessage && isOwnProfile && (
        <p
          role="status"
          className="mt-3 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700"
        >
          {profileMessage}
        </p>
      )}

      <section className="relative mt-2 bg-white px-2 pb-4 pt-1 sm:px-5">
        <div className="relative h-[88px] sm:h-[98px]">
          <div className="absolute left-0 top-0 h-[80px] w-[80px] rounded-full bg-white p-[4px] shadow-[0_0_0_3px_#7d22ef] sm:h-[92px] sm:w-[92px]">
            <Avatar src={displayedAvatarUrl} name={displayedName} className="h-full w-full rounded-full border-[3px] border-white bg-gray-200" />
            {isOwnProfile && (
              <button
                type="button"
                onClick={() => {
                  setDraftName(name);
                  setDraftUsername(username);
                  setDraftBio(bio);
                  setSelectedAvatarFile(null);
                  setProfileError("");
                  setProfileMessage("");
                  setEditing(true);
                }}
                aria-label="Change profile picture"
                title="Change profile picture"
                className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full bg-[#7600ef] text-white shadow-md ring-2 ring-white"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden="true">
                  <path d="M4 8.5h3l1.4-2h7.2l1.4 2h3v10H4z" strokeLinejoin="round" />
                  <circle cx="12" cy="13.5" r="3.2" />
                </svg>
              </button>
            )}
          </div>

          {isOwnProfile ? (
            <button
              type="button"
              onClick={() => {
                setDraftName(name);
                setDraftUsername(username);
                setDraftBio(bio);
                setSelectedAvatarFile(null);
                setProfileError("");
                setProfileMessage("");
                setEditing(true);
              }}
              className="absolute right-0 top-5 inline-flex items-center gap-1.5 rounded-full border border-[#ddddea] px-3 py-2 text-xs font-semibold text-gray-900 transition hover:border-[#7d22ef] hover:bg-purple-50 sm:px-5"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5" aria-hidden="true"><path d="m4 16.5-.8 4.3 4.3-.8L19.7 7.8a2.1 2.1 0 0 0-3-3L4 16.5Z" strokeLinejoin="round"/><path d="m14.9 6.6 3 3"/></svg>
              Edit Profile
            </button>
          ) : displayedProfile ? (
            <div className="absolute right-0 top-5 flex items-center gap-2">
              {currentUserId && currentUserId !== displayedProfile.id && (
                <button
                  type="button"
                  onClick={() => router.push(`/app/messages?user=${encodeURIComponent(displayedProfile.id)}`)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#ddddea] px-3 py-2 text-xs font-semibold text-gray-900 transition hover:border-[#7d22ef] hover:bg-purple-50 sm:px-4"
                  aria-label={`Message ${displayedName}`}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden="true">
                    <path d="M20 11.5a7.5 7.5 0 0 1-8 7.5 8.2 8.2 0 0 1-3.7-.9L4 20l1.2-3.4A7.2 7.2 0 0 1 4 12a7.5 7.5 0 0 1 8-7.5 7.5 7.5 0 0 1 8 7Z" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  Message
                </button>
              )}
              <button type="button" onClick={handleFollow} disabled={followBusy || !currentUserId} className="rounded-full border border-[#ddddea] px-3 py-2 text-xs font-semibold text-gray-900 transition hover:bg-purple-50 disabled:opacity-60 sm:px-4">
                {followBusy ? "Please wait..." : isFollowing ? "Following" : "Follow"}
              </button>
            </div>
          ) : null}
        </div>

        <h1 className="flex items-center gap-2 truncate text-2xl font-extrabold tracking-tight text-black sm:text-3xl">{displayedName}{displayedIsVerified && <span title="VYBE verified account" aria-label="Verified account" className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#7d22ef] text-white"><svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="m4.5 10 3.5 3.5 7-7" strokeLinecap="round" strokeLinejoin="round" /></svg></span>}</h1>
        <p className="mt-1 truncate text-base font-medium text-[#69758c] sm:text-lg">{displayedUsername}</p>

        {displayedBio && <p className="mt-1.5 max-w-2xl whitespace-pre-wrap text-sm leading-5 text-gray-900">{displayedBio}</p>}

        {followError && <p role="alert" className="mt-2 text-xs text-red-600">{followError}</p>}

        <div className="mt-2.5 grid grid-cols-3 divide-x divide-[#d9ddea]">
          <div className="px-2 text-center"><p className="text-lg font-bold leading-5 tabular-nums sm:text-xl">{profilePosts.length}</p><p className="mt-1 text-xs text-[#69758c] sm:text-sm">Posts</p></div>
          <button type="button" onClick={() => void openFollowList("followers")} aria-label={`Show ${followersCount} followers`} className="px-2 text-center transition hover:text-purple-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-600"><p className="text-lg font-bold leading-5 tabular-nums sm:text-xl">{followersCount}</p><p className="mt-1 text-xs text-[#69758c] sm:text-sm">Followers</p></button>
          <button type="button" onClick={() => void openFollowList("following")} aria-label={`Show ${followingCount} following`} className="px-2 text-center transition hover:text-purple-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-600"><p className="text-lg font-bold leading-5 tabular-nums sm:text-xl">{followingCount}</p><p className="mt-1 text-xs text-[#69758c] sm:text-sm">Following</p></button>
        </div>

        <div className="mt-4">
          <h2 className="mb-2 text-sm font-bold text-gray-900">Highlights</h2>
          {profileHighlights.length ? (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {profileHighlights.map((highlight) => (
                <button
                  key={highlight.id}
                  type="button"
                  onClick={() => { setOpenedProfileHighlight(highlight); setProfileHighlightIndex(0); }}
                  className="group relative h-16 w-16 shrink-0 overflow-hidden rounded-full border-2 border-[#7d22ef] bg-gradient-to-br from-purple-200 to-violet-700 p-1"
                  aria-label={`Open highlight: ${highlight.title}`}
                >
                  <span className="block h-full w-full overflow-hidden rounded-full bg-white">
                    {highlight.cover && (highlight.items[0]?.isVideo ? <video src={highlight.cover} muted playsInline className="h-full w-full object-cover" /> : <img src={highlight.cover} alt="" className="h-full w-full object-cover transition-transform group-hover:scale-105" />)}
                  </span>
                  <span className="absolute inset-x-0 bottom-0 line-clamp-1 bg-gradient-to-t from-black/75 to-transparent px-1 pb-1 pt-4 text-center text-[10px] font-semibold text-white">{highlight.title}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="py-3 text-sm text-gray-500">{loadingHighlights ? "Loading highlights…" : "No highlights yet."}</p>
          )}
        </div>
      </section>

      <section className="-mx-3 mt-2 border-y border-gray-100 bg-white sm:-mx-5">
        <div role="tablist" aria-label="Profile sections" className={`grid ${isOwnProfile ? "grid-cols-5" : "grid-cols-3"} border-b border-gray-100`}>
          {profileTabs.map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={tab === item}
              onClick={() => setTab(item)}
              className={`relative px-1 py-4 text-sm transition sm:text-base ${tab === item ? "font-semibold text-gray-950" : "font-medium text-[#69758c] hover:text-gray-900"}`}
            >
              {item}
              {tab === item && <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-full bg-[#7d22ef] sm:inset-x-5" />}
            </button>
          ))}
        </div>

        {tab === "Posts" && (
          profilePosts.length ? (
            <div className="grid grid-cols-3 gap-1.5 p-2 sm:gap-2 sm:p-3">
              {profilePosts.map((post) => <ProfilePostTile key={post.id} post={post} />)}
            </div>
          ) : (
            <div className="px-5 py-12 text-center">
              <h3 className="text-base font-semibold text-gray-900">No posts yet</h3>
              <p className="mt-1 text-sm text-gray-500">Posts will show here when shared.</p>
              {isOwnProfile && <Link href="/app/create" className="mt-4 inline-flex rounded-full bg-[#7d22ef] px-5 py-2.5 text-sm font-semibold text-white">Create your first post</Link>}
            </div>
          )
        )}

        {tab === "Stories" && (
          profileHighlights.length ? (
            <div className="grid grid-cols-3 gap-1.5 p-2 sm:gap-2 sm:p-3">
              {profileHighlights.map((highlight) => (
                <button key={highlight.id} type="button" onClick={() => { setOpenedProfileHighlight(highlight); setProfileHighlightIndex(0); }} className="group relative aspect-square overflow-hidden rounded-xl bg-gradient-to-br from-purple-200 to-violet-700">
                  {highlight.cover && (highlight.items[0]?.isVideo ? <video src={highlight.cover} muted playsInline className="h-full w-full object-cover" /> : <img src={highlight.cover} alt="" className="h-full w-full object-cover transition-transform group-hover:scale-105" />)}
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-2 pb-2 pt-7 text-left text-xs font-semibold text-white">{highlight.title}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="px-5 py-12 text-center">
              <h3 className="text-base font-semibold text-gray-900">No stories yet</h3>
              <p className="mt-1 text-sm text-gray-500">{loadingHighlights ? "Loading stories..." : "Saved story highlights will appear here."}</p>
            </div>
          )
        )}

        {tab === "Moments" && (
          profileMoments.length ? (
            <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3">
              {profileMoments.map((moment) => {
                const image = moment.moment_media.find((media) => media.media_type === "image");
                const video = moment.moment_media.find((media) => media.media_type === "video");
                const media = image || video;
                return <article key={moment.id} className="overflow-hidden rounded-xl bg-[#f6f3f8]">
                  {media && profileMomentUrls[media.id] ? (media.media_type === "video" ? <video src={profileMomentUrls[media.id]} controls preload="metadata" className="aspect-square w-full object-cover" /> : <img src={profileMomentUrls[media.id]} alt="Featured public moment" loading="lazy" className="aspect-square w-full object-cover" />) : <div className="flex aspect-square items-center justify-center p-4 text-center text-sm text-[#5d5267]">{moment.caption || "A VYBE moment"}</div>}
                  <p className="line-clamp-2 px-3 py-2 text-xs text-gray-700">{moment.caption || new Date(`${moment.memory_date}T12:00:00`).toLocaleDateString()}</p>
                </article>;
              })}
            </div>
          ) : (
            <div className="px-5 py-12 text-center"><h3 className="text-base font-semibold text-gray-900">No featured moments</h3><p className="mt-1 text-sm text-gray-500">Only moments you mark public and choose to feature can appear here.</p>{isOwnProfile && <Link href="/app/moments" className="mt-4 inline-flex rounded-full bg-[#f3efff] px-5 py-2.5 text-sm font-semibold text-[#7415dd]">Open VYBE MOMENTS</Link>}</div>
          )
        )}

        {tab === "Saved" && (
          savedPosts.length ? (
            <div className="grid grid-cols-3 gap-1.5 p-2 sm:gap-2 sm:p-3">
              {savedPosts.map((post) => <ProfilePostTile key={post.id} post={post} />)}
            </div>
          ) : (
            <div className="px-5 py-12 text-center">
              <h3 className="text-base font-semibold text-gray-900">No saved posts yet</h3>
              <p className="mt-1 text-sm text-gray-500">Posts you save from the feed will appear here.</p>
              <Link href="/app/saved" className="mt-4 inline-flex rounded-full bg-[#f3efff] px-5 py-2.5 text-sm font-semibold text-[#7415dd]">Open saved collection</Link>
            </div>
          )
        )}

        {tab === "Liked" && (
          likedPosts.length ? (
            <div className="grid grid-cols-3 gap-1.5 p-2 sm:gap-2 sm:p-3">
              {likedPosts.map((post) => <ProfilePostTile key={post.id} post={post} />)}
            </div>
          ) : (
            <div className="px-5 py-12 text-center">
              <h3 className="text-base font-semibold text-gray-900">No liked posts yet</h3>
              <p className="mt-1 text-sm text-gray-500">Posts you like from the feed will appear here.</p>
            </div>
          )
        )}
      </section>

      {isOwnProfile && editing && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center bg-white sm:bg-black/35 sm:p-4">
          <section className="flex h-full w-full max-w-2xl flex-col bg-white sm:max-h-[94dvh] sm:rounded-3xl sm:shadow-2xl">
            <header className="flex shrink-0 items-center gap-3 px-4 pb-3 pt-5 sm:px-6">
              <button type="button" onClick={() => { setEditing(false); setSelectedAvatarFile(null); setProfileError(""); if (avatarInputRef.current) avatarInputRef.current.value = ""; }} disabled={savingProfile} aria-label="Back" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#e5e7ef] text-[#111a2e] hover:bg-gray-50 disabled:opacity-50">
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M19 12H5m7 7-7-7 7-7" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
              <div className="min-w-0 flex-1"><h2 className="text-2xl font-extrabold tracking-tight text-[#111a2e]">Edit Profile</h2><p className="text-sm text-[#69758c]">Update your profile details</p></div>
              <button type="button" onClick={() => { setEditing(false); setSelectedAvatarFile(null); setProfileError(""); if (avatarInputRef.current) avatarInputRef.current.value = ""; }} disabled={savingProfile} aria-label="Close edit profile" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#e5e7ef] text-[#111a2e] hover:bg-gray-50 disabled:opacity-50">
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" strokeLinecap="round" /></svg>
              </button>
            </header>

            <form onSubmit={saveProfile} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-6 pt-3 sm:px-6">
                {profileError && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">{profileError}</p>}

                <div className="flex flex-col items-center pb-1 pt-2">
                  <div className="relative rounded-full bg-[#f5f5fb] p-3">
                    <Avatar src={avatarPreview || avatarUrl} name={draftName || name} className="h-48 w-48 rounded-full border-[5px] border-white shadow-[0_8px_28px_rgba(57,64,119,0.2)]" />
                    <button type="button" onClick={() => avatarInputRef.current?.click()} disabled={savingProfile} aria-label="Change profile photo" className="absolute bottom-3 right-2 flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#111a2e] shadow-lg ring-1 ring-gray-100 disabled:opacity-50">
                      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 8h3l1.5-2h7L17 8h3v11H4z" strokeLinejoin="round"/><circle cx="12" cy="13" r="3.2"/></svg>
                    </button>
                  </div>
                  <input ref={avatarInputRef} id="profile-avatar" type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={handleAvatarSelection} disabled={savingProfile} className="hidden" />
                  <button type="button" onClick={() => avatarInputRef.current?.click()} disabled={savingProfile} className="mt-4 inline-flex items-center gap-2 rounded-full border border-[#e5e7ef] bg-[#f7f8fb] px-6 py-3 text-base font-bold text-[#111a2e] transition hover:bg-[#eff1f7] disabled:opacity-50">
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 8h3l1.5-2h7L17 8h3v11H4z" strokeLinejoin="round"/><circle cx="12" cy="13" r="3.2"/></svg>Change Photo
                  </button>
                  {selectedAvatarFile && <button type="button" onClick={() => { setSelectedAvatarFile(null); if (avatarInputRef.current) avatarInputRef.current.value = ""; }} disabled={savingProfile} className="mt-1 text-xs font-semibold text-gray-500 underline">Remove selected image</button>}
                </div>

                <label htmlFor="profile-name" className="flex items-center gap-4 rounded-3xl border border-[#e1e5ef] p-3.5">
                  <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[#f1f2f7] text-[#111a2e]"><svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20c.6-3.7 3.3-5.5 7.5-5.5s6.9 1.8 7.5 5.5" strokeLinecap="round"/></svg></span>
                  <span className="min-w-0 flex-1"><span className="block text-sm text-[#69758c]">Display Name</span><input id="profile-name" type="text" value={draftName} onChange={(event) => setDraftName(event.target.value)} maxLength={60} required disabled={savingProfile} className="w-full bg-transparent text-lg font-semibold text-[#111a2e] outline-none disabled:opacity-60" placeholder="Your name" /></span>
                </label>

                <label htmlFor="profile-username" className="flex items-center gap-4 rounded-3xl border border-[#e1e5ef] p-3.5">
                  <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[#f1f2f7] text-3xl font-bold text-[#111a2e]">@</span>
                  <span className="min-w-0 flex-1"><span className="block text-sm text-[#69758c]">Username</span><input id="profile-username" type="text" value={draftUsername} onChange={(event) => setDraftUsername(event.target.value)} maxLength={30} required disabled={savingProfile} className="w-full bg-transparent text-lg font-semibold text-[#111a2e] outline-none disabled:opacity-60" placeholder="@username" /></span>
                </label>
                <p className="-mt-3 pl-20 text-xs text-gray-400">Use letters, numbers, dots, underscores, or hyphens.</p>

                <div>
                  <div className="mb-2 flex items-center justify-between gap-3 px-1">
                    <label htmlFor="profile-bio" className="flex items-center gap-3 text-sm font-semibold text-[#111a2e]"><span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#f1f2f7]"><svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m4 16.5-.8 4.3 4.3-.8L19.7 7.8a2.1 2.1 0 0 0-3-3L4 16.5Z" strokeLinejoin="round"/><path d="m14.9 6.6 3 3"/></svg></span>Bio</label>
                    <span className="text-sm text-[#69758c]">{draftBio.length}/200</span>
                  </div>
                  <textarea id="profile-bio" value={draftBio} onChange={(event) => setDraftBio(event.target.value)} maxLength={200} rows={4} disabled={savingProfile} className="min-h-32 w-full resize-y rounded-3xl border border-[#e1e5ef] bg-white px-5 py-4 text-base leading-7 text-[#111a2e] outline-none focus:border-[#9b83db] disabled:bg-gray-50" placeholder="Tell people a little about yourself." />
                  <p className="mt-2 px-1 text-sm text-[#69758c]">Tell people a little about yourself.</p>
                </div>

                <div className="border-t border-[#e5e7ef] pt-5">
                  <h3 className="mb-3 flex items-center gap-3 text-base font-bold text-[#111a2e]"><svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 3 20 6v5c0 5-3.3 8.2-8 10-4.7-1.8-8-5-8-10V6l8-3Z" strokeLinejoin="round"/><path d="m8.5 12 2.2 2.2 4.8-5" strokeLinecap="round" strokeLinejoin="round"/></svg>Account Info</h3>
                  <div className="flex items-center gap-3 rounded-2xl bg-[#f4f5f8] px-4 py-3 text-sm text-[#69758c]"><svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="4" y="6" width="16" height="15" rx="2"/><path d="M8 3v6m8-6v6M4 11h16" strokeLinecap="round"/></svg><span>Member since</span><span className="ml-auto font-medium text-[#111a2e]">{memberSince || "—"}</span></div>
                  <div className="mt-4 rounded-2xl border border-[#e5e7ef] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div><p className="text-sm font-bold text-[#111a2e]">Verification</p><p className="mt-1 text-xs leading-5 text-[#69758c]">Confirm that this account represents you or your organization.</p></div>
                      {verificationRequest && <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${verificationRequest.status === "approved" ? "bg-green-50 text-green-700" : verificationRequest.status === "declined" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>{verificationRequest.status === "approved" ? "Verified" : verificationRequest.status === "declined" ? "Declined" : verificationRequest.status === "appeal_pending" ? "Appeal pending" : "In review"}</span>}
                    </div>
                    {verificationRequest?.status === "declined" ? (
                      <div className="mt-3 space-y-2">
                        <p className="text-xs text-gray-600">You can appeal the decision with more context.</p>
                        <textarea value={verificationAppealText} onChange={(event) => setVerificationAppealText(event.target.value.slice(0, 1000))} rows={3} maxLength={1000} className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-purple-400" placeholder="Explain why you think the decision should be reviewed…" />
                        <button type="button" onClick={() => void appealVerificationRequest()} disabled={verificationBusy || verificationAppealText.trim().length < 10} className="rounded-xl bg-[#111a2e] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{verificationBusy ? "Submitting…" : "Submit appeal"}</button>
                      </div>
                    ) : !verificationRequest && (
                      <button type="button" onClick={startVerificationRequest} className="mt-3 rounded-xl bg-[#111a2e] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#202c48]">Request verification</button>
                    )}
                    {verificationRequest?.status === "pending" && <p className="mt-3 text-xs text-[#69758c]">Your request is waiting for review.</p>}
                    {verificationRequest?.status === "appeal_pending" && <p className="mt-3 text-xs text-[#69758c]">Your appeal is waiting for review.</p>}
                    {verificationRequest?.status === "approved" && <p className="mt-3 text-xs text-[#69758c]">The verified badge is visible on your profile.</p>}
                    {verificationMessage && <p role="status" className="mt-3 text-xs font-medium text-green-700">{verificationMessage}</p>}
                    {verificationError && !verificationDialogOpen && <p role="alert" className="mt-3 text-xs text-red-600">{verificationError}</p>}
                  </div>
                </div>
              </div>

              <div className="shrink-0 border-t border-gray-100 bg-white p-4 sm:px-6">
                <button type="submit" disabled={savingProfile} className="w-full rounded-2xl bg-[#111a2e] px-4 py-3.5 text-sm font-bold text-white transition hover:bg-[#202c48] disabled:cursor-not-allowed disabled:opacity-60">{savingProfile ? "Saving..." : "Save changes"}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {verificationDialogOpen && (
        <div className="fixed inset-0 z-[180] flex items-center justify-center bg-black/60 p-4" onClick={() => { if (!verificationBusy) setVerificationDialogOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="verification-title" className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-7" onClick={(event) => event.stopPropagation()}>
            <div className="mb-5 flex items-start justify-between gap-4">
              <div><h2 id="verification-title" className="text-xl font-bold text-[#111a2e]">Request verification</h2><p className="mt-1 text-sm text-[#69758c]">Show that this account belongs to you or your organization.</p></div>
              <button type="button" onClick={() => setVerificationDialogOpen(false)} disabled={verificationBusy} aria-label="Close verification request" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xl text-gray-500 hover:bg-gray-100 disabled:opacity-50">×</button>
            </div>
            <form onSubmit={submitVerificationRequest} className="space-y-4">
              {verificationError && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">{verificationError}</p>}
              <label className="block text-sm font-semibold text-gray-800">Account type
                <select value={verificationAccountType} onChange={(event) => setVerificationAccountType(event.target.value as VerificationAccountType)} className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-3 py-3 text-sm font-normal outline-none focus:border-purple-400">
                  <option value="person_creator">Person or creator</option><option value="professional">Professional</option><option value="athlete">Athlete</option><option value="organization">Organization</option>
                </select>
              </label>
              <label className="block text-sm font-semibold text-gray-800">Full name or legal organization name
                <input value={verificationLegalName} onChange={(event) => setVerificationLegalName(event.target.value)} required maxLength={120} className="mt-1.5 w-full rounded-xl border border-gray-200 px-3 py-3 text-sm font-normal outline-none focus:border-purple-400" placeholder="Name shown on official records" />
              </label>
              <label className="block text-sm font-semibold text-gray-800">Public evidence link <span className="font-normal text-gray-500">(optional if you upload a document)</span>
                <input type="url" value={verificationEvidenceLink} onChange={(event) => setVerificationEvidenceLink(event.target.value)} maxLength={1000} className="mt-1.5 w-full rounded-xl border border-gray-200 px-3 py-3 text-sm font-normal outline-none focus:border-purple-400" placeholder={verificationAccountType === "athlete" ? "Official team or league roster URL" : verificationAccountType === "professional" ? "Work profile or company URL" : verificationAccountType === "organization" ? "Official organization website" : "Public profile, portfolio, or press URL"} />
              </label>
              <label className="block text-sm font-semibold text-gray-800">Supporting document <span className="font-normal text-gray-500">(optional if you add a link)</span>
                <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf" onChange={(event) => setVerificationEvidenceFile(event.target.files?.[0] || null)} className="mt-1.5 block w-full rounded-xl border border-gray-200 p-2.5 text-sm font-normal file:mr-3 file:rounded-lg file:border-0 file:bg-[#f1f2f7] file:px-3 file:py-2 file:text-xs file:font-semibold" />
                {verificationEvidenceFile && <span className="mt-1 block truncate text-xs font-normal text-gray-500">Selected: {verificationEvidenceFile.name}</span>}
              </label>
              <label className="block text-sm font-semibold text-gray-800">Anything else reviewers should know <span className="font-normal text-gray-500">(optional)</span>
                <textarea value={verificationNotes} onChange={(event) => setVerificationNotes(event.target.value.slice(0, 1000))} maxLength={1000} rows={3} className="mt-1.5 w-full rounded-xl border border-gray-200 px-3 py-3 text-sm font-normal outline-none focus:border-purple-400" placeholder="Add context to help us verify this account." />
              </label>
              <p className="rounded-xl bg-[#f4f5f8] px-3 py-2.5 text-xs leading-5 text-[#69758c]">Evidence uploads are stored privately and reviewed by VYBE. A badge confirms account identity or affiliation; it is not an endorsement.</p>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setVerificationDialogOpen(false)} disabled={verificationBusy} className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 disabled:opacity-50">Cancel</button>
                <button type="submit" disabled={verificationBusy} className="rounded-xl bg-[#111a2e] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{verificationBusy ? "Submitting…" : "Submit request"}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {followListType && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/55 p-4" onClick={() => setFollowListType(null)}>
          <section role="dialog" aria-modal="true" aria-labelledby="follow-list-title" className="flex max-h-[80dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <header className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
              <h2 id="follow-list-title" className="text-lg font-bold text-gray-950">{followListType === "followers" ? "Followers" : "Following"}</h2>
              <button type="button" onClick={() => setFollowListType(null)} aria-label="Close list" className="flex h-9 w-9 items-center justify-center rounded-full text-xl text-gray-500 hover:bg-gray-100">×</button>
            </header>
            <div className="min-h-0 overflow-y-auto p-2">
              {followListLoading ? <p className="p-6 text-center text-sm text-gray-500">Loading…</p>
                : followListError ? <p role="alert" className="p-6 text-center text-sm text-red-600">{followListError}</p>
                  : followListUsers.length === 0 ? <p className="p-6 text-center text-sm text-gray-500">{followListType === "followers" ? "No followers yet." : "Not following anyone yet."}</p>
                    : followListUsers.map((person) => <button key={person.id} type="button" onClick={() => { setFollowListType(null); router.push(`/app/profile?id=${encodeURIComponent(person.id)}`); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-gray-50">
                      <Avatar src={person.avatarUrl} name={person.name} className="h-11 w-11 shrink-0 rounded-full" />
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-gray-950">{person.name}</span><span className="block truncate text-xs text-gray-500">{formatUsername(person.username)}</span></span>
                    </button>)}
            </div>
          </section>
        </div>
      )}

      {openedProfileHighlight && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black p-3 sm:p-6">
          <div className="relative flex h-full max-h-[850px] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-black">
            <div className="absolute left-0 right-0 top-0 z-10 flex gap-1 px-3 pt-3">
              {openedProfileHighlight.items.map((item, index) => (
                <div
                  key={item.id}
                  className="h-1 flex-1 overflow-hidden rounded-full bg-white/30"
                >
                  <div
                    className={`h-full rounded-full ${
                      index <= profileHighlightIndex
                        ? "bg-white"
                        : "bg-transparent"
                    }`}
                  />
                </div>
              ))}
            </div>

            <div className="absolute left-0 right-0 top-5 z-10 flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">
                  {openedProfileHighlight.title}
                </p>
                <p className="text-xs text-white/70">
                  {profileHighlightIndex + 1} of{" "}
                  {openedProfileHighlight.items.length}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpenedProfileHighlight(null)}
                aria-label="Back to profile"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/40 text-white transition hover:bg-black/60"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  className="h-5 w-5"
                  aria-hidden="true"
                >
                  <path d="M19 12H5m7 7-7-7 7-7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>

            {openedProfileHighlight.items[profileHighlightIndex] && (
              <div className="flex min-h-0 flex-1 items-center justify-center">
                {openedProfileHighlight.items[profileHighlightIndex].isVideo ? (
                  <video
                    key={openedProfileHighlight.items[profileHighlightIndex].id}
                    src={openedProfileHighlight.items[profileHighlightIndex].url}
                    controls
                    autoPlay
                    playsInline
                    className="max-h-full w-full object-contain"
                  />
                ) : (
                  <img
                    key={openedProfileHighlight.items[profileHighlightIndex].id}
                    src={openedProfileHighlight.items[profileHighlightIndex].url}
                    alt={openedProfileHighlight.title}
                    className="max-h-full w-full object-contain"
                  />
                )}
              </div>
            )}

            <div className="absolute inset-x-0 top-1/2 z-10 flex -translate-y-1/2 justify-between px-2">
              <button
                type="button"
                aria-label="Previous highlight item"
                disabled={profileHighlightIndex <= 0}
                onClick={() =>
                  setProfileHighlightIndex((index) => Math.max(0, index - 1))
                }
                className="flex h-10 w-10 items-center justify-center rounded-full bg-black/40 text-white transition hover:bg-black/60 disabled:opacity-20"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="h-5 w-5"
                  aria-hidden="true"
                >
                  <path
                    d="m15 18-6-6 6-6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>

              <button
                type="button"
                aria-label="Next highlight item"
                disabled={
                  profileHighlightIndex >=
                  openedProfileHighlight.items.length - 1
                }
                onClick={() =>
                  setProfileHighlightIndex((index) =>
                    Math.min(
                      openedProfileHighlight.items.length - 1,
                      index + 1
                    )
                  )
                }
                className="flex h-10 w-10 items-center justify-center rounded-full bg-black/40 text-white transition hover:bg-black/60 disabled:opacity-20"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="h-5 w-5"
                  aria-hidden="true"
                >
                  <path
                    d="m9 18 6-6-6-6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={null}>
      <ProfilePageContent />
    </Suspense>
  );
}
