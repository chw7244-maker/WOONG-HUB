import { integer, sqliteTable, text, primaryKey, index } from 'drizzle-orm/sqlite-core';

export const hubDocuments = sqliteTable('hub_documents', {
  userId: text('user_id').primaryKey(),
  revision: integer('revision').notNull(),
  data: text('data').notNull(),
  mutationId: text('mutation_id').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const newsArticles=sqliteTable('news_articles',{
  id:text('id').primaryKey(),title:text('title').notNull(),url:text('url').notNull().unique(),
  sourceName:text('source_name').notNull(),sourceUrl:text('source_url').notNull(),
  description:text('description').notNull(),publishedAt:text('published_at').notNull(),
  firstSeenAt:text('first_seen_at').notNull(),lastSeenAt:text('last_seen_at').notNull(),
  categories:text('categories').notNull(),language:text('language').notNull(),
},table=>[index('news_published_idx').on(table.publishedAt,table.id)]);
export const newsUserStates=sqliteTable('news_user_states',{
  userId:text('user_id').notNull(),articleId:text('article_id').notNull().references(()=>newsArticles.id),
  isRead:integer('is_read').notNull().default(0),isSaved:integer('is_saved').notNull().default(0),isHidden:integer('is_hidden').notNull().default(0),updatedAt:text('updated_at').notNull(),
},table=>[primaryKey({columns:[table.userId,table.articleId]})]);
export const newsSync=sqliteTable('news_sync',{
  key:text('key').primaryKey(),startedAt:text('started_at'),finishedAt:text('finished_at'),lastSuccessAt:text('last_success_at'),
  leaseUntil:integer('lease_until').notNull().default(0),count:integer('count').notNull().default(0),sources:text('sources').notNull().default('[]'),
});
export const newsPreferences = sqliteTable('news_preferences', {
  userId: text('user_id').primaryKey(),
  revision: integer('revision').notNull(),
  topics: text('topics').notNull(),
  sourcePreferences: text('source_preferences').notNull().default('[]'),
});

export const dailyBriefings = sqliteTable('daily_briefings', {
  day: text('day').notNull(),
  edition: text('edition').notNull(),
  document: text('document').notNull(),
  publishedAt: text('published_at').notNull(),
}, table => [primaryKey({ columns: [table.day, table.edition] })]);

export const newsBriefingUploads = sqliteTable('news_briefing_uploads', {
  userId: text('user_id').notNull(),
  day: text('day').notNull(),
  document: text('document').notNull(),
  createdAt: text('created_at').notNull(),
}, table => [primaryKey({ columns: [table.userId, table.day] })]);

// Site-wide published editorial content, separate from visitor CSV uploads.
export const newsBriefingAutomated = sqliteTable('news_briefing_automated', {
  day: text('day').notNull().primaryKey(),
  document: text('document').notNull(),
  createdAt: text('created_at').notNull(),
});

// Shared snapshot is only exposed inside the existing owner-private Site.
export const notionCalendarSnapshots=sqliteTable('notion_calendar_snapshots',{
  key:text('key').primaryKey(),revision:integer('revision').notNull(),data:text('data').notNull(),mutationId:text('mutation_id').notNull(),updatedAt:text('updated_at').notNull(),
});

// Spotify credentials are encrypted with a runtime-only key, never in HUB backups.
export const spotifyConnections=sqliteTable('spotify_connections',{
  userId:text('user_id').primaryKey(),accountId:text('account_id').notNull(),spotifyUserId:text('spotify_user_id').notNull(),displayName:text('display_name').notNull(),
  accessCipher:text('access_cipher').notNull(),refreshCipher:text('refresh_cipher').notNull(),expiresAt:integer('expires_at').notNull(),scopes:text('scopes').notNull(),
  version:integer('version').notNull(),refreshLockUntil:integer('refresh_lock_until').notNull().default(0),blockedUntil:integer('blocked_until').notNull().default(0),updatedAt:text('updated_at').notNull(),
});
export const spotifyOauthStates=sqliteTable('spotify_oauth_states',{
  stateHash:text('state_hash').primaryKey(),userId:text('user_id').notNull(),browserHash:text('browser_hash').notNull(),scopes:text('scopes').notNull(),
  connectionVersion:integer('connection_version').notNull(),expiresAt:integer('expires_at').notNull(),
});
export const spotifyMutations=sqliteTable('spotify_mutations',{
  userId:text('user_id').notNull(),requestId:text('request_id').notNull(),operationHash:text('operation_hash').notNull(),status:text('status').notNull(),response:text('response').notNull(),expiresAt:integer('expires_at').notNull(),
},table=>[primaryKey({columns:[table.userId,table.requestId]})]);

export const steamUserSettings=sqliteTable('steam_user_settings',{
  userId:text('user_id').primaryKey(),apiKeyCipher:text('api_key_cipher').notNull().default(''),keyRevision:text('key_revision').notNull(),activeSteamId:text('active_steam_id').notNull().default(''),updatedAt:text('updated_at').notNull(),
});
export const steamAccountLinks=sqliteTable('steam_account_links',{
  userId:text('user_id').notNull(),steamId:text('steam_id').notNull(),linkVersion:text('link_version').notNull(),name:text('name').notNull(),avatarUrl:text('avatar_url').notNull().default(''),connectedAt:text('connected_at').notNull(),
  ownedJson:text('owned_json').notNull().default('[]'),recentJson:text('recent_json').notNull().default('[]'),ownedAt:text('owned_at').notNull().default(''),recentAt:text('recent_at').notNull().default(''),syncError:text('sync_error').notNull().default(''),recentError:text('recent_error').notNull().default(''),lastAttempt:integer('last_attempt').notNull().default(0),retryAt:integer('retry_at').notNull().default(0),syncToken:text('sync_token').notNull().default(''),leaseUntil:integer('lease_until').notNull().default(0),
},table=>[primaryKey({columns:[table.userId,table.steamId]})]);
export const steamOpenidStates=sqliteTable('steam_openid_states',{
  stateHash:text('state_hash').primaryKey(),userId:text('user_id').notNull(),browserHash:text('browser_hash').notNull(),returnTo:text('return_to').notNull(),expiresAt:integer('expires_at').notNull(),
});
export const steamOpenidNonces=sqliteTable('steam_openid_nonces',{
  nonceHash:text('nonce_hash').primaryKey(),expiresAt:integer('expires_at').notNull(),
});

/** No longer used: the M23 playlist feature was removed (2026-11-25). The table stays so the saved track lists are not
 * dropped by a migration; remove it with its own migration once that data may go. */
export const musicDeviceLibraries=sqliteTable('music_device_libraries',{
  userId:text('user_id').primaryKey(),
  name:text('name').notNull(),
  suffix:text('suffix').notNull(),
  tracks:text('tracks').notNull(),
  trackCount:integer('track_count').notNull(),
  importedAt:text('imported_at').notNull(),
});

/** 내 음원 라이브러리: tags read from a PC music folder (gzip JSON), one per HUB user. */
export const musicLocalLibraries=sqliteTable('music_local_libraries',{
  userId:text('user_id').primaryKey(),
  folder:text('folder').notNull(),
  data:text('data').notNull(),
  trackCount:integer('track_count').notNull(),
  scannedAt:text('scanned_at').notNull(),
});
/** Album cover thumbnails (JPEG, base64), addressed by a hash of their bytes so a cover is stored once. */
export const musicLocalCovers=sqliteTable('music_local_covers',{
  userId:text('user_id').notNull(),
  id:text('id').notNull(),
  data:text('data').notNull(),
  createdAt:text('created_at').notNull(),
},table=>[primaryKey({columns:[table.userId,table.id]})]);

export const xboxHistorySnapshots = sqliteTable('xbox_history_snapshots', {
  userId:text('user_id').primaryKey(),
  snapshot:text('snapshot').notNull(),
  checkedAt:text('checked_at').notNull(),
});

export const footballSnapshots = sqliteTable('football_snapshots', {
  source: text('source').primaryKey(),
  checkedAt: text('checked_at').notNull(),
  items: text('items').notNull(),
});

/** Summary of the owner's Spotify extended streaming history for the music tab's 결산 view. The raw export is never stored. */
export const listeningSummaries = sqliteTable('listening_summaries', {
  userId: text('user_id').primaryKey(),
  summary: text('summary').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// Spotify track id → cover image URL found through oEmbed. Public catalogue data, shared by every account.
export const listeningCovers = sqliteTable('listening_covers', {
  trackId: text('track_id').primaryKey(),
  url: text('url').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// 관심 상품: the owner's wished-for items, one price per day, and when the daily price check last ran.
export const wishItems=sqliteTable('wish_items',{
  userId:text('user_id').notNull(),id:text('id').notNull(),title:text('title').notNull(),url:text('url').notNull(),shop:text('shop').notNull(),
  category:text('category').notNull(),status:text('status').notNull(),favorite:integer('favorite').notNull().default(0),targetPrice:integer('target_price'),
  memo:text('memo').notNull(),price:integer('price'),priceSource:text('price_source').notNull().default(''),imageUrl:text('image_url').notNull(),
  hasImage:integer('has_image').notNull().default(0),checkedAt:text('checked_at').notNull().default(''),checkError:text('check_error').notNull().default(''),
  boughtAt:text('bought_at').notNull().default(''),createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull(),
},table=>[primaryKey({columns:[table.userId,table.id]})]);
export const wishPrices=sqliteTable('wish_prices',{
  userId:text('user_id').notNull(),itemId:text('item_id').notNull(),day:text('day').notNull(),price:integer('price').notNull(),source:text('source').notNull(),recordedAt:text('recorded_at').notNull(),
},table=>[primaryKey({columns:[table.userId,table.itemId,table.day]})]);
export const wishSync=sqliteTable('wish_sync',{
  userId:text('user_id').primaryKey(),leaseUntil:integer('lease_until').notNull().default(0),lastRunAt:text('last_run_at').notNull().default(''),
});
