import {sqliteTable,text,integer,index,uniqueIndex} from 'drizzle-orm/sqlite-core';
import {sql} from 'drizzle-orm';
export const smsGroups=sqliteTable('bl_sms_groups',{id:text('id').primaryKey(),name:text('name').notNull(),skipDocuments:integer('skip_documents').notNull().default(1),archived:integer('archived').notNull().default(0),creator:text('creator').notNull(),created:text('created').notNull()});
export const smsGroupMembers=sqliteTable('bl_sms_group_members',{groupId:text('group_id').notNull().references(()=>smsGroups.id),phone:text('phone').notNull(),name:text('name').notNull(),created:text('created').notNull()},t=>[uniqueIndex('bl_sms_group_phone').on(t.groupId,t.phone),index('bl_sms_member_phone').on(t.phone)]);
export const phoneClaims=sqliteTable('bl_phone_claims',{phone:text('phone').primaryKey(),owner:text('owner').notNull(),verified:text('verified').notNull(),method:text('method').notNull(),expires:integer('expires').notNull()});
export const phoneChallenges=sqliteTable('bl_phone_challenges',{id:text('id').primaryKey(),owner:text('owner').notNull(),phone:text('phone').notNull(),hash:text('hash').notNull(),attempts:integer('attempts').notNull().default(0),expires:integer('expires').notNull(),created:integer('created').notNull(),status:text('status').notNull().default('sending')},t=>[index('bl_phone_challenge_owner').on(t.owner,t.created),index('bl_phone_challenge_phone').on(t.phone,t.created)]);
export const smsCampaigns=sqliteTable('bl_sms_campaigns',{id:text('id').primaryKey(),actor:text('actor').notNull(),connection:text('connection').notNull(),device:text('device').notNull(),deviceName:text('device_name').notNull(),fallbackDevice:text('fallback_device'),fallbackName:text('fallback_name'),message:text('message').notNull(),fingerprint:text('fingerprint').notNull(),groupId:text('group_id'),kind:text('kind').notNull().default('invitation'),skipTelegram:integer('skip_telegram').notNull().default(0),intervalSeconds:integer('interval_seconds').notNull().default(2),created:text('created').notNull()});
export const smsRecipients=sqliteTable('bl_sms_recipients',{id:text('id').primaryKey(),campaign:text('campaign').notNull().references(()=>smsCampaigns.id),phone:text('phone').notNull(),name:text('name').notNull(),message:text('message').notNull(),status:text('status').notNull().default('pending'),device:text('device'),deviceName:text('device_name'),remoteId:text('remote_id'),error:text('error'),inviteHash:text('invite_hash').notNull().unique(),inviteExpires:text('invite_expires').notNull(),claimedBy:text('claimed_by'),created:text('created').notNull(),updated:text('updated').notNull()},t=>[index('bl_sms_campaign_status').on(t.campaign,t.status),uniqueIndex('bl_sms_campaign_phone').on(t.campaign,t.phone)]);
export const googleUsers=sqliteTable('bl_google_users',{
 subject:text('subject').primaryKey(),id:text('id').notNull().unique(),email:text('email').notNull().unique(),created:text('created').notNull(),
});
export const authSessions=sqliteTable('bl_auth_sessions',{
 tokenHash:text('token_hash').primaryKey(),userId:text('user_id').notNull().references(()=>googleUsers.id),expires:integer('expires').notNull(),created:text('created').notNull(),
},t=>[index('bl_auth_session_expiry').on(t.expires)]);
export const oauthFlows=sqliteTable('bl_oauth_flows',{
 stateHash:text('state_hash').primaryKey(),verifier:text('verifier').notNull(),nonce:text('nonce').notNull(),expires:integer('expires').notNull(),purpose:text('purpose').notNull().default('login'),owner:text('owner'),
},t=>[index('bl_oauth_flow_expiry').on(t.expires)]);
export const companies=sqliteTable('bl_companies',{id:text('id').primaryKey(),email:text('email').notNull(),name:text('name').notNull(),registration:text('registration').notNull(),phone:text('phone').notNull(),phoneVerified:text('phone_verified'),website:text('website'),socialLinks:text('social_links').notNull().default('[]'),status:text('status').notNull().default('pending'),deletedAt:text('deleted_at'),deletedStatus:text('deleted_status'),reason:text('reason'),created:text('created').notNull(),reviewed:text('reviewed')},t=>[uniqueIndex('bl_company_email').on(t.email),uniqueIndex('bl_company_registration').on(t.registration),uniqueIndex('bl_company_verified_phone').on(t.phone).where(sql`${t.phoneVerified} IS NOT NULL`)]);
export const companyVerification = sqliteTable('bl_company_verification', {
  company: text('company').primaryKey().references(() => companies.id),
  code: text('code').notNull().unique(),
  telegramSender: text('telegram_sender').unique(),
  received: text('received'),
});
export const telegramDeliveries = sqliteTable('bl_telegram_deliveries', {
  id: text('id').primaryKey(),
  company: text('company').notNull().references(() => companies.id),
});
export const settings = sqliteTable('bl_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});
export const companyAdmin = sqliteTable('bl_company_admin', {
 company:text('company').primaryKey().references(()=>companies.id),
 note:text('note').notNull().default(''),
 participant:integer('participant').notNull().default(0),
 entryLimit:integer('entry_limit').notNull().default(50),
 updated:text('updated').notNull(),
});
export const workers=sqliteTable('bl_workers',{id:text('id').primaryKey(),name:text('name').notNull(),normalName:text('normal_name').notNull(),birthday:text('birthday').notNull(),phone:text('phone').notNull(),identityKey:text('identity_key').notNull(),deleted:integer('deleted').notNull().default(0),creator:text('creator').notNull(),created:text('created').notNull()},t=>[uniqueIndex('bl_worker_identity').on(t.identityKey),index('bl_worker_name').on(t.normalName)]);
export const entries=sqliteTable('bl_entries',{id:text('id').primaryKey(),worker:text('worker').notNull(),company:text('company').notNull(),title:text('title').notNull(),description:text('description').notNull(),eventDate:text('event_date').notNull(),kind:text('kind').notNull(),status:text('status').notNull().default('pending'),urgent:integer('urgent').notNull().default(0),urgentReason:text('urgent_reason'),urgentUntil:text('urgent_until'),moderationReason:text('moderation_reason'),created:text('created').notNull(),approved:text('approved'),reviewed:text('reviewed')},t=>[index('bl_entry_worker').on(t.worker,t.status),index('bl_entry_company').on(t.company,t.status),index('bl_entry_approved').on(t.approved)]);
export const contacts=sqliteTable('bl_contacts',{id:text('id').primaryKey(),company:text('company').notNull(),sourceKey:text('source_key').notNull(),source:text('source').notNull(),name:text('name').notNull(),normalName:text('normal_name').notNull().default(''),phone:text('phone').notNull().default(''),birthday:text('birthday'),created:text('created').notNull(),updated:text('updated').notNull(),googleName:text('google_name'),googlePhone:text('google_phone'),googleBirthday:text('google_birthday')},t=>[uniqueIndex('bl_contact_source').on(t.company,t.sourceKey)]);
export const settlements = sqliteTable('bl_settlements', {
  id: text('id').primaryKey(),
  entry: text('entry').notNull().references(() => entries.id),
  message: text('message').notNull(),
  status: text('status').notNull().default('pending'),
  created: text('created').notNull(),
  reviewed: text('reviewed'),
  comment: text('comment'),
}, t => [
  index('bl_settlement_entry').on(t.entry, t.created),
  uniqueIndex('bl_settlement_open').on(t.entry).where(sql`${t.status} IN ('pending','accepted')`),
]);
export const acquaintances = sqliteTable('bl_acquaintances', {
  worker: text('worker').notNull().references(() => workers.id),
  company: text('company').notNull().references(() => companies.id),
  created: text('created').notNull(),
}, t => [uniqueIndex('bl_acquaintance_company').on(t.worker,t.company)]);
export const materials=sqliteTable('bl_materials',{photoWorker:text('photo_worker').unique(),id:text('id').primaryKey(),entry:text('entry').notNull(),company:text('company').notNull(),name:text('name').notNull(),type:text('type').notNull(),size:integer('size').notNull(),hash:text('hash').notNull(),created:text('created').notNull()});
export const notifications=sqliteTable('bl_notifications',{id:text('id').primaryKey(),company:text('company').notNull(),kind:text('kind').notNull(),title:text('title').notNull(),body:text('body').notNull(),read:integer('read').notNull().default(0),created:text('created').notNull()});
export const digests=sqliteTable('bl_digests',{id:text('id').primaryKey(),company:text('company').notNull(),day:text('day').notNull(),recipient:text('recipient').notNull(),count:integer('count').notNull(),urgentCount:integer('urgent_count').notNull(),entryIds:text('entry_ids').notNull(),emailStatus:text('email_status').notNull().default('pending'),messageId:text('message_id'),claimed:text('claimed'),sent:text('sent'),error:text('error'),created:text('created').notNull()},t=>[uniqueIndex('bl_digest_day').on(t.company,t.day)]);
export const runs=sqliteTable('bl_digest_runs',{day:text('day').primaryKey(),entries:integer('entries').notNull(),companies:integer('companies').notNull(),created:text('created').notNull()});
export const limits=sqliteTable('bl_limits',{id:text('id').primaryKey(),count:integer('count').notNull().default(0)});
export const audit=sqliteTable('bl_audit',{id:text('id').primaryKey(),company:text('company').notNull(),actor:text('actor').notNull(),action:text('action').notNull(),target:text('target').notNull(),created:text('created').notNull()});

export const companyPins=sqliteTable('bl_company_pins',{company:text('company').primaryKey().references(()=>companies.id),digits:integer('digits').notNull().default(6),salt:text('salt').notNull(),hash:text('hash').notNull(),attempts:integer('attempts').notNull().default(0),lockedUntil:integer('locked_until').notNull().default(0)});
export const emailChallenges=sqliteTable('bl_email_challenges',{id:text('id').primaryKey(),purpose:text('purpose').notNull(),target:text('target').notNull(),hash:text('hash').notNull(),attempts:integer('attempts').notNull().default(0),expires:integer('expires').notNull(),created:integer('created').notNull()},t=>[index('bl_email_challenge_target').on(t.purpose,t.target),index('bl_email_challenge_expiry').on(t.expires)]);
export const supportThreads=sqliteTable('bl_support_threads',{id:text('id').primaryKey(),company:text('company').notNull().unique(),status:text('status').notNull().default('open'),mode:text('mode').notNull().default('operator'),updated:text('updated').notNull(),userRead:integer('user_read').notNull().default(0),operatorRead:integer('operator_read').notNull().default(0)});
export const supportMessages=sqliteTable('bl_support_messages',{id:integer('id').primaryKey({autoIncrement:true}),thread:text('thread').notNull().references(()=>supportThreads.id),actor:text('actor').notNull(),clientId:text('client_id').notNull(),kind:text('kind').notNull(),text:text('text').notNull(),created:text('created').notNull()},t=>[uniqueIndex('bl_support_request').on(t.actor,t.clientId),index('bl_support_history').on(t.thread,t.id)]);
export const googleContacts=sqliteTable('bl_google_contacts',{company:text('company').primaryKey(),email:text('email').notNull(),refresh:text('refresh').notNull(),lastSync:text('last_sync'),pageToken:text('page_token'),syncToken:text('sync_token'),lockedUntil:integer('locked_until').notNull().default(0)});
export const urgentQuota=sqliteTable('bl_urgent_quota',{company:text('company').notNull(),entry:text('entry').primaryKey(),created:integer('created').notNull()},t=>[index('bl_urgent_quota_company_time').on(t.company,t.created)]);
export const urgentComments=sqliteTable('bl_urgent_comments',{id:text('id').primaryKey(),entry:text('entry').notNull().references(()=>entries.id),company:text('company').notNull(),body:text('body').notNull(),useful:integer('useful').notNull().default(0),anonymous:integer('anonymous').notNull().default(0),created:text('created').notNull()},t=>[index('bl_urgent_comment_entry').on(t.entry,t.created)]);

export const adminPins=sqliteTable('bl_admin_pins',{company:text('company').primaryKey(),digits:integer('digits').notNull().default(4),salt:text('salt').notNull(),hash:text('hash').notNull(),attempts:integer('attempts').notNull().default(0),lockedUntil:integer('locked_until').notNull().default(0)});

export const smsDispatch=sqliteTable('bl_sms_dispatch',{connection:text('connection').primaryKey(),nextAllowed:integer('next_allowed').notNull().default(0),leaseUntil:integer('lease_until').notNull().default(0),token:text('token').notNull()});
