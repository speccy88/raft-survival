import { sqliteTable, text, integer, index, primaryKey } from 'drizzle-orm/sqlite-core';

export const rooms = sqliteTable('rooms', {
  code: text('code').primaryKey(),
  expires: integer('expires').notNull(),
}, t => [index('room_expiry').on(t.expires)]);

// Each guest has an independent mailbox in each direction, including during
// transport changes. The directory never exposes credentials or signaling.
export const seats = sqliteTable('seats', {
  code: text('code').notNull().references(() => rooms.code, { onDelete: 'cascade' }),
  id: text('id').notNull(),
  auth: text('auth').notNull(),
  name: text('name').notNull(),
  seen: integer('seen').notNull(),
  direct: integer('direct').notNull().default(0),
  offer: text('offer'),
  answer: text('answer'),
  up: text('up'),
  down: text('down'),
  upSeq: integer('up_seq').notNull().default(0),
  downSeq: integer('down_seq').notNull().default(0),
}, t => [primaryKey({ columns: [t.code, t.id] })]);

export const limits = sqliteTable('limits', {
  key: text('key').primaryKey(),
  hits: integer('hits').notNull(),
  expires: integer('expires').notNull(),
}, t => [index('limit_expiry').on(t.expires)]);
