"use client";
/* eslint-disable @next/next/no-img-element -- private signed Supabase URLs use a project-specific host. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "../../../../utils/supabase/client";

type Media = { id: string; storage_path: string; media_type: "image" | "video" | "audio"; mime_type: string; position: number };
type Moment = { id: string; user_id: string; memory_date: string; timezone: string; caption: string; location: string | null; mood: string | null; tags: string[]; category: string; visibility: "private" | "followers" | "public"; profile_featured: boolean; created_at: string; moment_media: Media[] };
type Collection = { id: string; owner_id: string; title: string; description: string; privacy: "private" | "invited"; created_at: string };
type MomentComment = { id: string; user_id: string; body: string; created_at: string };
type Section = "timeline" | "today" | "day" | "friends" | "collections" | "rewind" | "favourites" | "mood";
const moods = ["Happy", "Excited", "Grateful", "Peaceful", "Motivated", "Tired", "Sad", "Confused", "Anxious", "Reflective"];
const moodEmoji: Record<string, string> = { Happy: "😊", Excited: "🤩", Grateful: "🙏", Peaceful: "😌", Motivated: "💪", Tired: "😴", Sad: "😔", Confused: "😵‍💫", Anxious: "😟", Reflective: "💭" };
const dateToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const displayDate = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
const typeFor = (file: File): Media["media_type"] => file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "image";

export default function MomentsPage() {
  const supabase = useMemo(() => createClient(), []);
  const [userId, setUserId] = useState("");
  const [section, setSection] = useState<Section>("timeline");
  const [moments, setMoments] = useState<Moment[]>([]);
  const [friends, setFriends] = useState<{ id: string; name: string; username: string }[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [favourites, setFavourites] = useState<Set<string>>(new Set());
  const [favouriteGroups, setFavouriteGroups] = useState<string[]>(["Favourites"]);
  const [favouriteGroupByMoment, setFavouriteGroupByMoment] = useState<Record<string, string>>({});
  const [favouriteCollectionFilter, setFavouriteCollectionFilter] = useState("all");
  const [newFavouriteCollection, setNewFavouriteCollection] = useState("Favourites");
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(true);
  const [filter, setFilter] = useState("all");
  const [yearFilter, setYearFilter] = useState("all");
  const [notice, setNotice] = useState("");
  const [composer, setComposer] = useState(false);
  const [editing, setEditing] = useState<Moment | null>(null);
  const [caption, setCaption] = useState("");
  const [momentDate, setMomentDate] = useState(dateToday());
  const [location, setLocation] = useState("");
  const [mood, setMood] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [category, setCategory] = useState("life");
  const [visibility, setVisibility] = useState<Moment["visibility"]>("private");
  const [featured, setFeatured] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [filePreviews, setFilePreviews] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [dailyMood, setDailyMood] = useState("");
  const [moodNote, setMoodNote] = useState("");
  const [moodRows, setMoodRows] = useState<{ mood_date: string; mood: string; note: string; visibility: "private" | "followers" }[]>([]);
  const [sharedMoods, setSharedMoods] = useState<{ mood_date: string; mood: string; note: string; user_id: string }[]>([]);
  const [moodVisibility, setMoodVisibility] = useState<"private" | "followers">("private");
  const [collectionTitle, setCollectionTitle] = useState("");
  const [inviteCollection, setInviteCollection] = useState("");
  const [inviteUser, setInviteUser] = useState("");
  const [addMomentCollection, setAddMomentCollection] = useState("");
  const [selectedMoment, setSelectedMoment] = useState<Moment | null>(null);
  const [recap, setRecap] = useState<Moment[] | null>(null);
  const [selectedCollection, setSelectedCollection] = useState<Collection | null>(null);
  const [collectionMoments, setCollectionMoments] = useState<Moment[]>([]);
  const [expandedComments, setExpandedComments] = useState("");
  const [commentDraft, setCommentDraft] = useState("");
  const [commentRows, setCommentRows] = useState<Record<string, MomentComment[]>>({});
  const fileInput = useRef<HTMLInputElement>(null);
  const pageOffset = useRef(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioParts = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);

  const load = useCallback(async (append = false) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setNotice("Sign in to save and revisit your moments."); setLoading(false); return; }
    setUserId(user.id);
    if (!append) setLoading(true);
    const start = append ? pageOffset.current : 0;
    if (!append) pageOffset.current = 0;
    const { data: followRows } = await supabase.from("follows").select("following_id").eq("follower_id", user.id);
    const followIds = (followRows ?? []).map((row) => row.following_id);
    let query = supabase.from("moments").select("*,moment_media(id,storage_path,media_type,mime_type,position)").order("memory_date", { ascending: false }).order("created_at", { ascending: false }).range(start, start + 19);
    if (section === "friends") query = query.in("user_id", followIds).in("visibility", ["followers", "public"]);
    if (section === "day") {
      const [year, month, day] = dateToday().split("-").map(Number);
      const { data: previousMoments, error: dayError } = await supabase.rpc("vybe_moments_on_this_day", { p_month: month, p_day: day, p_before: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`, p_limit: 20, p_offset: start });
      if (dayError) setNotice(dayError.message);
      const ids = (previousMoments ?? []).map((row: { id: string }) => row.id);
      if (!ids.length) { setMoments([]); setMore(false); setLoading(false); return; }
      query = query.in("id", ids);
    }
    if (section === "favourites") {
      const { data: favouriteRows } = await supabase.from("moment_favourites").select("moment_id,collection_name").eq("user_id", user.id).order("created_at", { ascending: false });
      const allFavouriteRows = favouriteRows ?? [];
      const ids = allFavouriteRows.filter((row) => favouriteCollectionFilter === "all" || row.collection_name === favouriteCollectionFilter).map((row) => row.moment_id);
      setFavourites(new Set(allFavouriteRows.map((row) => row.moment_id)));
      setFavouriteGroupByMoment(Object.fromEntries(allFavouriteRows.map((row) => [row.moment_id, row.collection_name])));
      setFavouriteGroups([...new Set(allFavouriteRows.map((row) => row.collection_name))]);
      if (!ids.length) { setMoments([]); setMore(false); setLoading(false); return; }
      query = query.in("id", ids);
    }
    const [{ data, error }, { data: favs }, { data: collectionRows }] = await Promise.all([
      query,
      supabase.from("moment_favourites").select("moment_id,collection_name").eq("user_id", user.id),
      supabase.from("memory_collections").select("id,owner_id,title,description,privacy,created_at").order("updated_at", { ascending: false }),
    ]);
    if (error) setNotice(`Couldn’t load moments: ${error.message}`);
    const rows = (data ?? []) as unknown as Moment[];
    pageOffset.current = start + rows.length;
    const friendIds = [...new Set([...followIds, ...rows.filter((row) => row.user_id !== user.id).map((row) => row.user_id)])];
    const { data: friendProfiles } = friendIds.length ? await supabase.from("profiles").select("id,username,display_name").in("id", friendIds) : { data: [] };
    setFriends((friendProfiles ?? []).map((profile) => ({ id: profile.id, username: profile.username ?? "", name: profile.display_name || profile.username || "VYBE friend" })));
    const accessible = rows;
    setMoments((current) => append ? [...current, ...accessible] : accessible);
    setMore(rows.length === 20);
    setFavourites(new Set((favs ?? []).map((row) => row.moment_id)));
    setFavouriteGroupByMoment(Object.fromEntries((favs ?? []).map((row) => [row.moment_id, row.collection_name])));
    setFavouriteGroups([...new Set((favs ?? []).map((row) => row.collection_name))]);
    setCollections((collectionRows ?? []) as Collection[]);
    if (section === "friends") {
      const { data: moodFeed } = await supabase.from("daily_moods").select("mood_date,mood,note,user_id").eq("visibility", "followers").order("mood_date", { ascending: false }).limit(30);
      setSharedMoods((moodFeed ?? []) as { mood_date: string; mood: string; note: string; user_id: string }[]);
    } else setSharedMoods([]);
    const media = rows.flatMap((row) => row.moment_media ?? []);
    if (media.length) {
      const urls = await Promise.all(media.map(async (item) => {
        const { data: signed } = await supabase.storage.from("vybe-moments").createSignedUrl(item.storage_path, 3600);
        return [item.storage_path, signed?.signedUrl ?? ""] as const;
      }));
      setSignedUrls((current) => ({ ...current, ...Object.fromEntries(urls) }));
    }
    const { data: moodsData } = await supabase.from("daily_moods").select("mood_date,mood,note,visibility").eq("user_id", user.id).order("mood_date", { ascending: false }).limit(90);
    setMoodRows((moodsData ?? []) as { mood_date: string; mood: string; note: string; visibility: "private" | "followers" }[]);
    const todayMood = (moodsData ?? []).find((row) => row.mood_date === dateToday());
    setDailyMood(todayMood?.mood ?? ""); setMoodNote(todayMood?.note ?? ""); setMoodVisibility(todayMood?.visibility ?? "private");
    setLoading(false);
  }, [section, favouriteCollectionFilter, supabase]);

  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);

  const onThisDay = useMemo(() => {
    const today = dateToday();
    const monthDay = today.slice(5);
    return moments.filter((item) => item.user_id === userId && item.memory_date.slice(5) === monthDay && item.memory_date < today);
  }, [moments, userId]);

  const years = useMemo(() => [...new Set(moments.map((item) => item.memory_date.slice(0, 4)))], [moments]);
  const visibleMoments = useMemo(() => moments.filter((item) => {
    if (yearFilter !== "all" && !item.memory_date.startsWith(yearFilter)) return false;
    if (filter === "favourites" && !favourites.has(item.id)) return false;
    if (section === "favourites" && favouriteCollectionFilter !== "all" && favouriteGroupByMoment[item.id] !== favouriteCollectionFilter) return false;
    if (["image", "video", "audio", "text"].includes(filter)) return filter === "text" ? !item.moment_media?.length : item.moment_media?.some((media) => media.media_type === filter);
    if (filter.startsWith("mood:")) return item.mood?.toLowerCase() === filter.slice(5);
    return true;
  }), [filter, favourites, favouriteCollectionFilter, favouriteGroupByMoment, moments, section, yearFilter]);

  function chooseFiles(selected: File[]) { filePreviews.forEach((url) => { if (url) URL.revokeObjectURL(url); }); setFiles(selected); setFilePreviews(selected.map((file) => URL.createObjectURL(file))); }
  function clearComposer() { filePreviews.forEach((url) => { if (url) URL.revokeObjectURL(url); }); setFilePreviews([]); setComposer(false); setEditing(null); setCaption(""); setLocation(""); setMood(""); setTagsInput(""); setCategory("life"); setVisibility("private"); setFeatured(false); setFiles([]); if (fileInput.current) fileInput.current.value = ""; }
  function editMoment(item: Moment) { setEditing(item); setCaption(item.caption); setMomentDate(item.memory_date); setLocation(item.location ?? ""); setMood(item.mood ?? ""); setTagsInput((item.tags ?? []).join(", ")); setCategory(item.category); setVisibility(item.visibility); setFeatured(item.profile_featured); setComposer(true); }

  async function saveMoment(event: React.FormEvent) {
    event.preventDefault(); if (!userId || uploading) return;
    if (files.some((file) => file.size > 120 * 1024 * 1024)) { setNotice("Each file must be 120 MB or smaller."); return; }
    setUploading(true); setUploadPercent(0); setNotice("");
    let momentId = editing?.id;
    const tags = [...new Set([...tagsInput.split(","), ...(caption.match(/#[\p{L}\p{N}_-]+/gu) ?? [])].map((tag) => tag.trim().replace(/^#/, "").toLowerCase()).filter(Boolean))].slice(0, 20);
    const payload = { user_id: userId, memory_date: momentDate, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", caption: caption.trim(), location: location.trim() || null, mood: mood || null, tags, category, visibility, profile_featured: featured && visibility === "public", updated_at: new Date().toISOString() };
    try {
      if (editing) {
        const { error } = await supabase.from("moments").update(payload).eq("id", editing.id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from("moments").insert(payload).select("id").single();
        if (error || !data) throw error ?? new Error("Moment could not be created.");
        momentId = data.id;
      }
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        const extension = file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "media";
        const path = `${userId}/${momentId}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabase.storage.from("vybe-moments").upload(path, file, { contentType: file.type, upsert: false });
        if (uploadError) throw uploadError;
        const mediaType = typeFor(file);
        const { error: mediaError } = await supabase.from("moment_media").insert({ moment_id: momentId, owner_id: userId, storage_path: path, media_type: mediaType, mime_type: file.type || "application/octet-stream", byte_size: file.size, position: index });
        if (mediaError) { await supabase.storage.from("vybe-moments").remove([path]); throw mediaError; }
        setUploadPercent(Math.round(((index + 1) / Math.max(files.length, 1)) * 100));
      }
      setNotice(editing ? "Moment updated." : "Moment saved to your memories."); clearComposer(); await load();
    } catch (error) { setNotice(error instanceof Error ? `Save failed: ${error.message}. You can retry; files already selected are kept.` : "Save failed. Please retry."); }
    finally { setUploading(false); }
  }

  async function removeMoment(item: Moment) {
    if (!window.confirm("Delete this moment and its media?")) return;
    const paths = (item.moment_media ?? []).map((media) => media.storage_path);
    const { error } = await supabase.from("moments").delete().eq("id", item.id);
    if (error) { setNotice(error.message); return; }
    if (paths.length) await supabase.storage.from("vybe-moments").remove(paths);
    setNotice("Moment deleted."); await load();
  }

  async function toggleFavourite(item: Moment) {
    const isSaved = favourites.has(item.id);
    const groupName = newFavouriteCollection.trim() || "Favourites";
    const result = isSaved ? await supabase.from("moment_favourites").delete().eq("user_id", userId).eq("moment_id", item.id) : await supabase.from("moment_favourites").insert({ user_id: userId, moment_id: item.id, collection_name: groupName });
    if (result.error) { setNotice(result.error.message); return; }
    setFavourites((current) => { const next = new Set(current); if (isSaved) next.delete(item.id); else next.add(item.id); return next; });
    if (!isSaved) { setFavouriteGroupByMoment((current) => ({ ...current, [item.id]: groupName })); setFavouriteGroups((current) => [...new Set([...current, groupName])]); }
  }

  async function moveFavourite(item: Moment, collectionName: string) {
    const { error } = await supabase.from("moment_favourites").update({ collection_name: collectionName }).eq("user_id", userId).eq("moment_id", item.id);
    if (error) { setNotice(error.message); return; }
    setFavouriteGroupByMoment((current) => ({ ...current, [item.id]: collectionName }));
    setFavouriteGroups((current) => [...new Set([...current, collectionName])]);
  }

  async function saveMood() {
    if (!dailyMood) { setNotice("Choose a mood first."); return; }
    const { error } = await supabase.from("daily_moods").upsert({ user_id: userId, mood_date: dateToday(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", mood: dailyMood.toLowerCase(), note: moodNote.trim(), visibility: moodVisibility, updated_at: new Date().toISOString() }, { onConflict: "user_id,mood_date" });
    setNotice(error ? error.message : `Today’s mood saved ${moodVisibility === "private" ? "privately" : "for followers"}.`); if (!error) await load();
  }

  async function createCollection(event: React.FormEvent) {
    event.preventDefault(); if (!collectionTitle.trim()) return;
    const { data, error } = await supabase.from("memory_collections").insert({ owner_id: userId, title: collectionTitle.trim(), privacy: "invited" }).select("id").single();
    if (error) { setNotice(error.message); return; }
    await supabase.from("memory_collection_members").upsert({ collection_id: data.id, user_id: userId, role: "owner" });
    setCollectionTitle(""); setNotice("Shared memory collection created."); await load();
  }

  async function inviteToCollection(event: React.FormEvent) {
    event.preventDefault(); const friend = friends.find((item) => item.username.toLowerCase() === inviteUser.trim().replace(/^@/, "").toLowerCase() || item.id === inviteUser.trim());
    if (!friend || !inviteCollection) { setNotice("Enter the username of someone you follow and choose a collection."); return; }
    const { error } = await supabase.from("memory_collection_members").insert({ collection_id: inviteCollection, user_id: friend.id, invited_by: userId, role: "contributor" });
    setNotice(error ? error.message : `Invited @${friend.username}.`); if (!error) { setInviteUser(""); await load(); }
  }

  async function addMomentToCollection(event: React.FormEvent) {
    event.preventDefault(); if (!selectedMoment || !addMomentCollection) return;
    const { error } = await supabase.from("memory_collection_items").insert({ collection_id: addMomentCollection, moment_id: selectedMoment.id, added_by: userId });
    setNotice(error ? error.message : "Moment added to collection."); if (!error) { setAddMomentCollection(""); setSelectedMoment(null); await load(); }
  }

  async function openCollection(collection: Collection) {
    setSelectedCollection(collection);
    const { data: items, error } = await supabase.from("memory_collection_items").select("moment_id").eq("collection_id", collection.id).order("added_at", { ascending: false }).limit(100);
    if (error) { setNotice(error.message); return; }
    const ids = (items ?? []).map((item) => item.moment_id);
    if (!ids.length) { setCollectionMoments([]); return; }
    const { data } = await supabase.from("moments").select("*,moment_media(id,storage_path,media_type,mime_type,position)").in("id", ids).order("memory_date", { ascending: false });
    const rows = (data ?? []) as unknown as Moment[]; setCollectionMoments(rows);
    const media = rows.flatMap((item) => item.moment_media ?? []);
    const signed = await Promise.all(media.map(async (item) => { const { data: result } = await supabase.storage.from("vybe-moments").createSignedUrl(item.storage_path, 3600); return [item.storage_path, result?.signedUrl ?? ""] as const; }));
    setSignedUrls((current) => ({ ...current, ...Object.fromEntries(signed) }));
  }

  async function toggleComments(momentId: string) {
    if (expandedComments === momentId) { setExpandedComments(""); return; }
    setExpandedComments(momentId);
    const { data, error } = await supabase.from("moment_comments").select("id,user_id,body,created_at").eq("moment_id", momentId).order("created_at", { ascending: true }).limit(100);
    if (error) { setNotice(error.message); return; }
    setCommentRows((current) => ({ ...current, [momentId]: (data ?? []) as MomentComment[] }));
  }

  async function addComment(momentId: string) {
    const body = commentDraft.trim(); if (!body) return;
    const { error } = await supabase.from("moment_comments").insert({ moment_id: momentId, user_id: userId, body });
    if (error) { setNotice(error.message); return; }
    setCommentDraft("");
    setExpandedComments(momentId);
    const { data } = await supabase.from("moment_comments").select("id,user_id,body,created_at").eq("moment_id", momentId).order("created_at", { ascending: true }).limit(100);
    setCommentRows((current) => ({ ...current, [momentId]: (data ?? []) as MomentComment[] }));
  }

  async function toggleReaction(item: Moment) {
    const { data: existing } = await supabase.from("moment_reactions").select("moment_id").eq("moment_id", item.id).eq("user_id", userId).maybeSingle();
    const { error } = existing ? await supabase.from("moment_reactions").delete().eq("moment_id", item.id).eq("user_id", userId) : await supabase.from("moment_reactions").insert({ moment_id: item.id, user_id: userId, reaction: "❤️" });
    if (error) setNotice(error.message); else setNotice(existing ? "Reaction removed." : "You reacted with ❤️.");
  }

  async function shareRewind() {
    if (!recap?.length) return;
    const text = `My VYBE memory rewind: ${recap.map((item) => `${displayDate(item.memory_date)} — ${item.caption || item.mood || item.category}`).join("\n")}`;
    try {
      if (navigator.share) await navigator.share({ title: "My VYBE memory rewind", text });
      else { await navigator.clipboard.writeText(text); setNotice("Rewind summary copied to clipboard."); }
    } catch (error) { if (!(error instanceof DOMException && error.name === "AbortError")) setNotice("Could not share this rewind."); }
  }

  async function startVoiceNote() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { setNotice("Voice recording is not supported in this browser."); return; }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioParts.current = []; const recorder = new MediaRecorder(stream); recorderRef.current = recorder;
    recorder.ondataavailable = (event) => { if (event.data.size) audioParts.current.push(event.data); };
    recorder.onstop = () => { const blob = new Blob(audioParts.current, { type: recorder.mimeType || "audio/webm" }); setFiles((current) => [...current, new File([blob], `voice-note-${Date.now()}.webm`, { type: blob.type })]); stream.getTracks().forEach((track) => track.stop()); };
    recorder.start(); setRecording(true);
  }
  function stopVoiceNote() { recorderRef.current?.stop(); setRecording(false); }

  const nav: { id: Section; label: string; icon: string }[] = [{ id: "timeline", label: "My moments", icon: "◷" }, { id: "today", label: "Today’s moment", icon: "☀" }, { id: "day", label: "On this day", icon: "↺" }, { id: "friends", label: "Friends’ moments", icon: "♡" }, { id: "collections", label: "Shared memories", icon: "▤" }, { id: "rewind", label: "Memory rewind", icon: "✦" }, { id: "favourites", label: "Favourites", icon: "♥" }, { id: "mood", label: "Mood history", icon: "☻" }];

  return <main className="mx-auto min-h-screen max-w-6xl px-4 pb-24 pt-8 sm:px-7">
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4"><div><Link href="/app" className="text-xs font-bold uppercase tracking-[.2em] text-[#806c90]">VYBE / Your memories</Link><h1 className="mt-2 text-4xl font-black tracking-tight text-[#201a27]">VYBE <span className="text-[#8d62b2]">MOMENTS</span></h1><p className="mt-2 max-w-xl text-sm text-[#6d6574]">Little moments, lasting memories. Keep what matters and return to it whenever you want.</p></div><button onClick={() => { setEditing(null); setMomentDate(dateToday()); setComposer(true); }} className="rounded-2xl bg-[#211a38] px-5 py-3 text-sm font-bold text-white shadow-sm">＋ Save a moment</button></header>
    {notice && <div role="status" className="mb-5 rounded-xl border border-[#e8dff0] bg-[#f7f2fb] px-4 py-3 text-sm text-[#57436a]">{notice}<button onClick={() => setNotice("")} className="float-right font-bold">×</button></div>}
    <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]"><aside className="flex gap-2 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible">{nav.map((item) => <button key={item.id} onClick={() => { setSection(item.id); setFilter("all"); }} className={`flex shrink-0 items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-bold ${section === item.id ? "bg-[#211a38] text-white" : "bg-white text-[#625a69] hover:bg-[#f6f2f8]"}`}><span>{item.icon}</span>{item.label}</button>)}</aside>
      <section className="min-w-0">
        {section === "today" && <div className="mb-5 rounded-2xl bg-gradient-to-br from-[#f8f2ff] to-[#fff8f1] p-5"><p className="text-xs font-bold uppercase tracking-widest text-[#8a6ca3]">TODAY · {displayDate(dateToday())}</p><h2 className="mt-2 text-2xl font-extrabold text-[#211a2c]">Make room for a moment.</h2><p className="mt-1 text-sm text-[#6d6574]">Write a line, add a photo, or save a voice note from today.</p><button onClick={() => { setMomentDate(dateToday()); setComposer(true); }} className="mt-4 rounded-xl bg-white px-4 py-2 text-sm font-bold text-[#674b80] shadow-sm">Capture today</button></div>}
        {section === "day" && <div className="mb-5 rounded-2xl bg-[#f5f1f8] p-5"><p className="text-xs font-bold uppercase tracking-widest text-[#8a6ca3]">ON THIS DAY · {new Date().toLocaleDateString(undefined, { month: "long", day: "numeric" })}</p><h2 className="mt-2 text-2xl font-extrabold text-[#211a2c]">A little time capsule.</h2><p className="mt-1 text-sm text-[#6d6574]">Past moments you saved on this calendar date appear here, using your local date.</p></div>}
        {section === "collections" && <div className="mb-5 rounded-2xl border border-[#eee9f1] bg-white p-5"><p className="text-xs font-bold uppercase tracking-widest text-[#8a6ca3]">SHARED MEMORIES</p><h2 className="mt-1 text-xl font-extrabold">Keep a collection together</h2><form onSubmit={createCollection} className="mt-4 flex flex-wrap gap-2"><input value={collectionTitle} onChange={(event) => setCollectionTitle(event.target.value)} maxLength={100} placeholder="University, family, a trip…" className="min-w-48 flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm"/><button className="rounded-xl bg-[#211a38] px-4 py-2 text-sm font-bold text-white">Create collection</button></form><form onSubmit={inviteToCollection} className="mt-3 flex flex-wrap gap-2"><select value={inviteCollection} onChange={(event) => setInviteCollection(event.target.value)} className="rounded-xl border border-gray-200 px-3 py-2 text-sm"><option value="">Choose collection</option>{collections.filter((item) => item.owner_id === userId).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select><input value={inviteUser} onChange={(event) => setInviteUser(event.target.value)} placeholder="Friend username" className="min-w-36 flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm"/><button className="rounded-xl border border-[#ded3e7] px-4 py-2 text-sm font-bold text-[#654b7b]">Invite friend</button></form><div className="mt-4 grid gap-2 sm:grid-cols-2">{collections.map((item) => <button key={item.id} onClick={() => void openCollection(item)} className="rounded-xl bg-[#faf8fb] p-3 text-left"><p className="font-bold">{item.title}</p><p className="mt-1 text-xs text-gray-500">{item.owner_id === userId ? "Your collection" : "Shared with you"} · open memories</p></button>)}</div>{selectedCollection && <div className="mt-5 border-t border-gray-100 pt-4"><div className="mb-3 flex items-center justify-between"><h3 className="font-extrabold">{selectedCollection.title}</h3><button onClick={() => setSelectedCollection(null)} className="text-sm font-bold text-gray-500">Close</button></div>{collectionMoments.length ? collectionMoments.map((item) => <div key={item.id} className="mb-2 rounded-xl bg-[#faf8fb] p-3"><p className="text-xs text-gray-500">{displayDate(item.memory_date)}</p><p className="mt-1 whitespace-pre-wrap text-sm">{item.caption || "Media memory"}</p><button onClick={() => { setSelectedCollection(null); setSection("timeline"); setSelectedMoment(item); }} className="mt-2 text-xs font-bold text-[#704e88]">Open moment</button></div>) : <p className="text-sm text-gray-500">This collection is ready for its first memory.</p>}</div>}</div>}
        {section === "mood" && <div className="mb-5 rounded-2xl border border-[#eee9f1] bg-white p-5"><p className="text-xs font-bold uppercase tracking-widest text-[#8a6ca3]">MOOD OF THE DAY · PRIVATE BY DEFAULT</p><div className="mt-3 flex flex-wrap gap-2">{moods.map((value) => <button key={value} onClick={() => setDailyMood(value.toLowerCase())} className={`rounded-xl px-3 py-2 text-sm font-semibold ${dailyMood === value.toLowerCase() ? "bg-[#211a38] text-white" : "bg-[#f7f4f8] text-[#5d5267]"}`}>{moodEmoji[value]} {value}</button>)}</div><textarea value={moodNote} onChange={(event) => setMoodNote(event.target.value)} placeholder="A few words about today (optional)" className="mt-3 min-h-20 w-full rounded-xl border border-gray-200 p-3 text-sm"/><div className="mt-3 flex gap-2">{(["private","followers"] as const).map((value) => <button key={value} onClick={() => setMoodVisibility(value)} className={`rounded-xl px-3 py-2 text-xs font-bold ${moodVisibility === value ? "bg-[#211a38] text-white" : "bg-[#f4f1f7] text-[#665e6d]"}`}>{value === "private" ? "Private" : "Share with followers"}</button>)}</div><button onClick={() => void saveMood()} className="mt-2 rounded-xl bg-[#211a38] px-4 py-2 text-sm font-bold text-white">Save mood</button><div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">{moodRows.slice(0, 28).map((row) => <div key={row.mood_date} className="rounded-xl bg-[#faf8fb] p-3"><p className="text-xs text-gray-500">{displayDate(row.mood_date)}</p><p className="mt-1 text-sm font-bold">{moodEmoji[moods.find((item) => item.toLowerCase() === row.mood) ?? "Reflective"]} {row.mood}</p></div>)}</div></div>}
        {section === "rewind" && <div className="mb-5 rounded-2xl bg-[#211a38] p-5 text-white"><p className="text-xs font-bold uppercase tracking-widest text-[#ddc7ef]">MEMORY REWIND</p><h2 className="mt-1 text-2xl font-extrabold">Your moments, in a little reel.</h2><p className="mt-2 text-sm text-[#e3dceb]">Choose a month or year to preview moments you actually saved. Nothing is added or invented.</p><div className="mt-4 flex flex-wrap gap-2">{[...new Set(moments.map((item) => item.memory_date.slice(0, 7)))].map((period) => <button key={period} onClick={() => setRecap(moments.filter((item) => item.memory_date.startsWith(period)).slice(0, 12))} className="rounded-xl bg-white/10 px-3 py-2 text-sm font-bold">{new Date(`${period}-15T12:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" })}</button>)}{years.map((year) => <button key={year} onClick={() => setRecap(moments.filter((item) => item.memory_date.startsWith(year)).slice(0, 12))} className="rounded-xl bg-white/10 px-3 py-2 text-sm font-bold">{year}</button>)}</div></div>}
        {section === "day" && <div className="mb-5">{onThisDay.length ? <p className="mb-2 text-sm font-bold text-[#786985]">Your earlier moments from this date</p> : <p className="mb-2 rounded-xl bg-white p-4 text-sm text-gray-500">No saved moments from this date yet. Come back when you have a memory to revisit.</p>}</div>}
        {section === "favourites" && <div className="mb-3 flex flex-wrap gap-2 rounded-xl bg-white p-3"><select value={favouriteCollectionFilter} onChange={(event) => setFavouriteCollectionFilter(event.target.value)} className="rounded-xl border border-gray-200 px-3 py-2 text-xs font-bold"><option value="all">All collections</option>{favouriteGroups.map((group) => <option key={group}>{group}</option>)}</select><input value={newFavouriteCollection} onChange={(event) => setNewFavouriteCollection(event.target.value)} maxLength={60} placeholder="Collection for next saved moment" className="min-w-48 flex-1 rounded-xl border border-gray-200 px-3 py-2 text-xs"/><span className="self-center text-[11px] text-gray-500">Choose a collection on a saved moment to move it.</span></div>}
        {section !== "collections" && section !== "mood" && section !== "rewind" && <div className="mb-4 flex flex-wrap items-center gap-2"><select value={filter} onChange={(event) => setFilter(event.target.value)} className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-bold"><option value="all">All moments</option><option value="image">Photos</option><option value="video">Videos</option><option value="audio">Voice notes</option><option value="text">Text memories</option><option value="favourites">Favourites</option>{moods.map((value) => <option key={value} value={`mood:${value.toLowerCase()}`}>{value}</option>)}</select><select value={yearFilter} onChange={(event) => setYearFilter(event.target.value)} className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-bold"><option value="all">Every year</option>{years.map((year) => <option key={year}>{year}</option>)}</select><span className="ml-auto text-xs text-gray-500">{section === "friends" ? "Shared by people you follow" : section === "favourites" ? "Your saved favourites" : "Your private timeline"}</span></div>}
        {section === "friends" && sharedMoods.length > 0 && <div className="mb-4 rounded-2xl border border-[#eee9f1] bg-white p-4"><p className="text-xs font-bold uppercase tracking-widest text-[#8a6ca3]">FOLLOWERS’ MOODS</p><div className="mt-2 flex flex-wrap gap-2">{sharedMoods.map((item, index) => <div key={`${item.user_id}-${item.mood_date}-${index}`} className="rounded-xl bg-[#f8f5fa] px-3 py-2 text-xs"><span className="font-bold">{friends.find((friend) => friend.id === item.user_id)?.name ?? "A friend"}</span><span> · {moodEmoji[moods.find((value) => value.toLowerCase() === item.mood) ?? "Reflective"]} {item.mood}</span><span className="ml-1 text-gray-500">{displayDate(item.mood_date)}</span></div>)}</div></div>}
        {loading && <div className="rounded-2xl bg-white p-8 text-center text-sm text-gray-500">Gathering your memories…</div>}
        {!loading && section !== "collections" && section !== "mood" && section !== "rewind" && <div className="space-y-4">{(section === "day" ? onThisDay : visibleMoments).map((item) => <article key={item.id} className="overflow-hidden rounded-2xl border border-[#eee9f1] bg-white shadow-[0_3px_20px_rgba(32,25,43,.035)]"><div className="flex items-start justify-between gap-4 p-4"><div><p className="text-xs font-bold text-[#8a6ca3]">{displayDate(item.memory_date)} {item.user_id === userId ? "" : `· ${friends.find((friend) => friend.id === item.user_id)?.name ?? "VYBE friend"}`}</p>{item.location && <p className="mt-1 text-xs text-gray-500">⌖ {item.location}</p>}{item.mood && <p className="mt-1 text-xs">{moodEmoji[moods.find((value) => value.toLowerCase() === item.mood?.toLowerCase()) ?? "Reflective"]} {item.mood}</p>}</div><span className="rounded-full bg-[#f6f2f8] px-2 py-1 text-[10px] font-bold capitalize text-[#665873]">{item.visibility}{item.profile_featured ? " · profile" : ""}</span></div>{item.moment_media?.length ? <div className="grid grid-cols-2 gap-1 bg-[#f5f2f6]">{item.moment_media.map((media) => { const url = signedUrls[media.storage_path]; return <div key={media.id} className={`${item.moment_media.length === 1 ? "col-span-2" : ""} flex min-h-24 items-center justify-center overflow-hidden bg-[#f1edf4]`}>{url && media.media_type === "image" && <img src={url} alt="Saved moment" loading="lazy" className="max-h-[480px] w-full object-cover"/>}{url && media.media_type === "video" && <video src={url} controls preload="metadata" className="max-h-[480px] w-full"/>}{url && media.media_type === "audio" && <audio src={url} controls preload="metadata" className="w-[90%]"/>}{!url && <span className="text-xs text-gray-500">Media is loading…</span>}</div>; })}</div> : null}{item.caption && <p className="whitespace-pre-wrap px-4 py-3 text-sm leading-6 text-[#3f3846]">{item.caption}</p>}<div className="flex flex-wrap items-center gap-2 border-t border-gray-100 px-3 py-3">{item.user_id !== userId && <button onClick={() => void toggleReaction(item)} className="rounded-lg bg-[#faf7fb] px-3 py-2 text-xs font-bold">❤️ React</button>}<button onClick={() => void toggleFavourite(item)} className={`rounded-lg px-3 py-2 text-xs font-bold ${favourites.has(item.id) ? "bg-[#f5eaf8] text-[#794d91]" : "bg-[#faf7fb] text-[#625a69]"}`}>{favourites.has(item.id) ? "♥ Saved" : "♡ Save"}</button>{favourites.has(item.id) && item.user_id === userId && <select aria-label="Favourite collection" value={favouriteGroupByMoment[item.id] || "Favourites"} onChange={(event) => void moveFavourite(item, event.target.value)} className="rounded-lg border border-gray-200 bg-white px-2 py-2 text-[10px] font-bold">{[...new Set([...favouriteGroups, newFavouriteCollection.trim() || "Favourites"] )].map((group) => <option key={group}>{group}</option>)}</select>}<button onClick={() => void toggleComments(item.id)} className="rounded-lg bg-[#faf7fb] px-3 py-2 text-xs font-bold">Comments</button>{item.user_id === userId && <><button onClick={() => { setSelectedMoment(item); }} className="rounded-lg bg-[#faf7fb] px-3 py-2 text-xs font-bold">Add to collection</button><button onClick={() => editMoment(item)} className="rounded-lg bg-[#faf7fb] px-3 py-2 text-xs font-bold">Edit</button><button onClick={() => void removeMoment(item)} className="ml-auto rounded-lg px-3 py-2 text-xs font-bold text-red-700">Delete</button></>}</div>{expandedComments === item.id && <div className="px-4 pb-4">{(commentRows[item.id] ?? []).map((comment) => <p key={comment.id} className="mt-2 text-sm"><span className="font-semibold">VYBE user</span> {comment.body}</p>)}<form onSubmit={(event) => { event.preventDefault(); void addComment(item.id); }} className="mt-3 flex gap-2"><input value={commentDraft} onChange={(event) => setCommentDraft(event.target.value)} maxLength={1000} placeholder="Add a comment" className="min-w-0 flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm"/><button className="rounded-xl bg-[#211a38] px-4 text-xs font-bold text-white">Send</button></form></div>}</article>)}{visibleMoments.length === 0 && section !== "day" && <div className="rounded-2xl border border-dashed border-[#ddd3e5] bg-white p-9 text-center"><p className="text-3xl">✧</p><h2 className="mt-2 font-bold text-[#2a2331]">No moments here yet</h2><p className="mt-1 text-sm text-gray-500">Save a photo, a line, or a voice note. Your timeline will grow here.</p>{section !== "friends" && <button onClick={() => setComposer(true)} className="mt-4 rounded-xl bg-[#211a38] px-4 py-2 text-sm font-bold text-white">Save your first moment</button>}</div>}{more && section !== "day" && section !== "favourites" && <button onClick={() => void load(true)} className="w-full rounded-xl border border-[#e6deeb] bg-white py-3 text-sm font-bold text-[#62516e]">Load older moments</button>}</div>}
      </section>
    </div>
    {composer && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-3" role="dialog" aria-modal="true"><form onSubmit={(event) => void saveMoment(event)} className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl"><div className="flex items-center justify-between"><h2 className="text-xl font-extrabold">{editing ? "Edit your moment" : "Save a moment"}</h2><button type="button" onClick={clearComposer} className="rounded-full bg-gray-100 px-3 py-1">×</button></div><textarea value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={5000} placeholder="What do you want to remember?" className="mt-4 min-h-28 w-full rounded-2xl border border-gray-200 p-3 text-sm"/><div className="mt-3 grid grid-cols-2 gap-2"><label className="text-xs font-bold text-gray-500">Date<input type="date" value={momentDate} onChange={(event) => setMomentDate(event.target.value)} className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-800"/></label><label className="text-xs font-bold text-gray-500">Location (optional)<input value={location} onChange={(event) => setLocation(event.target.value)} maxLength={200} placeholder="A place" className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm font-normal text-gray-800"/></label></div><input value={tagsInput} onChange={(event) => setTagsInput(event.target.value)} placeholder="Tags, comma-separated or use #hashtags" className="mt-3 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"/><div className="mt-3 grid grid-cols-2 gap-2"><label className="text-xs font-bold text-gray-500">Mood<select value={mood} onChange={(event) => setMood(event.target.value)} className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-800"><option value="">Not set</option>{moods.map((value) => <option key={value} value={value.toLowerCase()}>{moodEmoji[value]} {value}</option>)}</select></label><label className="text-xs font-bold text-gray-500">Category<select value={category} onChange={(event) => setCategory(event.target.value)} className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-800">{["life", "travel", "family", "friends", "milestone", "creative", "other"].map((value) => <option key={value} value={value}>{value}</option>)}</select></label></div><div className="mt-3 flex flex-wrap gap-2"><select value={visibility} onChange={(event) => setVisibility(event.target.value as Moment["visibility"])} className="rounded-xl border border-gray-200 px-3 py-2 text-sm"><option value="private">Private</option><option value="followers">Followers</option><option value="public">Public</option></select>{visibility === "public" && <label className="flex items-center gap-2 rounded-xl bg-[#f8f5fa] px-3 py-2 text-xs font-semibold"><input type="checkbox" checked={featured} onChange={(event) => setFeatured(event.target.checked)}/> Show on my profile</label>}</div><div className="mt-4 flex flex-wrap items-center gap-2"><button type="button" onClick={() => fileInput.current?.click()} className="rounded-xl border border-gray-200 px-3 py-2 text-xs font-bold">＋ Photos / videos / audio</button><input ref={fileInput} type="file" accept="image/*,video/*,audio/*" multiple className="hidden" onChange={(event) => chooseFiles(Array.from(event.target.files ?? []))}/><button type="button" onClick={() => recording ? stopVoiceNote() : void startVoiceNote()} className={`rounded-xl px-3 py-2 text-xs font-bold ${recording ? "bg-red-50 text-red-700" : "border border-gray-200"}`}>{recording ? "■ Stop voice note" : "● Record voice note"}</button><span className="text-xs text-gray-500">{files.length} file{files.length === 1 ? "" : "s"} selected</span></div>{files.length > 0 && <div className="mt-3 grid grid-cols-3 gap-2">{files.map((file, index) => <div key={`${file.name}-${index}`} className="truncate rounded-lg bg-[#f7f4f8] p-2 text-xs">{filePreviews[index] && file.type.startsWith("image/") ? <img src={filePreviews[index]} alt="Selected photo preview" className="mb-1 h-20 w-full rounded object-cover"/> : filePreviews[index] && file.type.startsWith("video/") ? <video src={filePreviews[index]} controls className="mb-1 h-20 w-full rounded object-cover"/> : filePreviews[index] && file.type.startsWith("audio/") ? <audio src={filePreviews[index]} controls className="mb-1 w-full"/> : null}{file.name}</div>)}</div>}<p className="mt-2 text-[11px] text-gray-500">Private moments and media are visible only to you. Files up to 120 MB each.</p>{uploading && <div className="mt-3"><div className="h-2 overflow-hidden rounded-full bg-gray-100"><div className="h-full bg-[#8d62b2] transition-all" style={{ width: `${uploadPercent}%` }}/></div><p className="mt-1 text-xs text-gray-500">Uploading {uploadPercent}%</p></div>}<button disabled={uploading} className="mt-4 w-full rounded-xl bg-[#211a38] py-3 text-sm font-bold text-white disabled:opacity-50">{uploading ? "Saving…" : editing ? "Save changes" : "Save moment"}</button></form></div>}
    {selectedMoment && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4"><div className="w-full max-w-sm rounded-2xl bg-white p-5"><h2 className="font-bold">Add to a collection</h2><form onSubmit={(event) => void addMomentToCollection(event)} className="mt-3 space-y-3"><select value={addMomentCollection} onChange={(event) => setAddMomentCollection(event.target.value)} className="w-full rounded-xl border p-2"><option value="">Choose a collection</option>{collections.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select><div className="flex justify-end gap-2"><button type="button" onClick={() => setSelectedMoment(null)} className="rounded-xl px-3 py-2 text-sm">Cancel</button><button className="rounded-xl bg-[#211a38] px-3 py-2 text-sm font-bold text-white">Add moment</button></div></form></div></div>}
    {recap && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#17121e]/90 p-4"><div className="w-full max-w-3xl rounded-3xl bg-white p-4"><div className="flex justify-between px-2 py-1"><h2 className="text-lg font-extrabold">Your memory rewind</h2><div className="flex gap-2"><button onClick={() => void shareRewind()} className="rounded-xl bg-[#211a38] px-3 py-2 text-xs font-bold text-white">Share summary</button><button onClick={() => setRecap(null)} className="rounded-full bg-gray-100 px-3">×</button></div></div><div className="mt-3 grid max-h-[70vh] gap-2 overflow-y-auto sm:grid-cols-2">{recap.map((item) => <article key={item.id} className="overflow-hidden rounded-xl bg-[#f7f4f8]">{item.moment_media?.map((media) => signedUrls[media.storage_path] && media.media_type === "image" ? <img key={media.id} src={signedUrls[media.storage_path]} alt="Memory rewind" className="h-44 w-full object-cover"/> : media.media_type === "video" && signedUrls[media.storage_path] ? <video key={media.id} src={signedUrls[media.storage_path]} controls className="h-44 w-full object-cover"/> : null)}<p className="p-3 text-xs font-semibold">{displayDate(item.memory_date)} · {item.caption || item.mood || item.category}</p></article>)}</div></div></div>}
  </main>;
}
