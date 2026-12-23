import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Modal, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { RecordingPresets, requestRecordingPermissionsAsync, useAudioPlayer, useAudioRecorder } from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';

type Media = { id: string; storage_path: string; media_type: 'image' | 'video' | 'audio'; mime_type: string; position: number };
type Moment = { id: string; user_id: string; memory_date: string; caption: string; location: string | null; mood: string | null; tags: string[]; category: string; visibility: 'private' | 'followers' | 'public'; profile_featured: boolean; created_at: string; moment_media: Media[] };
type Collection = { id: string; owner_id: string; title: string; description: string; privacy: string };
type Friend = { id: string; username: string };
type Comment = { id: string; user_id: string; body: string; created_at: string };
type Asset = { uri: string; fileName?: string | null; mimeType?: string | null; fileSize?: number | null; type?: string };
const moods = ['happy', 'excited', 'grateful', 'peaceful', 'motivated', 'tired', 'sad', 'confused', 'anxious', 'reflective'];
const emojis: Record<string, string> = { happy: '😊', excited: '🤩', grateful: '🙏', peaceful: '😌', motivated: '💪', tired: '😴', sad: '😔', confused: '😵‍💫', anxious: '😟', reflective: '💭' };
const today = () => { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; };
const readableDate = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const sections = ['timeline', 'today', 'day', 'friends', 'collections', 'rewind', 'favourites', 'mood'] as const;
const sectionTitles = { timeline: 'My moments', today: "Today's moment", day: 'On this day', friends: "Friends' moments", collections: 'Shared memories', rewind: 'Memory rewind', favourites: 'Favourites', mood: 'Mood history' };

function AudioMomentControl({ uri }: { uri: string }) {
  const player = useAudioPlayer(uri);
  return <Pressable onPress={() => player.playing ? player.pause() : player.play()} style={styles.mediaLink}><Text style={styles.actionText}>{player.playing ? 'Ⅱ Pause voice note' : '▶ Play voice note'}</Text></Pressable>;
}
function VideoMomentControl({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri);
  return <VideoView player={player} style={styles.memoryVideo} nativeControls contentFit="contain" />;
}

export default function MomentsScreen() {
  const { session } = useAuth(); const userId = session?.user.id;
  const [section, setSection] = useState<(typeof sections)[number]>('timeline');
  const [moments, setMoments] = useState<Moment[]>([]); const [urls, setUrls] = useState<Record<string, string>>({});
  const [favourites, setFavourites] = useState<Set<string>>(new Set()); const [collections, setCollections] = useState<Collection[]>([]);
  const [favouriteGroups, setFavouriteGroups] = useState<string[]>(['Favourites']); const [favouriteGroupByMoment, setFavouriteGroupByMoment] = useState<Record<string, string>>({}); const [favouriteCollectionFilter, setFavouriteCollectionFilter] = useState('all'); const [newFavouriteCollection, setNewFavouriteCollection] = useState('Favourites');
  const [friends, setFriends] = useState<Friend[]>([]); const [inviteUsername, setInviteUsername] = useState(''); const [inviteCollectionId, setInviteCollectionId] = useState('');
  const [activeCollection, setActiveCollection] = useState<Collection | null>(null); const [collectionMoments, setCollectionMoments] = useState<Moment[]>([]);
  const [expandedComments, setExpandedComments] = useState(''); const [comments, setComments] = useState<Record<string, Comment[]>>({}); const [commentDraft, setCommentDraft] = useState('');
  const [moodRows, setMoodRows] = useState<{ mood_date: string; mood: string; note: string; visibility: 'private' | 'followers' }[]>([]);
  const [sharedMoods, setSharedMoods] = useState<{ mood_date: string; mood: string; note: string; user_id: string }[]>([]);
  const [dailyMood, setDailyMood] = useState(''); const [moodNote, setMoodNote] = useState(''); const [moodVisibility, setMoodVisibility] = useState<'private' | 'followers'>('private');
  const [loading, setLoading] = useState(true); const [refreshing, setRefreshing] = useState(false); const [saving, setSaving] = useState(false); const [progress, setProgress] = useState(0); const [message, setMessage] = useState('');
  const [modal, setModal] = useState(false); const [editing, setEditing] = useState<Moment | null>(null);
  const [caption, setCaption] = useState(''); const [momentDate, setMomentDate] = useState(today()); const [location, setLocation] = useState(''); const [mood, setMood] = useState(''); const [category, setCategory] = useState('life'); const [visibility, setVisibility] = useState<Moment['visibility']>('private'); const [featured, setFeatured] = useState(false); const [assets, setAssets] = useState<Asset[]>([]);
  const [tagsInput, setTagsInput] = useState('');
  const [collectionTitle, setCollectionTitle] = useState(''); const [selectedMoment, setSelectedMoment] = useState<Moment | null>(null); const [collectionId, setCollectionId] = useState(''); const [recap, setRecap] = useState<Moment[] | null>(null);
  const [filter, setFilter] = useState('all'); const [yearFilter, setYearFilter] = useState('all'); const [page, setPage] = useState(0); const [hasMore, setHasMore] = useState(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY); const [recording, setRecording] = useState(false);

  const load = useCallback(async (refresh = false) => {
    if (!userId) { setLoading(false); return; }
    if (refresh) { setPage(0); setRefreshing(true); } else if (page === 0) setLoading(true);
    const currentPage = refresh ? 0 : page;
    let query = supabase.from('moments').select('*,moment_media(id,storage_path,media_type,mime_type,position)').order('memory_date', { ascending: false }).order('created_at', { ascending: false }).range(currentPage * 20, currentPage * 20 + 19);
    if (section === 'day') {
      const [year, month, day] = today().split('-').map(Number);
      const { data: past } = await supabase.rpc('vybe_moments_on_this_day', { p_month: month, p_day: day, p_before: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, p_limit: 20, p_offset: currentPage * 20 });
      const ids = (past ?? []).map((row: { id: string }) => row.id);
      if (!ids.length) { setMoments([]); setHasMore(false); setLoading(false); setRefreshing(false); return; }
      query = query.in('id', ids);
    }
    if (section === 'friends') {
      const { data: follows } = await supabase.from('follows').select('following_id').eq('follower_id', userId);
      const ids = (follows ?? []).map((row) => row.following_id); if (!ids.length) { setMoments([]); setLoading(false); setRefreshing(false); return; }
      query = query.in('user_id', ids).in('visibility', ['followers', 'public']);
    }
    if (section === 'favourites') {
      const { data: rows } = await supabase.from('moment_favourites').select('moment_id,collection_name').eq('user_id', userId).order('created_at', { ascending: false });
      const allRows = rows ?? []; const ids = allRows.filter((row) => favouriteCollectionFilter === 'all' || row.collection_name === favouriteCollectionFilter).map((row) => row.moment_id);
      setFavourites(new Set(allRows.map((row) => row.moment_id))); setFavouriteGroupByMoment(Object.fromEntries(allRows.map((row) => [row.moment_id, row.collection_name]))); setFavouriteGroups([...new Set(allRows.map((row) => row.collection_name))]);
      if (!ids.length) { setMoments([]); setHasMore(false); setLoading(false); setRefreshing(false); return; }
      query = query.in('id', ids);
    }
    const [{ data, error }, { data: favRows }, { data: collectionRows }, { data: moodData }, { data: followRows }] = await Promise.all([
      query,
      supabase.from('moment_favourites').select('moment_id,collection_name').eq('user_id', userId),
      supabase.from('memory_collections').select('id,owner_id,title,description,privacy').order('updated_at', { ascending: false }),
      supabase.from('daily_moods').select('mood_date,mood,note,visibility').eq('user_id', userId).order('mood_date', { ascending: false }).limit(90),
      supabase.from('follows').select('following_id').eq('follower_id', userId),
    ]);
    if (error) setMessage(error.message);
    const rows = (data ?? []) as unknown as Moment[]; setMoments((current) => currentPage ? [...current, ...rows] : rows); setHasMore(rows.length === 20);
    setFavourites(new Set((favRows ?? []).map((row) => row.moment_id))); setFavouriteGroupByMoment(Object.fromEntries((favRows ?? []).map((row) => [row.moment_id, row.collection_name]))); setFavouriteGroups([...new Set((favRows ?? []).map((row) => row.collection_name))]); setCollections((collectionRows ?? []) as Collection[]); setMoodRows((moodData ?? []) as { mood_date: string; mood: string; note: string; visibility: 'private' | 'followers' }[]);
    const followIds = (followRows ?? []).map((row) => row.following_id);
    const { data: friendProfiles } = followIds.length ? await supabase.from('profiles').select('id,username').in('id', followIds) : { data: [] };
    setFriends((friendProfiles ?? []).map((profile) => ({ id: profile.id, username: profile.username ?? '' })).filter((friend) => friend.username));
    if (section === 'friends') {
      const { data: shared } = await supabase.from('daily_moods').select('mood_date,mood,note,user_id').eq('visibility', 'followers').order('mood_date', { ascending: false }).limit(30);
      setSharedMoods((shared ?? []) as { mood_date: string; mood: string; note: string; user_id: string }[]);
    } else setSharedMoods([]);
    const todayMood = (moodData ?? []).find((row) => row.mood_date === today()); setDailyMood(todayMood?.mood ?? ''); setMoodNote(todayMood?.note ?? ''); setMoodVisibility(todayMood?.visibility ?? 'private');
    const media = rows.flatMap((row) => row.moment_media ?? []);
    const signed = await Promise.all(media.map(async (item) => { const { data: result } = await supabase.storage.from('vybe-moments').createSignedUrl(item.storage_path, 3600); return [item.storage_path, result?.signedUrl ?? ''] as const; }));
    setUrls((current) => ({ ...current, ...Object.fromEntries(signed) })); setLoading(false); setRefreshing(false);
  }, [userId, section, page, favouriteCollectionFilter]);
  useEffect(() => { const task = setTimeout(() => { void load(); }, 0); return () => clearTimeout(task); }, [load]);

  const openCreate = (date = today()) => { setEditing(null); setCaption(''); setMomentDate(date); setLocation(''); setMood(''); setTagsInput(''); setCategory('life'); setVisibility('private'); setFeatured(false); setAssets([]); setModal(true); };
  const openEdit = (item: Moment) => { setEditing(item); setCaption(item.caption); setMomentDate(item.memory_date); setLocation(item.location ?? ''); setMood(item.mood ?? ''); setTagsInput((item.tags ?? []).join(', ')); setCategory(item.category); setVisibility(item.visibility); setFeatured(item.profile_featured); setAssets([]); setModal(true); };
  const chooseMedia = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) { setMessage('Allow photo library access to attach media.'); return; }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, quality: 0.85, videoMaxDuration: 180 });
    if (!result.canceled) setAssets((current) => [...current, ...result.assets.map((asset) => ({ uri: asset.uri, fileName: asset.fileName, mimeType: asset.mimeType, fileSize: asset.fileSize, type: asset.type === 'video' ? 'video' : 'image' }))]);
  };
  const toggleVoiceRecording = async () => {
    if (recording) {
      await recorder.stop(); setRecording(false);
      if (recorder.uri) setAssets((current) => [...current, { uri: recorder.uri!, fileName: `voice-note-${Date.now()}.m4a`, mimeType: 'audio/mp4', type: 'audio' }]);
      return;
    }
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) { setMessage('Allow microphone access to record a voice note.'); return; }
    await recorder.prepareToRecordAsync(); recorder.record(); setRecording(true);
  };

  const saveMoment = async () => {
    if (!userId || saving) return;
    if (assets.some((asset) => (asset.fileSize ?? 0) > 120 * 1024 * 1024)) { setMessage('Each media file must be 120 MB or smaller.'); return; }
    setSaving(true); setProgress(0); let momentId = editing?.id;
    const tags = [...new Set([...tagsInput.split(','), ...(caption.match(/#[\p{L}\p{N}_-]+/gu) ?? [])].map((tag) => tag.trim().replace(/^#/, '').toLowerCase()).filter(Boolean))].slice(0, 20);
    const payload = { user_id: userId, memory_date: momentDate, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', caption: caption.trim(), location: location.trim() || null, mood: mood || null, tags, category, visibility, profile_featured: featured && visibility === 'public', updated_at: new Date().toISOString() };
    try {
      if (editing) { const { error } = await supabase.from('moments').update(payload).eq('id', editing.id); if (error) throw error; }
      else { const { data, error } = await supabase.from('moments').insert(payload).select('id').single(); if (error || !data) throw error ?? new Error('Could not create moment'); momentId = data.id; }
      for (let index = 0; index < assets.length; index += 1) {
        const asset = assets[index]; const response = await fetch(asset.uri); const body = await response.blob();
        const mime = asset.mimeType || body.type || (asset.type === 'video' ? 'video/mp4' : asset.type === 'audio' ? 'audio/mp4' : 'image/jpeg'); const ext = asset.fileName?.split('.').pop() || (asset.type === 'video' ? 'mp4' : asset.type === 'audio' ? 'm4a' : 'jpg');
        const path = `${userId}/${momentId}/${Date.now()}-${index}.${ext}`;
        const { error: uploadError } = await supabase.storage.from('vybe-moments').upload(path, body, { contentType: mime, upsert: false }); if (uploadError) throw uploadError;
        const { error: mediaError } = await supabase.from('moment_media').insert({ moment_id: momentId, owner_id: userId, storage_path: path, media_type: asset.type === 'video' ? 'video' : asset.type === 'audio' ? 'audio' : 'image', mime_type: mime, byte_size: asset.fileSize ?? body.size, position: index });
        if (mediaError) { await supabase.storage.from('vybe-moments').remove([path]); throw mediaError; }
        setProgress(Math.round(((index + 1) / Math.max(assets.length, 1)) * 100));
      }
      setModal(false); setMessage(editing ? 'Moment updated.' : 'Moment saved.'); setPage(0); await load(true);
    } catch (error) { setMessage(error instanceof Error ? `Couldn’t save: ${error.message}. Your selected media is still ready to retry.` : 'Could not save moment.'); }
    finally { setSaving(false); }
  };

  const removeMoment = async (item: Moment) => {
    const { error } = await supabase.from('moments').delete().eq('id', item.id);
    if (error) { setMessage(error.message); return; }
    const paths = item.moment_media.map((media) => media.storage_path); if (paths.length) await supabase.storage.from('vybe-moments').remove(paths);
    setMessage('Moment deleted.'); await load(true);
  };
  const toggleFavourite = async (item: Moment) => {
    const saved = favourites.has(item.id); const group = newFavouriteCollection.trim() || 'Favourites'; const result = saved ? await supabase.from('moment_favourites').delete().eq('user_id', userId!).eq('moment_id', item.id) : await supabase.from('moment_favourites').insert({ user_id: userId, moment_id: item.id, collection_name: group });
    if (result.error) { setMessage(result.error.message); return; }
    setFavourites((current) => { const next = new Set(current); saved ? next.delete(item.id) : next.add(item.id); return next; });
    if (!saved) { setFavouriteGroupByMoment((current) => ({ ...current, [item.id]: group })); setFavouriteGroups((current) => [...new Set([...current, group])]); }
  };
  const moveFavourite = async (item: Moment, group: string) => {
    const { error } = await supabase.from('moment_favourites').update({ collection_name: group }).eq('user_id', userId!).eq('moment_id', item.id);
    if (error) { setMessage(error.message); return; }
    setFavouriteGroupByMoment((current) => ({ ...current, [item.id]: group })); setFavouriteGroups((current) => [...new Set([...current, group])]);
  };
  const setMoodToday = async () => {
    if (!dailyMood) { setMessage('Choose a mood first.'); return; }
    const { error } = await supabase.from('daily_moods').upsert({ user_id: userId, mood_date: today(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', mood: dailyMood, note: moodNote.trim(), visibility: moodVisibility, updated_at: new Date().toISOString() }, { onConflict: 'user_id,mood_date' });
    setMessage(error ? error.message : `Today's mood was saved ${moodVisibility === 'private' ? 'privately' : 'for followers'}.`); if (!error) await load(true);
  };
  const createCollection = async () => {
    if (!collectionTitle.trim()) return;
    const { data, error } = await supabase.from('memory_collections').insert({ owner_id: userId, title: collectionTitle.trim(), privacy: 'invited' }).select('id').single();
    if (error || !data) { setMessage(error?.message ?? 'Could not create collection.'); return; }
    await supabase.from('memory_collection_members').insert({ collection_id: data.id, user_id: userId, role: 'owner' }); setCollectionTitle(''); setMessage('Shared collection created.'); await load(true);
  };
  const inviteFriend = async () => {
    const friend = friends.find((item) => item.username.toLowerCase() === inviteUsername.trim().replace(/^@/, '').toLowerCase());
    if (!friend || !inviteCollectionId) { setMessage('Choose a collection and enter the username of someone you follow.'); return; }
    const { error } = await supabase.from('memory_collection_members').insert({ collection_id: inviteCollectionId, user_id: friend.id, invited_by: userId, role: 'contributor' });
    setMessage(error ? error.message : `Invited @${friend.username}.`); if (!error) setInviteUsername('');
  };
  const openCollection = async (collection: Collection) => {
    setActiveCollection(collection);
    const { data: items, error } = await supabase.from('memory_collection_items').select('moment_id').eq('collection_id', collection.id).order('added_at', { ascending: false }).limit(100);
    if (error) { setMessage(error.message); return; }
    const ids = (items ?? []).map((row) => row.moment_id);
    if (!ids.length) { setCollectionMoments([]); return; }
    const { data } = await supabase.from('moments').select('*,moment_media(id,storage_path,media_type,mime_type,position)').in('id', ids).order('memory_date', { ascending: false });
    const rows = (data ?? []) as unknown as Moment[]; setCollectionMoments(rows);
    const media = await Promise.all(rows.flatMap((row) => row.moment_media).map(async (entry) => { const { data: result } = await supabase.storage.from('vybe-moments').createSignedUrl(entry.storage_path, 3600); return [entry.storage_path, result?.signedUrl ?? ''] as const; }));
    setUrls((current) => ({ ...current, ...Object.fromEntries(media) }));
  };
  const addToCollection = async () => {
    if (!selectedMoment || !collectionId) return;
    const { error } = await supabase.from('memory_collection_items').insert({ collection_id: collectionId, moment_id: selectedMoment.id, added_by: userId });
    setMessage(error ? error.message : 'Moment added to collection.'); if (!error) { setSelectedMoment(null); setCollectionId(''); }
  };
  const reactTo = async (item: Moment) => {
    const { data: existing } = await supabase.from('moment_reactions').select('moment_id').eq('moment_id', item.id).eq('user_id', userId!).maybeSingle();
    const result = existing ? await supabase.from('moment_reactions').delete().eq('moment_id', item.id).eq('user_id', userId!) : await supabase.from('moment_reactions').insert({ moment_id: item.id, user_id: userId, reaction: '❤️' });
    if (result.error) setMessage(result.error.message); else setMessage(existing ? 'Reaction removed.' : 'You reacted with ❤️.');
  };
  const shareRewind = async () => {
    if (!recap?.length) return;
    const text = `My VYBE memory rewind\n${recap.map((item) => `${readableDate(item.memory_date)} — ${item.caption || item.mood || item.category}`).join('\n')}`;
    try { await Share.share({ title: 'My VYBE memory rewind', message: text }); }
    catch { setMessage('Could not open the share sheet.'); }
  };
  const toggleComments = async (momentId: string) => {
    if (expandedComments === momentId) { setExpandedComments(''); return; }
    setExpandedComments(momentId);
    const { data, error } = await supabase.from('moment_comments').select('id,user_id,body,created_at').eq('moment_id', momentId).order('created_at', { ascending: true }).limit(100);
    if (error) { setMessage(error.message); return; }
    setComments((current) => ({ ...current, [momentId]: (data ?? []) as Comment[] }));
  };
  const addComment = async (momentId: string) => {
    if (!commentDraft.trim()) return;
    const { error } = await supabase.from('moment_comments').insert({ moment_id: momentId, user_id: userId, body: commentDraft.trim() });
    if (error) { setMessage(error.message); return; }
    const body = commentDraft.trim(); setCommentDraft(''); setComments((current) => ({ ...current, [momentId]: [...(current[momentId] ?? []), { id: `${Date.now()}`, user_id: userId!, body, created_at: new Date().toISOString() }] }));
  };

  const filtered = moments.filter((item) => {
    if (section === 'day' && !(item.user_id === userId && item.memory_date.slice(5) === today().slice(5) && item.memory_date < today())) return false;
    if (yearFilter !== 'all' && !item.memory_date.startsWith(yearFilter)) return false;
    if (filter === 'favourites' && !favourites.has(item.id)) return false;
    if (section === 'favourites' && favouriteCollectionFilter !== 'all' && favouriteGroupByMoment[item.id] !== favouriteCollectionFilter) return false;
    if (filter === 'text' && item.moment_media.length) return false;
    if (['image', 'video', 'audio'].includes(filter) && !item.moment_media.some((media) => media.media_type === filter)) return false;
    if (filter.startsWith('mood:') && item.mood !== filter.slice(5)) return false;
    return true;
  });
  const years = [...new Set(moments.map((item) => item.memory_date.slice(0, 4)))];

  const renderMoment = ({ item }: { item: Moment }) => <View style={styles.momentCard}><View style={styles.momentTop}><View style={{ flex: 1 }}><Text style={styles.date}>{readableDate(item.memory_date)}</Text>{item.location ? <Text style={styles.location}>⌖ {item.location}</Text> : null}{item.mood ? <Text style={styles.location}>{emojis[item.mood] ?? '💭'} {item.mood}</Text> : null}</View><Text style={styles.visibility}>{item.visibility}{item.profile_featured ? ' · profile' : ''}</Text></View>
    {item.moment_media.map((media) => { const uri = urls[media.storage_path]; return media.media_type === 'image' && uri ? <Image key={media.id} source={{ uri }} style={styles.memoryImage} resizeMode="cover" /> : media.media_type === 'video' && uri ? <VideoMomentControl key={media.id} uri={uri} /> : media.media_type === 'audio' && uri ? <AudioMomentControl key={media.id} uri={uri} /> : null; })}
    {item.caption ? <Text style={styles.caption}>{item.caption}</Text> : null}<View style={styles.actions}>{item.user_id !== userId && <Pressable onPress={() => void reactTo(item)} style={styles.action}><Text style={styles.actionText}>❤️ React</Text></Pressable>}<Pressable onPress={() => void toggleFavourite(item)} style={styles.action}><Text style={styles.actionText}>{favourites.has(item.id) ? '♥ Saved' : '♡ Save'}</Text></Pressable><Pressable onPress={() => void toggleComments(item.id)} style={styles.action}><Text style={styles.actionText}>Comments</Text></Pressable>{item.user_id === userId && <><Pressable onPress={() => setSelectedMoment(item)} style={styles.action}><Text style={styles.actionText}>Collection</Text></Pressable><Pressable onPress={() => openEdit(item)} style={styles.action}><Text style={styles.actionText}>Edit</Text></Pressable><Pressable onPress={() => void removeMoment(item)} style={styles.action}><Text style={[styles.actionText, { color: '#a64454' }]}>Delete</Text></Pressable></>}</View>{expandedComments === item.id && <View style={{ paddingHorizontal: 12, paddingBottom: 12 }}>{(comments[item.id] ?? []).map((comment) => <Text key={comment.id} style={styles.commentLine}>{comment.body}</Text>)}<View style={styles.inputRow}><TextInput value={commentDraft} onChangeText={setCommentDraft} placeholder="Add a comment" maxLength={1000} style={[styles.input, { flex: 1 }]} /><Pressable onPress={() => void addComment(item.id)} style={styles.primary}><Text style={styles.primaryText}>Send</Text></Pressable></View></View>}</View>;

  return <SafeAreaView style={styles.safe} edges={['top']}><View style={styles.pageHeader}><Text style={styles.brand}>VYBE <Text style={styles.brandAccent}>MOMENTS</Text></Text><Text style={styles.tagline}>Little moments, lasting memories.</Text></View>
    {!!message && <Pressable onPress={() => setMessage('')} style={styles.notice}><Text style={styles.noticeText}>{message}</Text></Pressable>}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>{sections.map((value) => <Pressable key={value} onPress={() => { setSection(value); setPage(0); setFilter('all'); }} style={[styles.tab, section === value && styles.tabActive]}><Text style={[styles.tabText, section === value && styles.tabTextActive]}>{sectionTitles[value]}</Text></Pressable>)}</ScrollView>
    {section === 'favourites' && <View style={[styles.panel, { marginTop: 2, marginBottom: 6 }]}><Text style={styles.kicker}>YOUR PRIVATE COLLECTIONS</Text><TextInput value={newFavouriteCollection} onChangeText={setNewFavouriteCollection} maxLength={60} placeholder="Collection for next saved moment" style={[styles.input, { marginTop: 8 }]} /><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>{['all', ...favouriteGroups].map((group) => <Pressable key={group} onPress={() => setFavouriteCollectionFilter(group)} style={[styles.tab, favouriteCollectionFilter === group && styles.tabActive]}><Text style={[styles.tabText, favouriteCollectionFilter === group && styles.tabTextActive]}>{group === 'all' ? 'All collections' : group}</Text></Pressable>)}</ScrollView></View>}
    {section === 'today' && <View style={styles.todayCard}><Text style={styles.kicker}>TODAY · {readableDate(today())}</Text><Text style={styles.todayTitle}>Make room for a moment.</Text><Text style={styles.subcopy}>Save a photo, a line, or a voice note from today.</Text><Pressable onPress={() => openCreate(today())} style={styles.lightButton}><Text style={styles.lightButtonText}>Capture today</Text></Pressable></View>}
    {section === 'collections' && <View style={styles.panel}><Text style={styles.kicker}>SHARED MEMORIES</Text><Text style={styles.panelTitle}>Keep a collection together</Text><View style={styles.inputRow}><TextInput value={collectionTitle} onChangeText={setCollectionTitle} placeholder="University, family, a trip…" style={[styles.input, { flex: 1 }]} /><Pressable onPress={() => void createCollection()} style={styles.primary}><Text style={styles.primaryText}>Create</Text></Pressable></View><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>{collections.filter((item) => item.owner_id === userId).map((item) => <Pressable key={item.id} onPress={() => setInviteCollectionId(item.id)} style={[styles.tab, inviteCollectionId === item.id && styles.tabActive]}><Text style={[styles.tabText, inviteCollectionId === item.id && styles.tabTextActive]}>{item.title}</Text></Pressable>)}</ScrollView><View style={styles.inputRow}><TextInput value={inviteUsername} onChangeText={setInviteUsername} placeholder="Friend username" style={[styles.input, { flex: 1 }]} /><Pressable onPress={() => void inviteFriend()} style={styles.primary}><Text style={styles.primaryText}>Invite</Text></Pressable></View><Text style={styles.subcopy}>Invite someone you follow to contribute. Tap a collection to open it.</Text>{collections.map((item) => <Pressable key={item.id} onPress={() => void openCollection(item)} style={styles.collection}><Text style={styles.collectionTitle}>{item.title}</Text><Text style={styles.collectionMeta}>{item.owner_id === userId ? 'Your collection' : 'Shared with you'} · tap to view memories</Text></Pressable>)}{activeCollection && <View style={{ marginTop: 12 }}><View style={styles.modalHeader}><Text style={styles.panelTitle}>{activeCollection.title}</Text><Pressable onPress={() => setActiveCollection(null)}><Text style={styles.filterText}>Close</Text></Pressable></View>{collectionMoments.map((item) => <View key={item.id} style={styles.collection}><Text style={styles.date}>{readableDate(item.memory_date)}</Text><Text style={styles.caption}>{item.caption || 'Media memory'}</Text>{item.moment_media.map((media) => media.media_type === 'image' && urls[media.storage_path] ? <Image key={media.id} source={{ uri: urls[media.storage_path] }} style={styles.recapImage} /> : null)}</View>)}{!collectionMoments.length && <Text style={styles.subcopy}>This collection is ready for its first memory.</Text>}</View>}</View>}
    {section === 'mood' && <View style={styles.panel}><Text style={styles.kicker}>MOOD OF THE DAY · PRIVATE BY DEFAULT</Text><View style={styles.moods}>{moods.map((value) => <Pressable key={value} onPress={() => setDailyMood(value)} style={[styles.moodChip, dailyMood === value && styles.tabActive]}><Text style={[styles.moodText, dailyMood === value && styles.tabTextActive]}>{emojis[value]} {value}</Text></Pressable>)}</View><TextInput value={moodNote} onChangeText={setMoodNote} placeholder="A few words about today (optional)" multiline style={[styles.input, styles.noteInput]} /><View style={styles.moods}>{(['private', 'followers'] as const).map((value) => <Pressable key={value} onPress={() => setMoodVisibility(value)} style={[styles.moodChip, moodVisibility === value && styles.tabActive]}><Text style={[styles.moodText, moodVisibility === value && styles.tabTextActive]}>{value === 'private' ? 'Private' : 'Share with followers'}</Text></Pressable>)}</View><Pressable onPress={() => void setMoodToday()} style={styles.primary}><Text style={styles.primaryText}>Save mood</Text></Pressable>{moodRows.slice(0, 30).map((item) => <View key={item.mood_date} style={styles.moodHistory}><Text style={styles.date}>{readableDate(item.mood_date)}</Text><Text style={styles.moodText}>{emojis[item.mood] ?? '💭'} {item.mood}</Text></View>)}</View>}
    {section === 'rewind' && <View style={styles.panel}><Text style={styles.kicker}>MEMORY REWIND</Text><Text style={styles.panelTitle}>Your moments, in a little reel.</Text><Text style={styles.subcopy}>Choose a real month from your memories to preview.</Text><View style={styles.moods}>{[...new Set(moments.map((item) => item.memory_date.slice(0, 7)))].map((period) => <Pressable key={period} onPress={() => setRecap(moments.filter((item) => item.memory_date.startsWith(period)))} style={styles.moodChip}><Text style={styles.moodText}>{new Date(`${period}-15T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</Text></Pressable>)}</View></View>}
    {section !== 'collections' && section !== 'mood' && section !== 'rewind' && <View style={styles.filterRow}><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>{['all', 'image', 'video', 'audio', 'text', 'favourites', ...moods.map((value) => `mood:${value}`)].map((value) => <Pressable key={value} onPress={() => setFilter(value)} style={[styles.filter, filter === value && styles.tabActive]}><Text style={[styles.filterText, filter === value && styles.tabTextActive]}>{value === 'image' ? 'Photos' : value === 'audio' ? 'Voice notes' : value === 'text' ? 'Text' : value === 'favourites' ? 'Favourites' : value.replace('mood:', '')}</Text></Pressable>)}</ScrollView></View>}
    {section !== 'collections' && section !== 'mood' && section !== 'rewind' && <View style={styles.filterRow}><Text style={styles.filterText}>Year:</Text><Pressable onPress={() => setYearFilter('all')} style={[styles.filter, yearFilter === 'all' && styles.tabActive]}><Text style={[styles.filterText, yearFilter === 'all' && styles.tabTextActive]}>All</Text></Pressable>{years.map((year) => <Pressable key={year} onPress={() => setYearFilter(year)} style={[styles.filter, yearFilter === year && styles.tabActive]}><Text style={[styles.filterText, yearFilter === year && styles.tabTextActive]}>{year}</Text></Pressable>)}</View>}
    {section === 'friends' && sharedMoods.length > 0 && <View style={styles.panel}><Text style={styles.kicker}>FOLLOWERS’ MOODS</Text>{sharedMoods.map((item, index) => <Text key={`${item.user_id}-${item.mood_date}-${index}`} style={styles.moodHistory}>{friends.find((friend) => friend.id === item.user_id)?.username || 'A friend'} · {emojis[item.mood] || '💭'} {item.mood} · {readableDate(item.mood_date)}</Text>)}</View>}{loading ? <ActivityIndicator color="#75538f" style={{ marginTop: 30 }} /> : section !== 'collections' && section !== 'mood' && section !== 'rewind' ? <FlatList data={filtered} keyExtractor={(item) => item.id} renderItem={renderMoment} contentContainerStyle={styles.list} refreshing={refreshing} onRefresh={() => void load(true)} onEndReachedThreshold={0.5} onEndReached={() => { if (hasMore) setPage((value) => value + 1); }} ListEmptyComponent={<View style={styles.empty}><Text style={styles.emptyIcon}>✧</Text><Text style={styles.emptyTitle}>{section === 'friends' ? 'No friends’ moments yet' : section === 'day' ? 'No memories from this date yet' : 'No moments here yet'}</Text><Text style={styles.subcopy}>Save a photo, a line, or a voice note. Your timeline will grow here.</Text></View>} ListFooterComponent={hasMore ? <ActivityIndicator color="#75538f" style={{ margin: 18 }} /> : undefined} /> : null}
    <Pressable accessibilityRole="button" onPress={() => openCreate()} style={styles.fab}><Text style={styles.fabText}>＋</Text></Pressable>
    <Modal transparent animationType="slide" visible={modal} onRequestClose={() => setModal(false)}><View style={styles.modalShade}><ScrollView style={styles.modalCard} contentContainerStyle={{ paddingBottom: 20 }}><View style={styles.modalHeader}><Text style={styles.panelTitle}>{editing ? 'Edit your moment' : 'Save a moment'}</Text><Pressable onPress={() => setModal(false)}><Text style={styles.close}>×</Text></Pressable></View><TextInput value={caption} onChangeText={setCaption} maxLength={5000} placeholder="What do you want to remember?" multiline style={[styles.input, styles.captionInput]} /><View style={styles.inputRow}><TextInput value={momentDate} onChangeText={setMomentDate} placeholder="YYYY-MM-DD" style={[styles.input, { flex: 1 }]} /><TextInput value={location} onChangeText={setLocation} placeholder="Location" style={[styles.input, { flex: 1 }]} /></View><TextInput value={tagsInput} onChangeText={setTagsInput} placeholder="Tags, comma-separated or use #hashtags" style={[styles.input, { marginTop: 10 }]} /><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.moods}>{moods.map((value) => <Pressable key={value} onPress={() => setMood(mood === value ? '' : value)} style={[styles.moodChip, mood === value && styles.tabActive]}><Text style={[styles.moodText, mood === value && styles.tabTextActive]}>{emojis[value]} {value}</Text></Pressable>)}</ScrollView><View style={styles.inputRow}><TextInput value={category} onChangeText={setCategory} placeholder="Category" style={[styles.input, { flex: 1 }]} /><View style={styles.visibilityRow}>{(['private', 'followers', 'public'] as const).map((value) => <Pressable key={value} onPress={() => setVisibility(value)} style={[styles.filter, visibility === value && styles.tabActive]}><Text style={[styles.filterText, visibility === value && styles.tabTextActive]}>{value}</Text></Pressable>)}</View></View>{visibility === 'public' && <Pressable onPress={() => setFeatured((value) => !value)} style={styles.checkbox}><Text>{featured ? '☑' : '□'} Show on my profile</Text></Pressable>}<View style={styles.inputRow}><Pressable onPress={() => void chooseMedia()} style={styles.mediaButton}><Text style={styles.actionText}>＋ Photos or videos</Text></Pressable><Pressable onPress={() => void toggleVoiceRecording()} style={[styles.mediaButton, recording && { backgroundColor: '#ffebee' }]}><Text style={styles.actionText}>{recording ? '■ Stop voice note' : '● Record voice note'}</Text></Pressable></View><Text style={styles.subcopy}>{assets.length} file{assets.length === 1 ? '' : 's'} selected · 120 MB max each</Text>{assets.map((asset, index) => <Text key={`${asset.uri}-${index}`} style={styles.assetText}>• {asset.fileName || asset.uri.split('/').pop()}</Text>)}{saving && <Text style={styles.subcopy}>Uploading {progress}%</Text>}<Pressable disabled={saving || recording} onPress={() => void saveMoment()} style={[styles.primary, { marginTop: 12 }]}><Text style={styles.primaryText}>{saving ? 'Saving…' : recording ? 'Stop recording before saving' : editing ? 'Save changes' : 'Save moment'}</Text></Pressable></ScrollView></View></Modal>
    <Modal transparent animationType="fade" visible={!!selectedMoment} onRequestClose={() => setSelectedMoment(null)}><View style={styles.modalShade}><View style={styles.smallModal}><Text style={styles.panelTitle}>Add to collection</Text>{collections.map((item) => <Pressable key={item.id} onPress={() => setCollectionId(item.id)} style={[styles.collection, collectionId === item.id && styles.collectionSelected]}><Text style={styles.collectionTitle}>{item.title}</Text></Pressable>)}<View style={styles.inputRow}><Pressable onPress={() => setSelectedMoment(null)} style={styles.filter}><Text style={styles.filterText}>Cancel</Text></Pressable><Pressable onPress={() => void addToCollection()} style={styles.primary}><Text style={styles.primaryText}>Add moment</Text></Pressable></View></View></View></Modal>
    <Modal transparent animationType="fade" visible={!!recap} onRequestClose={() => setRecap(null)}><View style={styles.modalShade}><View style={styles.smallModal}><View style={styles.modalHeader}><Text style={styles.panelTitle}>Your memory rewind</Text><View style={styles.inputRow}><Pressable onPress={() => void shareRewind()} style={styles.primary}><Text style={styles.primaryText}>Share</Text></Pressable><Pressable onPress={() => setRecap(null)}><Text style={styles.close}>×</Text></Pressable></View></View><ScrollView style={{ maxHeight: 500 }}>{(recap ?? []).map((item) => <View key={item.id} style={styles.collection}><Text style={styles.date}>{readableDate(item.memory_date)}</Text><Text style={styles.caption}>{item.caption || item.mood || item.category}</Text>{item.moment_media.map((media) => media.media_type === 'image' && urls[media.storage_path] ? <Image key={media.id} source={{ uri: urls[media.storage_path] }} style={styles.recapImage} /> : null)}</View>)}</ScrollView></View></View></Modal>
  </SafeAreaView>;
}

const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: '#f8f7fa' }, pageHeader: { paddingHorizontal: 17, paddingTop: 11, paddingBottom: 9 }, brand: { color: '#211a2c', fontSize: 24, fontWeight: '900', letterSpacing: 1 }, brandAccent: { color: '#8d62b2' }, tagline: { color: '#736b79', fontSize: 12, marginTop: 4 }, notice: { backgroundColor: '#f0e8f6', marginHorizontal: 14, marginVertical: 6, padding: 10, borderRadius: 12 }, noticeText: { color: '#59416b', fontSize: 12 }, tabs: { paddingHorizontal: 12, gap: 7, paddingVertical: 9 }, tab: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 18, backgroundColor: '#fff' }, tabActive: { backgroundColor: '#211a38' }, tabText: { color: '#625a69', fontSize: 11, fontWeight: '700', textTransform: 'capitalize' }, tabTextActive: { color: '#fff' }, todayCard: { backgroundColor: '#f3ecf9', marginHorizontal: 14, padding: 17, borderRadius: 20 }, kicker: { color: '#8a6ca3', fontSize: 10, fontWeight: '900', letterSpacing: 1.3 }, todayTitle: { color: '#211a2c', fontSize: 21, fontWeight: '800', marginTop: 8 }, subcopy: { color: '#716a77', fontSize: 12, lineHeight: 17, marginTop: 5 }, lightButton: { alignSelf: 'flex-start', backgroundColor: '#fff', borderRadius: 11, paddingHorizontal: 13, paddingVertical: 9, marginTop: 12 }, lightButtonText: { color: '#674b80', fontWeight: '800', fontSize: 12 }, panel: { backgroundColor: '#fff', borderRadius: 18, margin: 14, padding: 16, borderWidth: 1, borderColor: '#eeeaf1' }, panelTitle: { color: '#211a2c', fontSize: 19, fontWeight: '800', marginTop: 3 }, inputRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 10 }, input: { borderWidth: 1, borderColor: '#e8e3eb', backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 11, paddingVertical: 10, fontSize: 13, color: '#292330' }, primary: { backgroundColor: '#211a38', borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, alignItems: 'center', justifyContent: 'center' }, primaryText: { color: '#fff', fontSize: 12, fontWeight: '800' }, collection: { backgroundColor: '#faf8fb', borderRadius: 12, padding: 12, marginTop: 9 }, collectionTitle: { color: '#2b2430', fontSize: 13, fontWeight: '800' }, collectionMeta: { color: '#7a7380', fontSize: 10, marginTop: 4 }, collectionSelected: { borderWidth: 2, borderColor: '#8d62b2' }, moods: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 12 }, moodChip: { backgroundColor: '#f6f3f7', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 8 }, moodText: { color: '#51485a', fontSize: 11, textTransform: 'capitalize', fontWeight: '700' }, noteInput: { minHeight: 68, marginTop: 12, textAlignVertical: 'top' }, moodHistory: { borderTopWidth: 1, borderColor: '#f0edf2', marginTop: 10, paddingTop: 9, flexDirection: 'row', justifyContent: 'space-between' }, filterRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13, gap: 7, paddingVertical: 6 }, filter: { backgroundColor: '#fff', borderRadius: 13, paddingHorizontal: 10, paddingVertical: 7 }, filterText: { color: '#625a69', fontSize: 10, fontWeight: '700', textTransform: 'capitalize' }, list: { paddingHorizontal: 13, paddingTop: 7, paddingBottom: 100, gap: 12 }, momentCard: { backgroundColor: '#fff', borderRadius: 18, borderWidth: 1, borderColor: '#eeeaf1', overflow: 'hidden' }, momentTop: { flexDirection: 'row', gap: 7, padding: 13, alignItems: 'flex-start' }, date: { color: '#85689b', fontSize: 11, fontWeight: '800' }, location: { color: '#7b7480', fontSize: 10, marginTop: 4 }, visibility: { backgroundColor: '#f5f1f7', color: '#6c5b7a', fontSize: 9, fontWeight: '800', textTransform: 'capitalize', overflow: 'hidden', borderRadius: 10, paddingHorizontal: 7, paddingVertical: 5 }, memoryImage: { width: '100%', height: 240, backgroundColor: '#f4f0f5' }, memoryVideo: { width: '100%', height: 260, backgroundColor: '#16131b' }, mediaLink: { color: '#655271', backgroundColor: '#f5f1f7', padding: 17, fontSize: 12 }, commentLine: { color: '#51485a', fontSize: 12, marginTop: 8 }, caption: { color: '#403845', fontSize: 13, lineHeight: 20, paddingHorizontal: 13, paddingVertical: 10 }, actions: { flexDirection: 'row', gap: 6, borderTopWidth: 1, borderColor: '#f0edf2', padding: 9, flexWrap: 'wrap' }, action: { paddingHorizontal: 9, paddingVertical: 7, backgroundColor: '#faf8fb', borderRadius: 9 }, actionText: { color: '#5e5368', fontSize: 10, fontWeight: '800' }, empty: { margin: 18, padding: 22, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center' }, emptyIcon: { color: '#ad90c4', fontSize: 28 }, emptyTitle: { color: '#28212f', fontSize: 15, fontWeight: '800', marginTop: 8 }, fab: { position: 'absolute', right: 18, bottom: 17, width: 55, height: 55, borderRadius: 28, backgroundColor: '#211a38', alignItems: 'center', justifyContent: 'center', elevation: 5 }, fabText: { color: '#fff', fontSize: 28, lineHeight: 32 }, modalShade: { flex: 1, backgroundColor: 'rgba(18,14,23,.55)', justifyContent: 'center', padding: 14 }, modalCard: { maxHeight: '94%', backgroundColor: '#fff', borderRadius: 22, padding: 16 }, smallModal: { maxHeight: '85%', backgroundColor: '#fff', borderRadius: 20, padding: 16 }, modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, close: { color: '#53485e', fontSize: 28, paddingHorizontal: 6 }, captionInput: { minHeight: 95, textAlignVertical: 'top', marginTop: 12 }, visibilityRow: { flex: 1, flexDirection: 'row', gap: 3, justifyContent: 'space-between' }, checkbox: { marginTop: 8, padding: 7 }, mediaButton: { alignSelf: 'flex-start', borderWidth: 1, borderColor: '#e7e0ec', padding: 11, borderRadius: 12, marginTop: 12 }, assetText: { fontSize: 11, color: '#625a69', marginTop: 4 }, recapImage: { height: 170, width: '100%', borderRadius: 10, marginTop: 8 } });
