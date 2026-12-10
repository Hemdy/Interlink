import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import {
  communityPosts,
  getDb,
  mentorReels,
  postBookmarks,
  postComments,
  postLikes,
  resources,
  users,
} from "@interlink/database";
import type { CommunityPostType, ResourceType } from "@interlink/types";
import { resolvePublicAssetUrl } from "@/lib/storage/assets";

export interface CommunityPostCommentItem {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorImage: string | null;
  content: string;
  createdAt: string;
}

export interface CommunityPostItem {
  id: string;
  authorId: string;
  authorName: string;
  authorImage: string | null;
  postType: CommunityPostType;
  topic: string;
  title: string | null;
  body: string;
  mediaUrl: string | null;
  mediaType: "image" | "video" | "document" | null;
  externalLink: string | null;
  likesCount: number;
  commentsCount: number;
  viewerHasLiked: boolean;
  viewerHasBookmarked: boolean;
  comments: CommunityPostCommentItem[];
  createdAt: string;
}

interface RawCommunityPostRow {
  id: string;
  authorId: string;
  authorFirstName: string;
  authorLastName: string;
  authorImage: string | null;
  postType: CommunityPostType;
  topic: string;
  title: string | null;
  body: string;
  mediaUrl: string | null;
  mediaType: string | null;
  externalLink: string | null;
  likesCount: number;
  commentsCount: number;
  createdAt: Date;
}

async function hydrateCommunityPosts(
  postRows: RawCommunityPostRow[],
  viewerUserId?: string | null,
): Promise<CommunityPostItem[]> {
  if (postRows.length === 0) return [];
  const db = getDb();
  const postIds = postRows.map((p) => p.id);

  const [commentRows, viewerLikes, viewerBookmarks] = await Promise.all([
    db
      .select({
        id: postComments.id,
        postId: postComments.postId,
        authorId: postComments.authorId,
        authorFirstName: users.firstName,
        authorLastName: users.lastName,
        authorImage: users.profileImage,
        content: postComments.content,
        createdAt: postComments.createdAt,
      })
      .from(postComments)
      .innerJoin(users, eq(postComments.authorId, users.id))
      .where(inArray(postComments.postId, postIds))
      .orderBy(asc(postComments.createdAt)),
    viewerUserId
      ? db
          .select({ postId: postLikes.postId })
          .from(postLikes)
          .where(and(eq(postLikes.userId, viewerUserId), inArray(postLikes.postId, postIds)))
      : Promise.resolve([]),
    viewerUserId
      ? db
          .select({ postId: postBookmarks.postId })
          .from(postBookmarks)
          .where(
            and(eq(postBookmarks.userId, viewerUserId), inArray(postBookmarks.postId, postIds)),
          )
      : Promise.resolve([]),
  ]);

  const likedPostIds = new Set(viewerLikes.map((l) => l.postId));
  const bookmarkedPostIds = new Set(viewerBookmarks.map((b) => b.postId));
  const commentsByPost = new Map<string, CommunityPostCommentItem[]>();

  for (const row of commentRows) {
    const existing = commentsByPost.get(row.postId) ?? [];
    existing.push({
      id: row.id,
      postId: row.postId,
      authorId: row.authorId,
      authorName: `${row.authorFirstName} ${row.authorLastName}`.trim(),
      authorImage: row.authorImage,
      content: row.content,
      createdAt: row.createdAt.toISOString(),
    });
    commentsByPost.set(row.postId, existing);
  }

  return Promise.all(
    postRows.map(async (row) => ({
      id: row.id,
      authorId: row.authorId,
      authorName: `${row.authorFirstName} ${row.authorLastName}`.trim(),
      authorImage: row.authorImage,
      postType: row.postType,
      topic: row.topic,
      title: row.title,
      body: row.body,
      mediaUrl: await resolvePublicAssetUrl(row.mediaUrl),
      mediaType:
        row.mediaType === "image" ||
        row.mediaType === "video" ||
        row.mediaType === "document"
          ? row.mediaType
          : null,
      externalLink: row.externalLink,
      likesCount: row.likesCount,
      commentsCount: row.commentsCount,
      viewerHasLiked: likedPostIds.has(row.id),
      viewerHasBookmarked: bookmarkedPostIds.has(row.id),
      comments: commentsByPost.get(row.id) ?? [],
      createdAt: row.createdAt.toISOString(),
    })),
  );
}

const COMMUNITY_POST_SELECT = {
  id: communityPosts.id,
  authorId: communityPosts.authorId,
  authorFirstName: users.firstName,
  authorLastName: users.lastName,
  authorImage: users.profileImage,
  postType: communityPosts.postType,
  topic: communityPosts.topic,
  title: communityPosts.title,
  body: communityPosts.body,
  mediaUrl: communityPosts.mediaUrl,
  mediaType: communityPosts.mediaType,
  externalLink: communityPosts.externalLink,
  likesCount: communityPosts.likesCount,
  commentsCount: communityPosts.commentsCount,
  createdAt: communityPosts.createdAt,
};

export async function listPublicCommunityPosts(
  viewerUserId?: string | null,
  limit = 30,
): Promise<CommunityPostItem[]> {
  const db = getDb();
  const postRows = await db
    .select(COMMUNITY_POST_SELECT)
    .from(communityPosts)
    .innerJoin(users, eq(communityPosts.authorId, users.id))
    .where(eq(communityPosts.isPublished, true))
    .orderBy(desc(communityPosts.createdAt))
    .limit(limit);

  return hydrateCommunityPosts(postRows, viewerUserId);
}

export interface UserPublishedArticleItem {
  id: string;
  title: string;
  description: string;
  resourceType: ResourceType;
  externalUrl: string;
  category: string | null;
  createdAt: string;
}

export interface UserPublishedReelItem {
  id: string;
  title: string;
  summary: string;
  topicTag: string;
  careerPath: string;
  durationLabel: string;
  videoUrl: string;
  posterImageUrl: string | null;
  createdAt: string;
}

export async function listUserPublishedContent(userId: string): Promise<{
  posts: CommunityPostItem[];
  videos: UserPublishedReelItem[];
  articles: UserPublishedArticleItem[];
}> {
  const db = getDb();

  const [postRows, reelRows, articleRows] = await Promise.all([
    db
      .select(COMMUNITY_POST_SELECT)
      .from(communityPosts)
      .innerJoin(users, eq(communityPosts.authorId, users.id))
      .where(and(eq(communityPosts.authorId, userId), eq(communityPosts.isPublished, true)))
      .orderBy(desc(communityPosts.createdAt))
      .limit(60),
    db
      .select({
        id: mentorReels.id,
        title: mentorReels.title,
        summary: mentorReels.summary,
        topicTag: mentorReels.topicTag,
        careerPath: mentorReels.careerPath,
        durationLabel: mentorReels.durationLabel,
        videoUrl: mentorReels.videoUrl,
        posterImageUrl: mentorReels.posterImageUrl,
        createdAt: mentorReels.createdAt,
      })
      .from(mentorReels)
      .where(and(eq(mentorReels.mentorId, userId), eq(mentorReels.isPublished, true)))
      .orderBy(desc(mentorReels.createdAt))
      .limit(30),
    db
      .select({
        id: resources.id,
        title: resources.title,
        description: resources.description,
        resourceType: resources.resourceType,
        externalUrl: resources.externalUrl,
        category: resources.category,
        createdAt: resources.createdAt,
      })
      .from(resources)
      .where(and(eq(resources.createdBy, userId), isNull(resources.mentorshipId)))
      .orderBy(desc(resources.createdAt))
      .limit(40),
  ]);

  const hydratedPosts = await hydrateCommunityPosts(postRows, userId);

  const resolvedVideos = await Promise.all(
    reelRows.map(async (r) => ({
      ...r,
      videoUrl: (await resolvePublicAssetUrl(r.videoUrl)) ?? r.videoUrl,
      posterImageUrl: await resolvePublicAssetUrl(r.posterImageUrl),
      createdAt: r.createdAt.toISOString(),
    })),
  );

  return {
    posts: hydratedPosts,
    videos: resolvedVideos,
    articles: articleRows.map((a) => ({
      ...a,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

export async function listViewerLikedAndSavedPosts(userId: string): Promise<{
  likedPosts: CommunityPostItem[];
  savedPosts: CommunityPostItem[];
}> {
  const db = getDb();

  const [likedOrderRows, savedOrderRows] = await Promise.all([
    db
      .select({ postId: postLikes.postId, createdAt: postLikes.createdAt })
      .from(postLikes)
      .where(eq(postLikes.userId, userId))
      .orderBy(desc(postLikes.createdAt))
      .limit(60),
    db
      .select({ postId: postBookmarks.postId, createdAt: postBookmarks.createdAt })
      .from(postBookmarks)
      .where(eq(postBookmarks.userId, userId))
      .orderBy(desc(postBookmarks.createdAt))
      .limit(60),
  ]);

  const allIds = Array.from(
    new Set([
      ...likedOrderRows.map((r) => r.postId),
      ...savedOrderRows.map((r) => r.postId),
    ]),
  );

  if (allIds.length === 0) {
    return { likedPosts: [], savedPosts: [] };
  }

  const rawRows = await db
    .select(COMMUNITY_POST_SELECT)
    .from(communityPosts)
    .innerJoin(users, eq(communityPosts.authorId, users.id))
    .where(and(eq(communityPosts.isPublished, true), inArray(communityPosts.id, allIds)));

  const hydrated = await hydrateCommunityPosts(rawRows, userId);
  const byId = new Map(hydrated.map((p) => [p.id, p]));

  return {
    likedPosts: likedOrderRows
      .map((r) => byId.get(r.postId))
      .filter((p): p is CommunityPostItem => Boolean(p)),
    savedPosts: savedOrderRows
      .map((r) => byId.get(r.postId))
      .filter((p): p is CommunityPostItem => Boolean(p)),
  };
}
